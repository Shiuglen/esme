"""Sueño v2: consolidación offline bi-temporal en 4 fases (100 % biblioteca estándar Python).

Nada toca pesos de un LLM ni pide API externa ni importa numpy/onnx al cargar el módulo
(< 30 MB RSS garantizados):

1. Compatibilidad total con `dormir(home, tope=50000)` v1:
   - Destila tarjetas «persona» y «escena» con procedencia y enlace `deps` para olvido en cascada.
2. Ciclo Auto-Dream determinista en 4 fases `dormir_v2(...)`:
   - Fase 1 (*Orientación incremental*): checkpoint SHA-256 del último ciclo para ingerir solo deltas
     (eventos/notas nuevas, feedback útil y callejones de `RegistroCallejones`) y purgar derivados
     cuyo origen en `deps` fue olvidado (`deleted=1`).
   - Fase 2 (*Sellado bi-temporal y contradicciones*): sella hechos con `valid_from`/`valid_until`
     y `recorded_at`, enlaza versiones anteriores con `superseded_by` (acíclico, sin borrar jamás
     el rastro de auditoría ni romper el olvido en cascada `deps`) y permite consultas históricas
     `consultar_bitemporal(..., en_fecha=...)`.
   - Fase 3 (*Consolidación y promoción segura de callejones*): cuando un patrón de callejón se
     repite >= 3 veces sobre el mismo `code_refs`, emite una propuesta `estado="pendiente"` con
     `nivel="constraint"` para aprobación humana.
     INVARIANTE DURO: JAMÁS auto-activa reglas ni crea/modifica reglas `hold` ni muta `GobernanzaRutas`.
   - Fase 4 (*Poda con decaimiento Ebbinghaus*): prioriza recuerdos activos por `feedback` + recencia
     bajo techos duros (Push <= 400 fichas, Pull <= 1.100 fichas) preservando linaje `deps`.
"""
from __future__ import annotations

import copy
import hashlib
import json
import math
import os
import re
import stat
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .gobernanza_rutas import (
    MAX_FICHAS_PULL,
    MAX_FICHAS_PUSH,
    estimar_fichas,
    normalizar_glob,
    normalizar_ruta,
    redactar_secretos,
)
from .ingest import Event

_STOP = {w for w in """de la que el en y a los se del las un por con no una su para es al lo como
más pero sus le ya o este sí porque esta entre cuando muy sin sobre también me hasta hay donde
quien desde todo nos durante todos uno les ni contra otros ese eso ante ellos e esto mí antes
algunos qué unos yo otro otras otra él tanto esa estos mucho quienes nada muchos cual poco ella
estar estas algunas algo nosotros the and that you for are with not this was has from they what
your have will can had said i who its our""".split()}

_NOMBRE = re.compile(r"\b[A-ZÁÉÍÓÚÑ][a-záéíóúñü]{2,}\b")
_CITA = 140                     # longitud a medida de cada cita en la tarjeta
_MIN_PERSONA = 3                # a partir de cuántas apariciones un nombre es persona
_SIM_MIN = 0.6                  # pertenencia a escena por similitud del coseno
_TOPE_ESCENA = 15               # máxima de apuntes que absorbe una escena
_FUENTE = "sueño"

# Constantes de Sueño v2 / v3 (SHY Homeostático)
VERSION_SUENIO_V2 = 2
VERSION_SUENIO_V3 = 3
ARCHIVO_ESTADO_SUENIO_V2 = "suenio_v2.json"
MAX_BYTES_ESTADO_SUENIO_V2 = 4 * 1024 * 1024  # 4 MiB
UMBRAL_PROMOCION_CALLEJON_DEFECTO = 3
ESTABILIDAD_BASE_EBBINGHAUS_DIAS = 14.0
NIVELES_INMUNES_SHY = frozenset({"hold", "constraint"})
PESO_MINIMO_SHY_DEFECTO = 0.05
_RE_SHA256_HEX_SHY = re.compile(r"^[a-f0-9]{64}$", re.IGNORECASE)

_RE_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_RE_SECRETO_EXTRA = re.compile(
    r'(["\']?)\b(x-(?:api|auth)-key|[A-Za-z0-9_-]*(?:api[_-]?key|secret|token|password|passwd|private[_-]?key|access[_-]?key))\b\1\s*([=:])\s*(?:(["\'])[^"\'\r\n]{4,}\4|[^\s"\',;}\]]{4,})',
    re.IGNORECASE,
)
_RE_ETIQUETA_CLAVE = re.compile(r"^\s*\[(?:tema|clave)\s*=\s*([^\]]{1,80})\]\s*(.+)$", re.IGNORECASE)
_RE_ASIGNACION_HECHO = re.compile(r"^\s*(?:hecho|regla|decision|decisión|preferencia)\s*\(([^)]{1,80})\)\s*:\s*(.+)$", re.IGNORECASE)


# ── Utilidades puras stdlib (v1 + v2) ─────────────────────────────────────────

def _uñas(text: str) -> list[str]:
    """Palabras útiles del texto: sin stopwords ni cifras, recortadas de signos."""
    bruto = re.findall(r"[a-záéíóúñü0-9@._]{3,}", text.lower())
    return [w for w in bruto if w not in _STOP and not w.isdigit()]


def _tfidf(eventos: list[Event], corpus: list[str], tope: int = 6) -> list[str]:
    """Términos que distinguen esa pila de recuentos del resto de la mente (sin numpy)."""
    df = Counter(w for c in corpus for w in set(_uñas(c)))
    n = max(len(corpus), 1)
    tf = Counter(w for e in eventos for w in _uñas(e.text))
    score = {w: f * math.log(n / (df.get(w, 1) + 0.5)) for w, f in tf.items() if f >= 2}
    return [w for w, _ in sorted(score.items(), key=lambda t: -t[1])][:tope]


def _cita(producidas: list[Event]) -> str:
    """La cita lleva el recuento con más confianza y a igualdad, el más largo: determinista."""
    mejor = max(producidas, key=lambda e: (e.trust, len(e.text)))
    limpio = " ".join(mejor.text.split())
    return (limpio[:_CITA] + "…") if len(limpio) > _CITA else limpio


def _personas(eventos: list[Event]) -> dict[str, list[Event]]:
    """Personas reconocidas: los nombres que se repiten y no son palabras corrientes."""
    apariciones: dict[str, list[Event]] = {}
    for e in eventos:
        for m in _NOMBRE.findall(e.text):
            if m.lower() not in _STOP:
                apariciones.setdefault(m, []).append(e)
    return {p: ev for p, ev in apariciones.items() if len(ev) >= _MIN_PERSONA}


def _producto_punto(a: Any, b: Any) -> float:
    """Producto escalar compatible con listas Python y vectores ndarray sin importar numpy."""
    if hasattr(a, "__matmul__"):
        try:
            return float(a @ b)
        except Exception:
            pass
    return float(sum(float(x) * float(y) for x, y in zip(a, b)))


def _escenas(eventos: list[Event], vectores: list[Any] | Any) -> list[list[int]]:
    """Agrupo por día y afinidad del sentido: una escena es una pila de apuntes parecidos del mismo día."""
    días: dict[str, list[int]] = {}
    for i, e in enumerate(eventos):
        días.setdefault(e.ts[:10], []).append(i)
    out: list[list[int]] = []
    for ls in días.values():
        if len(ls) < 3:
            continue
        restantes = list(ls)
        while restantes:
            semilla = restantes[0]
            v_sem = vectores[semilla]
            grupo = sorted(i for i in restantes if _producto_punto(vectores[i], v_sem) >= _SIM_MIN)[:_TOPE_ESCENA]
            if not grupo:
                grupo = [semilla]
            out.append(grupo)
            grupo_set = set(grupo)
            restantes = [i for i in restantes if i not in grupo_set]
    return out


def _ev(texto: str, producidas: list[Event]) -> Event:
    """Tarjeta nueva: id/dedup por contenido, confianza heredada del apuntado más flojo."""
    confianza = min(e.trust for e in producidas)
    eid = hashlib.sha1(" ".join(texto.lower().split()).encode()).hexdigest()[:16]
    ts = max(e.ts for e in producidas)
    return Event(eid, texto, _FUENTE, "doc", ts, confianza, parent=producidas[0].id)


def _tarjeta_persona(persona: str, eventos: list[Event], corpus: list[str]) -> Event:
    días = [e.ts[:10] for e in eventos]
    términos = _tfidf(eventos, corpus)
    cita = _cita(eventos)
    texto = (f"persona {persona}: hablas de {', '.join(términos) or persona}; "
             f"aparece desde {min(días)} a {max(días)}; tu cita: «{cita}»")
    return _ev(texto, eventos)


def _tarjeta_escena(eventos: list[Event], corpus: list[str]) -> Event:
    día = eventos[0].ts[:10]
    quién = ", ".join(sorted(_personas(eventos))) or "sin personas reconocidas"
    términos = _tfidf(eventos, corpus)
    cita = _cita(eventos)
    texto = f"escena {día}: {quién}; tema {', '.join(términos) or 'desconocido'}; huella: «{cita}»"
    return _ev(texto, eventos)


def _informe(nacidas: list[tuple[Event, list[str]]], antes: int, después: int) -> dict:
    return {"personas": sum(1 for t, _ in nacidas if t.text.startswith("persona")),
            "escenas": sum(1 for t, _ in nacidas if t.text.startswith("escena")),
            "energia": después - antes}


def dormir(home, tope: int = 50000) -> dict:
    """Consolida la mente (v1 compatible): destila tarjetas de personas y escenas y las sincroniza por fuente «sueño».

    Idempotente: con los mismos recuentos produce las mismas tarjetas (id por contenido)
    y no añade nada. Con recuentos nuevos, añade lo nuevo y marca obsoleto lo quemado.
    """
    eventos = [e for e in home.hippo.events() if e.source != _FUENTE]   # solo lo crudo: el sueño no se sueña a sí misma
    if not eventos:
        return {"personas": 0, "escenas": 0, "informe": "mente vacía"}
    vectores = [home.hippo.vector(e.id) for e in eventos]
    corpus = [e.text for e in eventos]
    nacidas: list[tuple[Event, list[str]]] = [
        (_tarjeta_persona(p, evs, corpus), [e.id for e in evs])
        for p, evs in sorted(_personas(eventos).items())]
    for grupo in _escenas(eventos, vectores):
        producidas = [eventos[i] for i in grupo]
        nacidas.append((_tarjeta_escena(producidas, corpus), [e.id for e in producidas]))
    nacidas.sort(key=lambda t: t[0].id)
    antes = len(home.hippo)
    home.ingest([tarjeta for tarjeta, _ in nacidas])        # el sueño anterior se sincroniza: lo quemado se obsoleta
    for tarjeta, producers in nacidas:                      # sin mentir: si mueren los datos, muere lo derivado
        for p in producers:
            home.hippo.link(tarjeta.id, p)
    informe = _informe(nacidas, antes, len(home.hippo))
    informe["ts"] = max(e.ts for e in eventos)
    informe["sha256"] = hashlib.sha256("".join(t.id for t, _ in nacidas).encode()).hexdigest()
    # Y lo que se repite: las tareas que el creador vuelve a encargar y que pueden
    # convertirse en una skill. Esto propone; la skill la escribe el usuario.
    from .repeticion import proponer
    informe["repeticiones"] = proponer(home)
    return informe


# ── Sueño v2: Auto-Dream Bi-Temporal en 4 Fases (100 % Python stdlib) ─────────

def _json_canonico(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _sha256_obj(obj: Any) -> str:
    return hashlib.sha256(_json_canonico(obj).encode("utf-8")).hexdigest()


def _limpiar_texto(texto: Any, max_len: int = 600) -> str:
    crudo = redactar_secretos(_RE_CONTROL.sub("", str(texto or "")))
    crudo = _RE_SECRETO_EXTRA.sub(lambda m: f"{m.group(1)}{m.group(2)}{m.group(1)}{m.group(3)}[SECRETO_REDACTADO]", crudo)
    limpio = " ".join(crudo.split())
    return limpio[:max_len]


def _parsear_iso_utc(valor: str | datetime | None) -> datetime:
    if isinstance(valor, datetime):
        return valor.astimezone(timezone.utc) if valor.tzinfo else valor.replace(tzinfo=timezone.utc)
    if isinstance(valor, str) and valor.strip():
        s = valor.strip()
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        try:
            dt = datetime.fromisoformat(s)
            return dt.astimezone(timezone.utc) if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            pass
        try:
            dt = datetime.strptime(s[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc)
            return dt
        except ValueError:
            pass
    return datetime.now(timezone.utc)


def _iso_utc(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _normalizar_clave_slot(texto: str) -> str:
    limpio = _limpiar_texto(texto, max_len=80).lower()
    limpio = re.sub(r"[^a-z0-9áéíóúñü._:-]+", "-", limpio).strip("-")
    return limpio


def _verificar_sin_symlinks_ancestros(ruta: Path) -> None:
    """Rechaza cualquier enlace simbólico tanto en `ruta` como en cualquiera de sus directorios ancestros."""
    p = Path(ruta).expanduser()
    abs_p = p if p.is_absolute() else (Path.cwd() / p)
    for anc in list(reversed(abs_p.parents)) + [abs_p]:
        try:
            st = os.lstat(anc)
        except FileNotFoundError:
            break
        if stat.S_ISLNK(st.st_mode):
            raise ValueError(f"{anc} es un enlace simbólico: acceso rechazado")


def _leer_json_seguro(ruta: Path, max_bytes: int = MAX_BYTES_ESTADO_SUENIO_V2) -> dict[str, Any] | None:
    """Lee JSON con `O_RDONLY | O_NOFOLLOW` + verificación de ancestros sin symlinks + `fstat`."""
    p = Path(ruta).expanduser()
    _verificar_sin_symlinks_ancestros(p)
    fd = -1
    try:
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
        try:
            fd = os.open(p, flags)
        except FileNotFoundError:
            return None
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise ValueError(f"{p} no es un archivo regular")
        if st.st_size <= 0 or st.st_size > max_bytes:
            raise ValueError(f"{p} excede el tamaño seguro ({max_bytes} bytes)")
        if hasattr(os, "getuid") and st.st_uid != os.getuid():
            raise ValueError(f"{p} pertenece a otro usuario")
        if (stat.S_IMODE(st.st_mode) & 0o022) != 0:
            raise ValueError(f"{p} tiene permisos inseguros (escritura de grupo/otros)")
        with os.fdopen(fd, "rb") as fh:
            fd = -1
            bruto = fh.read(max_bytes + 1)
    finally:
        if fd >= 0:
            os.close(fd)
    if len(bruto) > max_bytes:
        raise ValueError(f"{p} excede el tamaño seguro ({max_bytes} bytes)")
    datos = json.loads(bruto.decode("utf-8"))
    if not isinstance(datos, dict):
        raise ValueError(f"formato JSON inválido en {p}")
    return datos


def _escribir_json_atomico_0600(ruta: Path, datos: dict[str, Any]) -> None:
    p = Path(ruta).expanduser()
    _verificar_sin_symlinks_ancestros(p)
    p.parent.mkdir(parents=True, exist_ok=True)
    _verificar_sin_symlinks_ancestros(p)
    contenido = (json.dumps(datos, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    tmp = p.parent / f".{p.name}.{os.getpid()}.{os.urandom(4).hex()}.tmp"
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(tmp, flags, 0o600)
    try:
        os.write(fd, contenido)
    finally:
        os.close(fd)
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, p)


def _estado_vacio_suenio_v2() -> dict[str, Any]:
    return {
        "version": VERSION_SUENIO_V2,
        "ciclos": 0,
        "ultimo_checkpoint_sha256": None,
        "ultimo_ciclo_en": None,
        "hechos_bitemporales": {},      # id -> registro bi-temporal con valid_from/valid_until/superseded_by/deps
        "feedback_acumulado": {},       # id -> {"positivo": int, "negativo": int, "ultimo_ts": str}
        "callejones_procesados": {},    # id -> registro normalizado deduplicado
        "propuestas_reglas": {},        # id -> propuesta SIEMPRE estado="pendiente" y nivel="constraint"
        "ventana_pull_activa": [],      # ids priorizados tras Fase 4 Ebbinghaus
        "podados_pull": [],             # ids excluidos de Pull por techo de fichas (jamás borrados)
        "historial_olvidos": [],        # rastro de depuraciones en cascada por olvido
    }


def cargar_estado_suenio_v2(ruta_estado: Path) -> dict[str, Any]:
    """Carga el estado persistente de Sueño v2 verificando su huella SHA-256."""
    datos = _leer_json_seguro(ruta_estado)
    if datos is None:
        return _estado_vacio_suenio_v2()
    if datos.get("version") != VERSION_SUENIO_V2:
        raise ValueError(f"versión de estado sueño v2 incompatible: {datos.get('version')!r}")
    huella = datos.get("huella")
    if not isinstance(huella, dict) or huella.get("algoritmo") != "sha256" or not isinstance(huella.get("valor"), str):
        raise ValueError(f"falta huella SHA-256 en {ruta_estado}")
    sin_huella = {k: v for k, v in datos.items() if k != "huella"}
    if _sha256_obj(sin_huella) != huella["valor"]:
        raise ValueError(f"huella SHA-256 inválida en {ruta_estado}: archivo alterado")
    # Reconstruir estructura base con valores por defecto seguros
    base = _estado_vacio_suenio_v2()
    base.update(sin_huella)
    return base


def guardar_estado_suenio_v2(ruta_estado: Path, estado: dict[str, Any]) -> dict[str, Any]:
    sin_huella = {k: v for k, v in estado.items() if k != "huella"}
    sellado = {**sin_huella, "huella": {"algoritmo": "sha256", "valor": _sha256_obj(sin_huella)}}
    _escribir_json_atomico_0600(ruta_estado, sellado)
    return sellado


def calcular_retencion_ebbinghaus(
    edad_dias: float,
    feedback_positivo: float = 0.0,
    feedback_negativo: float = 0.0,
    estabilidad_base_dias: float = ESTABILIDAD_BASE_EBBINGHAUS_DIAS,
) -> float:
    """Curva determinista de retención de Ebbinghaus R(t) = exp(-t / S) en (0, 1].

    El feedback útil prolonga la estabilidad S; el feedback negativo la acorta sin caer a 0.
    """
    t = max(0.0, float(edad_dias)) if math.isfinite(float(edad_dias)) else 3650.0
    pos = max(0.0, float(feedback_positivo)) if math.isfinite(float(feedback_positivo)) else 0.0
    neg = max(0.0, float(feedback_negativo)) if math.isfinite(float(feedback_negativo)) else 0.0
    base = max(1.0, float(estabilidad_base_dias))
    estabilidad = max(1.0, base * (1.0 + 0.75 * pos) * (0.5 ** min(neg, 8.0)))
    return math.exp(-t / estabilidad)


def _ids_olvidados_home(home: Any | None) -> set[str]:
    if home is None or not hasattr(home, "hippo"):
        return set()
    olvidados: set[str] = set()
    db = getattr(home.hippo, "db", None)
    if db is not None:
        try:
            for (eid,) in db.execute("SELECT id FROM blocklist").fetchall():
                olvidados.add(str(eid))
            for (eid,) in db.execute("SELECT id FROM events WHERE deleted=1").fetchall():
                olvidados.add(str(eid))
        except Exception:
            pass
    return olvidados


def _cargar_callejones_entrada(callejones: list[dict[str, Any]] | Path | str | None) -> list[dict[str, Any]]:
    if callejones is None:
        return []
    if isinstance(callejones, (Path, str)):
        datos = _leer_json_seguro(Path(callejones))
        if datos is None:
            return []
        lista = datos.get("callejones", [])
        return [c for c in lista if isinstance(c, dict)] if isinstance(lista, list) else []
    return [c for c in callejones if isinstance(c, dict)]


def _normalizar_feedback_entrada(
    feedback: list[dict[str, Any]] | dict[str, int | float] | None,
    ahora_iso: str,
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    if feedback is None:
        return out
    if isinstance(feedback, dict):
        for eid, delta in sorted(feedback.items()):
            val = float(delta) if isinstance(delta, (int, float)) and not isinstance(delta, bool) else 0.0
            if val == 0.0:
                continue
            out.append({
                "id": str(eid).strip(),
                "util": val > 0,
                "peso": abs(val),
                "ts": ahora_iso,
            })
        return out
    for item in feedback:
        if not isinstance(item, dict):
            continue
        ids = item.get("ids")
        util = bool(item.get("util", item.get("useful", True)))
        peso = float(item.get("peso", 1.0)) if isinstance(item.get("peso", 1.0), (int, float)) else 1.0
        ts = _iso_utc(_parsear_iso_utc(item.get("ts") or ahora_iso))
        if isinstance(ids, list):
            for i in ids:
                sid = str(i).strip()
                if sid:
                    out.append({"id": sid, "util": util, "peso": max(0.1, peso), "ts": ts})
        elif item.get("id"):
            out.append({"id": str(item["id"]).strip(), "util": util, "peso": max(0.1, peso), "ts": ts})
    return out


def _extraer_hecho_de_evento(ev: Event) -> dict[str, Any] | None:
    texto = _limpiar_texto(ev.text, max_len=600)
    if not texto:
        return None
    m1 = _RE_ETIQUETA_CLAVE.match(texto)
    if m1:
        clave = _normalizar_clave_slot(m1.group(1))
        cuerpo = _limpiar_texto(m1.group(2), max_len=500)
        if clave and cuerpo:
            return {
                "id": f"h-{ev.id}",
                "ambito": _normalizar_clave_slot(ev.compartment or "general") or "general",
                "clave": clave,
                "texto": cuerpo,
                "valid_from": _iso_utc(_parsear_iso_utc(ev.ts)),
                "fuente": _limpiar_texto(ev.source, max_len=64) or "memoria",
                "trust": float(ev.trust),
                "deps": [ev.id],
            }
    m2 = _RE_ASIGNACION_HECHO.match(texto)
    if m2:
        clave = _normalizar_clave_slot(m2.group(1))
        cuerpo = _limpiar_texto(m2.group(2), max_len=500)
        if clave and cuerpo:
            return {
                "id": f"h-{ev.id}",
                "ambito": _normalizar_clave_slot(ev.compartment or "general") or "general",
                "clave": clave,
                "texto": cuerpo,
                "valid_from": _iso_utc(_parsear_iso_utc(ev.ts)),
                "fuente": _limpiar_texto(ev.source, max_len=64) or "memoria",
                "trust": float(ev.trust),
                "deps": [ev.id],
            }
    return None


def _normalizar_nota_hecho(nota: dict[str, Any], ahora_iso: str) -> dict[str, Any] | None:
    if not isinstance(nota, dict):
        return None
    clave = _normalizar_clave_slot(str(nota.get("clave") or nota.get("tema") or ""))
    texto = _limpiar_texto(nota.get("texto") or nota.get("text") or nota.get("valor") or "", max_len=500)
    if not clave or not texto:
        return None
    ambito = _normalizar_clave_slot(str(nota.get("ambito") or "general")) or "general"
    valid_from = _iso_utc(_parsear_iso_utc(nota.get("valid_from") or nota.get("ts") or nota.get("fecha") or ahora_iso))
    fuente = _limpiar_texto(nota.get("fuente") or nota.get("source") or "nota", max_len=64) or "nota"
    raw_trust = nota.get("trust", nota.get("confianza", 0.8))
    trust = float(raw_trust) if isinstance(raw_trust, (int, float)) and not isinstance(raw_trust, bool) and math.isfinite(float(raw_trust)) else 0.8
    trust = max(0.0, min(1.0, trust))
    raw_deps = nota.get("deps")
    deps: list[str] = []
    if isinstance(raw_deps, list):
        for d in raw_deps:
            sd = str(d).strip()
            if sd and sd not in deps:
                deps.append(sd)
    nid = str(nota.get("id") or "").strip()
    if not nid:
        nid = "h-" + hashlib.sha256(f"{ambito}\0{clave}\0{valid_from}\0{texto.lower()}".encode("utf-8")).hexdigest()[:16]
    if nid not in deps and nota.get("event_id"):
        deps.append(str(nota["event_id"]).strip())
    return {
        "id": nid,
        "ambito": ambito,
        "clave": clave,
        "texto": texto,
        "valid_from": valid_from,
        "fuente": fuente,
        "trust": trust,
        "deps": sorted(set(deps)),
    }


def _reconstruir_cadenas_bitemporales(hechos: dict[str, dict[str, Any]]) -> dict[str, int]:
    """Sella `valid_until` y `superseded_by` cronológicamente por `(ambito, clave)` sin ciclos ni borrados."""
    por_slot: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for hid, reg in hechos.items():
        slot = (str(reg["ambito"]), str(reg["clave"]))
        por_slot.setdefault(slot, []).append(reg)

    superados_total = 0
    contradicciones_resueltas = 0
    for slot, lista in por_slot.items():
        # Orden determinista por (valid_from, recorded_at, id)
        lista.sort(key=lambda r: (str(r["valid_from"]), str(r.get("recorded_at", "")), str(r["id"])))
        # Reiniciar enlaces antes de recalcular (permite revertir si un hecho nuevo fue olvidado en cascada)
        for reg in lista:
            reg["valid_until"] = None
            reg["superseded_by"] = None
        for idx in range(len(lista) - 1):
            ant = lista[idx]
            sig = lista[idx + 1]
            if ant["id"] == sig["id"]:
                continue
            ant["valid_until"] = sig["valid_from"]
            ant["superseded_by"] = sig["id"]
            superados_total += 1
            if str(ant["texto"]).strip().lower() != str(sig["texto"]).strip().lower():
                contradicciones_resueltas += 1
    return {
        "superados": superados_total,
        "contradicciones_resueltas": contradicciones_resueltas,
    }


def _aplicar_olvido_en_cascada(estado: dict[str, Any], olvidados: set[str], ahora_iso: str) -> dict[str, Any]:
    """Elimina transitivamente cualquier hecho bi-temporal o propuesta que dependa de un ID olvidado (`deps`)."""
    if not olvidados:
        return {"hechos_purgados": [], "propuestas_purgadas": [], "callejones_purgados": []}

    hechos = estado["hechos_bitemporales"]
    expandidos = set(olvidados)
    hechos_purgados: list[str] = []
    # Punto fijo transitivo: si ev-1 -> h1 -> h2, olvidar ev-1 purga h1 y h2 en cascada
    while True:
        nuevos: list[str] = []
        for hid in list(hechos.keys()):
            reg = hechos[hid]
            deps = set(reg.get("deps") or [])
            if hid in expandidos or (deps & expandidos):
                del hechos[hid]
                nuevos.append(hid)
        if not nuevos:
            break
        hechos_purgados.extend(nuevos)
        expandidos.update(nuevos)

    # Purgar feedback de IDs olvidados o purgados
    fb = estado["feedback_acumulado"]
    for fid in list(fb.keys()):
        if fid in expandidos:
            del fb[fid]

    # Purgar callejones y propuestas vinculadas a IDs olvidados o purgados
    callejones_purgados: list[str] = []
    cal_map = estado["callejones_procesados"]
    for cid in list(cal_map.keys()):
        rec = cal_map[cid]
        c_deps = set(rec.get("deps") or [])
        if cid in expandidos or (c_deps & expandidos):
            del cal_map[cid]
            callejones_purgados.append(cid)
            expandidos.add(cid)

    propuestas_purgadas: list[str] = []
    prop_map = estado["propuestas_reglas"]
    for pid in list(prop_map.keys()):
        prop = prop_map[pid]
        p_deps = set(prop.get("deps") or [])
        evid = set(prop.get("evidencia_callejones") or [])
        if pid in expandidos or (p_deps & expandidos) or (evid & expandidos):
            del prop_map[pid]
            propuestas_purgadas.append(pid)

    if hechos_purgados or propuestas_purgadas or callejones_purgados:
        _reconstruir_cadenas_bitemporales(hechos)
        estado["historial_olvidos"].append({
            "ts": ahora_iso,
            "hechos_purgados": sorted(hechos_purgados),
            "propuestas_purgadas": sorted(propuestas_purgadas),
            "callejones_purgados": sorted(callejones_purgados),
        })
        estado["historial_olvidos"] = estado["historial_olvidos"][-100:]

    return {
        "hechos_purgados": sorted(hechos_purgados),
        "propuestas_purgadas": sorted(propuestas_purgadas),
        "callejones_purgados": sorted(callejones_purgados),
    }


def _normalizar_callejon_suenio(c: dict[str, Any], ahora_iso: str) -> dict[str, Any] | None:
    ruta_raw = c.get("rutaArchivo") or c.get("ruta") or c.get("code_ref")
    if not ruta_raw and isinstance(c.get("code_refs"), list) and c["code_refs"]:
        ruta_raw = c["code_refs"][0]
    ruta_norm = normalizar_ruta(str(ruta_raw or "")) or normalizar_glob(str(ruta_raw or ""))
    if not ruta_norm:
        return None
    motivo = _limpiar_texto(c.get("motivo") or c.get("motivoFallo") or c.get("texto") or "", max_len=240)
    if not motivo:
        return None
    raw_rep = c.get("repeticiones", 1)
    reps = int(raw_rep) if isinstance(raw_rep, (int, float)) and not isinstance(raw_rep, bool) and int(raw_rep) >= 1 else 1
    cid = str(c.get("id") or "").strip()
    if not cid:
        cid = "cal-" + hashlib.sha256(f"{ruta_norm}\0{motivo.lower()}\0{c.get('creado', '')}".encode("utf-8")).hexdigest()[:16]
    motivo_para_tokens = motivo.replace("[SECRETO_REDACTADO]", " ")
    tokens_motivo = sorted({w for w in _uñas(motivo_para_tokens) if not w.endswith(("_key", "_token", "_secret", "_password"))})
    patron_motivo = " ".join(tokens_motivo[:6]) or motivo.lower()[:60]
    raw_deps = c.get("deps")
    deps = sorted({str(d).strip() for d in raw_deps if str(d).strip()}) if isinstance(raw_deps, list) else []
    if c.get("reciboId") and str(c["reciboId"]).strip():
        deps = sorted(set(deps) | {str(c["reciboId"]).strip()})
    return {
        "id": cid,
        "code_ref": ruta_norm,
        "motivo": motivo,
        "patron_motivo": patron_motivo,
        "tokens_motivo": tokens_motivo,
        "repeticiones": reps,
        "modelo": _limpiar_texto(c.get("modelo") or "desconocido", max_len=80),
        "creado": _iso_utc(_parsear_iso_utc(c.get("creado") or ahora_iso)),
        "deps": deps,
    }


def consultar_bitemporal(
    estado_o_home: Any,
    *,
    en_fecha: str | datetime | None = None,
    ambito: str | None = None,
    clave: str | None = None,
    incluir_superados: bool = False,
    estado_path: Path | None = None,
) -> list[dict[str, Any]]:
    """Consulta hechos bi-temporales vigentes hoy o en una fecha histórica `en_fecha` (sin tocar olvidados)."""
    olvidados: set[str] = set()
    if isinstance(estado_o_home, dict):
        estado = estado_o_home
    else:
        olvidados = _ids_olvidados_home(estado_o_home)
        ruta = estado_path or (Path(estado_o_home.path) / ARCHIVO_ESTADO_SUENIO_V2)
        estado = cargar_estado_suenio_v2(ruta)

    hechos_todos = estado.get("hechos_bitemporales") or {}
    # Cierre transitivo por punto fijo sobre `deps`: si ev1 -> h1 -> h2 y ev1 fue olvidado, ni h1 ni h2 sobreviven
    expandidos = set(olvidados)
    if expandidos:
        while True:
            nuevos = {
                hid
                for hid, reg in hechos_todos.items()
                if hid not in expandidos and (set(reg.get("deps") or []) & expandidos)
            }
            if not nuevos:
                break
            expandidos.update(nuevos)

    hechos_copia = {
        hid: dict(reg)
        for hid, reg in hechos_todos.items()
        if hid not in expandidos
    }
    if expandidos and len(hechos_copia) != len(hechos_todos):
        _reconstruir_cadenas_bitemporales(hechos_copia)

    amb_norm = _normalizar_clave_slot(ambito) if ambito else None
    clv_norm = _normalizar_clave_slot(clave) if clave else None
    ref_dt = _parsear_iso_utc(en_fecha) if en_fecha is not None else None

    resultados: list[dict[str, Any]] = []
    for reg in hechos_copia.values():
        if amb_norm and reg.get("ambito") != amb_norm:
            continue
        if clv_norm and reg.get("clave") != clv_norm:
            continue
        if ref_dt is not None:
            vf = _parsear_iso_utc(reg["valid_from"])
            vu = _parsear_iso_utc(reg["valid_until"]) if reg.get("valid_until") else None
            if vf > ref_dt:
                continue
            if vu is not None and ref_dt >= vu:
                continue
        elif not incluir_superados:
            if reg.get("superseded_by") is not None or reg.get("valid_until") is not None:
                continue
        resultados.append(dict(reg))

    resultados.sort(key=lambda r: (str(r["valid_from"]), str(r["id"])))
    return resultados


def dormir_v2(
    home: Any | None,
    *,
    notas: list[dict[str, Any]] | None = None,
    feedback: list[dict[str, Any]] | dict[str, int | float] | None = None,
    callejones: list[dict[str, Any]] | Path | str | None = None,
    gobernanza: Any | None = None,
    rutas_objetivo: list[str] | None = None,
    estado_path: Path | None = None,
    ahora: str | datetime | None = None,
    umbral_promocion_callejon: int = UMBRAL_PROMOCION_CALLEJON_DEFECTO,
    max_fichas_push: int = MAX_FICHAS_PUSH,
    max_fichas_pull: int = MAX_FICHAS_PULL,
    incluir_tarjetas_clasicas: bool = True,
    forzar: bool = False,
) -> dict[str, Any]:
    """Ejecuta el ciclo Auto-Dream bi-temporal offline en 4 fases (100 % Python stdlib).

    INVARIANTES DUROS DE SEGURIDAD:
    - JAMÁS auto-activa reglas en `gobernanza` (la consulta es estrictamente solo lectura).
    - JAMÁS crea ni modifica reglas `hold`: toda propuesta promovida desde callejones nace con
      `estado="pendiente"`, `nivel="constraint"`, `auto_activada=False` y `requiere_aprobacion_humana=True`.
    - JAMÁS borra historial bi-temporal (`superseded_by` + `valid_until` preservan auditoría),
      pero sí purga en cascada todo derivado cuyo origen en `deps` haya sido olvidado (`deleted=1`).
    - Garantiza techos duros: `Push <= 400` fichas y `Pull <= 1.100` fichas.
    """
    ahora_dt = _parsear_iso_utc(ahora) if ahora is not None else datetime.now(timezone.utc)
    ahora_iso = _iso_utc(ahora_dt)
    umbral = max(UMBRAL_PROMOCION_CALLEJON_DEFECTO, int(umbral_promocion_callejon))
    tope_push = max(48, min(MAX_FICHAS_PUSH, int(max_fichas_push)))
    tope_pull = max(64, min(MAX_FICHAS_PULL, int(max_fichas_pull)))

    ruta_estado: Path | None = None
    if estado_path is not None:
        ruta_estado = Path(estado_path).expanduser()
    elif home is not None and hasattr(home, "path"):
        ruta_estado = Path(home.path) / ARCHIVO_ESTADO_SUENIO_V2

    estado = cargar_estado_suenio_v2(ruta_estado) if ruta_estado is not None else _estado_vacio_suenio_v2()
    checkpoint_previo = estado.get("ultimo_checkpoint_sha256")

    # ── Fase 1: Orientación incremental + sincronización de olvido en cascada ──
    eventos_vivos: list[Event] = []
    if home is not None and hasattr(home, "hippo"):
        eventos_vivos = [e for e in home.hippo.events() if e.source != _FUENTE]

    olvidados = _ids_olvidados_home(home)
    purga_olvido = _aplicar_olvido_en_cascada(estado, olvidados, ahora_iso)

    notas_norm: list[dict[str, Any]] = []
    for n in notas or []:
        norm = _normalizar_nota_hecho(n, ahora_iso)
        if norm is not None and norm["id"] not in olvidados and not (set(norm["deps"]) & olvidados):
            notas_norm.append(norm)
    for ev in eventos_vivos:
        extraido = _extraer_hecho_de_evento(ev)
        if extraido is not None:
            notas_norm.append(extraido)

    feedback_norm = _normalizar_feedback_entrada(feedback, ahora_iso)
    callejones_norm: list[dict[str, Any]] = []
    for c in _cargar_callejones_entrada(callejones):
        cn = _normalizar_callejon_suenio(c, ahora_iso)
        if cn is not None and cn["id"] not in olvidados and not (set(cn["deps"]) & olvidados):
            callejones_norm.append(cn)

    huella_entradas = _sha256_obj({
        "eventos": [(e.id, e.ts, e.trust, e.text) for e in eventos_vivos],
        "notas": [(n["id"], n["ambito"], n["clave"], n["valid_from"], n["texto"], n["deps"]) for n in notas_norm],
        "feedback": feedback_norm,
        "callejones": [(c["id"], c["code_ref"], c["patron_motivo"], c["repeticiones"], c["deps"]) for c in callejones_norm],
        "olvidados": sorted(olvidados),
        "rutas": sorted(rutas_objetivo or []),
        "topes": [tope_push, tope_pull, umbral],
    })

    hechos_previos = set(estado["hechos_bitemporales"].keys())
    callejones_previos = set(estado["callejones_procesados"].keys())
    sin_cambios = (
        not forzar
        and estado.get("ultimo_checkpoint_sha256") == huella_entradas
        and not purga_olvido["hechos_purgados"]
        and not purga_olvido["propuestas_purgadas"]
        and not purga_olvido["callejones_purgados"]
    )
    if sin_cambios:
        # Asegurar Push solo lectura si se pasó gobernanza
        push_info = (
            gobernanza.capa_push(rutas_objetivo or [], max_fichas=tope_push)
            if gobernanza is not None and hasattr(gobernanza, "capa_push")
            else {"bloque": "", "fichas": 0, "ids": [], "holds": 0, "constraints": 0}
        )
        return {
            "version": VERSION_SUENIO_V2,
            "ciclo": estado["ciclos"],
            "checkpoint_sha256": huella_entradas,
            "incremental_sin_cambios": True,
            "fase_1_orientacion": {
                "checkpoint_previo": estado.get("ultimo_checkpoint_sha256"),
                "checkpoint_nuevo": huella_entradas,
                "deltas_hechos": 0,
                "deltas_feedback": 0,
                "deltas_callejones": 0,
                "olvido_en_cascada": purga_olvido,
            },
            "fase_2_bitemporal": {
                "total_hechos": len(estado["hechos_bitemporales"]),
                "activos": len(consultar_bitemporal(estado)),
                "superados": sum(1 for r in estado["hechos_bitemporales"].values() if r.get("superseded_by")),
                "contradicciones_resueltas": 0,
            },
            "fase_3_promocion": {
                "propuestas_nuevas": 0,
                "propuestas_pendientes": list(estado["propuestas_reglas"].values()),
                "auto_activadas": 0,
                "holds_tocados": 0,
            },
            "fase_4_poda": {
                "fichas_push": min(tope_push, int(push_info.get("fichas", 0))),
                "fichas_pull": min(tope_pull, int(estado.get("ultimas_fichas_pull", 0))),
                "max_fichas_push": tope_push,
                "max_fichas_pull": tope_pull,
                "activos_pull": list(estado.get("ventana_pull_activa", [])),
                "podados": list(estado.get("podados_pull", [])),
            },
            "tarjetas_v1": None,
        }

    # Acumular deltas de feedback (evitar duplicar eventos exactos en el mismo ciclo)
    fb_map = estado["feedback_acumulado"]
    deltas_feedback = 0
    for fb in feedback_norm:
        fid = fb["id"]
        if not fid or fid in olvidados:
            continue
        actual = fb_map.setdefault(fid, {"positivo": 0.0, "negativo": 0.0, "ultimo_ts": fb["ts"]})
        if fb["util"]:
            actual["positivo"] = float(actual.get("positivo", 0.0)) + float(fb["peso"])
        else:
            actual["negativo"] = float(actual.get("negativo", 0.0)) + float(fb["peso"])
        if fb["ts"] > str(actual.get("ultimo_ts", "")):
            actual["ultimo_ts"] = fb["ts"]
        deltas_feedback += 1

    # ── Fase 2: Sellado bi-temporal y resolución de contradicciones ───────────
    hechos_map = estado["hechos_bitemporales"]
    deltas_hechos = 0
    for n in notas_norm:
        hid = n["id"]
        if hid not in hechos_map:
            hechos_map[hid] = {
                **n,
                "recorded_at": ahora_iso,
                "valid_until": None,
                "superseded_by": None,
            }
            deltas_hechos += 1
        else:
            # Fusionar deps nuevas si aparecieron sin alterar valid_from/recorded_at originales
            prev_deps = set(hechos_map[hid].get("deps") or [])
            hechos_map[hid]["deps"] = sorted(prev_deps | set(n["deps"]))

    res_bi = _reconstruir_cadenas_bitemporales(hechos_map)

    # Enlazar en hippo.deps cualquier hecho nuevo que tenga evento padre en hippo (olvido en cascada)
    if home is not None and hasattr(home, "hippo"):
        for hid, reg in hechos_map.items():
            for dep in reg.get("deps") or []:
                if dep != hid:
                    try:
                        home.hippo.link(hid, dep)
                    except Exception:
                        pass

    # ── Fase 3: Consolidación y promoción segura de callejones (>=3 -> pendiente) ─
    cal_map = estado["callejones_procesados"]
    deltas_callejones = 0
    for cn in callejones_norm:
        cid = cn["id"]
        prev = cal_map.get(cid)
        if prev is None:
            cal_map[cid] = cn
            deltas_callejones += 1
        else:
            # Actualizar conteo sin sumar dos veces el mismo ID de callejón
            if cn["repeticiones"] > int(prev.get("repeticiones", 1)):
                prev["repeticiones"] = cn["repeticiones"]
            prev["deps"] = sorted(set(prev.get("deps") or []) | set(cn["deps"]))

    # Agrupar callejones por mismo `code_ref` y afinidad de patrón de motivo (solapamiento >= 0.6)
    por_ruta: dict[str, list[dict[str, Any]]] = {}
    for rec in sorted(cal_map.values(), key=lambda r: str(r["id"])):
        por_ruta.setdefault(str(rec["code_ref"]), []).append(rec)

    grupos_callejones: list[tuple[str, str, list[dict[str, Any]]]] = []
    for code_ref, lista_ruta in sorted(por_ruta.items()):
        clusters: list[tuple[set[str], str, list[dict[str, Any]]]] = []
        for rec in lista_ruta:
            toks = set(rec.get("tokens_motivo") or _uñas(str(rec.get("motivo", ""))))
            pat = str(rec["patron_motivo"])
            unido = False
            for c_toks, _c_pat, c_items in clusters:
                if toks and c_toks:
                    solape = len(toks & c_toks) / max(1, min(len(toks), len(c_toks)))
                    if solape >= 0.6:
                        c_items.append(rec)
                        c_toks.update(toks)
                        unido = True
                        break
                elif pat == _c_pat:
                    c_items.append(rec)
                    unido = True
                    break
            if not unido:
                clusters.append((set(toks), pat, [rec]))
        for c_toks, c_pat, c_items in clusters:
            clave_pat = " ".join(sorted(c_toks)[:6]) or c_pat
            grupos_callejones.append((code_ref, clave_pat, c_items))

    prop_map = estado["propuestas_reglas"]
    propuestas_nuevas = 0
    for code_ref, patron_motivo, items in sorted(grupos_callejones, key=lambda t: (t[0], t[1])):
        total_reps = sum(max(1, int(it.get("repeticiones", 1))) for it in items)
        if total_reps < umbral:
            continue
        pid = "prop-" + hashlib.sha256(f"{code_ref}\0{patron_motivo}".encode("utf-8")).hexdigest()[:16]
        motivo_repr = sorted(items, key=lambda it: (-int(it.get("repeticiones", 1)), str(it["id"])))[0]["motivo"]
        evid_ids = sorted(str(it["id"]) for it in items)
        deps_prop = sorted({d for it in items for d in (it.get("deps") or [])})
        es_nueva = pid not in prop_map
        # INVARIANTE INVIOLABLE: SIEMPRE estado="pendiente", nivel="constraint", auto_activada=False, nunca hold
        prop_map[pid] = {
            "id": pid,
            "estado": "pendiente",
            "nivel": "constraint",
            "auto_activada": False,
            "requiere_aprobacion_humana": True,
            "code_refs": [code_ref],
            "texto": _limpiar_texto(
                f"Evitar patrón fallido repetido ({total_reps}x) en {code_ref}: {motivo_repr}",
                max_len=360,
            ),
            "repeticiones": total_reps,
            "evidencia_callejones": evid_ids,
            "deps": deps_prop,
            "fuente": "suenio-v2",
            "creada_en": prop_map[pid]["creada_en"] if not es_nueva else ahora_iso,
            "actualizada_en": ahora_iso,
        }
        if es_nueva:
            propuestas_nuevas += 1

    # Tarjetas clásicas v1 (si hay Home con eventos vivos) manteniendo deps para olvido en cascada
    tarjetas_v1: dict[str, Any] | None = None
    if incluir_tarjetas_clasicas and home is not None and eventos_vivos:
        tarjetas_v1 = dormir(home)

    # ── Fase 4: Poda con decaimiento Ebbinghaus bajo techos duros (Push<=400, Pull<=1100) ─
    push_info = (
        gobernanza.capa_push(rutas_objetivo or [], max_fichas=tope_push)
        if gobernanza is not None and hasattr(gobernanza, "capa_push")
        else {"bloque": "", "fichas": 0, "ids": [], "holds": 0, "constraints": 0}
    )
    fichas_push = min(tope_push, int(push_info.get("fichas", 0)))

    candidatos_pull: list[dict[str, Any]] = []
    # Solo hechos bi-temporales activos (no superados, no olvidados)
    for reg in consultar_bitemporal(estado):
        hid = reg["id"]
        fb_h = fb_map.get(hid) or {}
        # También sumar feedback dirigido a cualquiera de sus deps
        pos = float(fb_h.get("positivo", 0.0))
        neg = float(fb_h.get("negativo", 0.0))
        for dep in reg.get("deps") or []:
            fb_d = fb_map.get(dep)
            if fb_d:
                pos += float(fb_d.get("positivo", 0.0))
                neg += float(fb_d.get("negativo", 0.0))
        edad = max(0.0, (ahora_dt - _parsear_iso_utc(reg["valid_from"])).total_seconds() / 86400.0)
        ret = calcular_retencion_ebbinghaus(edad, feedback_positivo=pos, feedback_negativo=neg)
        peso = ret * (0.4 + 0.6 * float(reg.get("trust", 0.8))) * (1.0 + math.log1p(pos))
        linea = f"- [hecho | {reg['ambito']}:{reg['clave']} | desde={reg['valid_from'][:10]}] {reg['texto']}"
        candidatos_pull.append({
            "id": hid,
            "tipo": "hecho-bitemporal",
            "linea": linea,
            "fichas": estimar_fichas(linea),
            "retencion": round(ret, 6),
            "peso": round(peso, 6),
            "deps": list(reg.get("deps") or []),
            "valid_from": reg["valid_from"],
        })

    # Añadir tarjetas vivas del sueño v1 (sin duplicar hechos) con su propio linaje deps
    if home is not None and hasattr(home, "hippo"):
        for ev in home.hippo.events():
            if ev.source != _FUENTE:
                continue
            fb_e = fb_map.get(ev.id) or {}
            pos = float(fb_e.get("positivo", 0.0))
            neg = float(fb_e.get("negativo", 0.0))
            edad = max(0.0, (ahora_dt - _parsear_iso_utc(ev.ts)).total_seconds() / 86400.0)
            ret = calcular_retencion_ebbinghaus(edad, feedback_positivo=pos, feedback_negativo=neg)
            peso = ret * (0.4 + 0.6 * float(ev.trust)) * (1.0 + math.log1p(pos))
            linea = f"- [sueño | fecha={ev.ts[:10]}] {_limpiar_texto(ev.text, 320)}"
            candidatos_pull.append({
                "id": ev.id,
                "tipo": "tarjeta-suenio",
                "linea": linea,
                "fichas": estimar_fichas(linea),
                "retencion": round(ret, 6),
                "peso": round(peso, 6),
                "deps": [ev.parent] if ev.parent else [],
                "valid_from": ev.ts,
            })

    # Orden descendente determinista por peso Ebbinghaus, luego recencia, luego id
    candidatos_pull.sort(key=lambda c: (-c["peso"], -c["retencion"], str(c["id"])))

    cabecera_pull = '<memoria_suenio capa="pull">\n'
    pie_pull = "\n</memoria_suenio>"
    fichas_envoltura = estimar_fichas(cabecera_pull + pie_pull)
    usadas_pull = fichas_envoltura if candidatos_pull else 0
    lineas_pull: list[str] = []
    activos_pull: list[dict[str, Any]] = []
    podados_pull: list[dict[str, Any]] = []

    for cand in candidatos_pull:
        f_cand = int(cand["fichas"]) + (1 if lineas_pull else 0)
        if usadas_pull + f_cand <= tope_pull:
            lineas_pull.append(cand["linea"])
            activos_pull.append({
                "id": cand["id"],
                "tipo": cand["tipo"],
                "peso": cand["peso"],
                "retencion": cand["retencion"],
                "fichas": cand["fichas"],
                "deps": cand["deps"],
            })
            usadas_pull += f_cand
        else:
            podados_pull.append({
                "id": cand["id"],
                "tipo": cand["tipo"],
                "peso": cand["peso"],
                "retencion": cand["retencion"],
                "deps": cand["deps"],
            })

    bloque_pull = (cabecera_pull + "\n".join(lineas_pull) + pie_pull) if lineas_pull else ""
    fichas_pull_real = estimar_fichas(bloque_pull)

    estado["ciclos"] = int(estado.get("ciclos", 0)) + 1
    estado["ultimo_checkpoint_sha256"] = huella_entradas
    estado["ultimo_ciclo_en"] = ahora_iso
    estado["ventana_pull_activa"] = [a["id"] for a in activos_pull]
    estado["podados_pull"] = [p["id"] for p in podados_pull]
    estado["ultimas_fichas_pull"] = fichas_pull_real

    if ruta_estado is not None:
        guardar_estado_suenio_v2(ruta_estado, estado)

    return {
        "version": VERSION_SUENIO_V2,
        "ciclo": estado["ciclos"],
        "checkpoint_sha256": huella_entradas,
        "incremental_sin_cambios": False,
        "fase_1_orientacion": {
            "checkpoint_previo": checkpoint_previo,
            "checkpoint_nuevo": huella_entradas,
            "deltas_hechos": deltas_hechos,
            "deltas_feedback": deltas_feedback,
            "deltas_callejones": deltas_callejones,
            "hechos_previos": len(hechos_previos),
            "callejones_previos": len(callejones_previos),
            "olvido_en_cascada": purga_olvido,
        },
        "fase_2_bitemporal": {
            "total_hechos": len(hechos_map),
            "activos": len(consultar_bitemporal(estado)),
            "superados": res_bi["superados"],
            "contradicciones_resueltas": res_bi["contradicciones_resueltas"],
        },
        "fase_3_promocion": {
            "propuestas_nuevas": propuestas_nuevas,
            "propuestas_pendientes": list(prop_map.values()),
            "auto_activadas": 0,
            "holds_tocados": 0,
        },
        "fase_4_poda": {
            "bloque_push": push_info.get("bloque", ""),
            "bloque_pull": bloque_pull,
            "fichas_push": fichas_push,
            "fichas_pull": fichas_pull_real,
            "max_fichas_push": tope_push,
            "max_fichas_pull": tope_pull,
            "activos_pull": activos_pull,
            "podados": podados_pull,
        },
        "tarjetas_v1": tarjetas_v1,
    }


# ── Sueño v3: Reescalado Homeostático SHY (Tononi & Cirelli, 100 % stdlib) ────

def _numero_finito_no_bool(valor: Any, nombre: str) -> float:
    if isinstance(valor, bool) or not isinstance(valor, (int, float)):
        raise ValueError(f"{nombre} debe ser numérico (no bool): {valor!r}")
    f = float(valor)
    if not math.isfinite(f):
        raise ValueError(f"{nombre} debe ser finito: {valor!r}")
    return f


def _extraer_ids_utiles_de_recibos(
    recibos_utiles: set[str] | list[Any] | dict[str, Any] | None,
) -> set[str]:
    """Extrae IDs de recuerdos con utilidad demostrada en recibos verificados en verde."""
    if recibos_utiles is None:
        return set()
    if isinstance(recibos_utiles, (str, bytes, bytearray)):
        raise ValueError("recibos_utiles no puede ser str/bytes; pasa lista, conjunto o diccionario")
    ids: set[str] = set()
    if isinstance(recibos_utiles, dict):
        for rid, val in recibos_utiles.items():
            if isinstance(val, bool):
                if val is True and str(rid).strip():
                    ids.add(str(rid).strip())
            elif isinstance(val, (int, float)) and math.isfinite(float(val)) and float(val) > 0:
                if str(rid).strip():
                    ids.add(str(rid).strip())
        return ids

    if not isinstance(recibos_utiles, (list, set, tuple, frozenset)):
        raise ValueError(f"recibos_utiles debe ser lista, conjunto o diccionario (recibido: {type(recibos_utiles).__name__})")

    for item in recibos_utiles:
        if isinstance(item, str):
            s = item.strip()
            if s:
                ids.add(s)
        elif isinstance(item, dict):
            # Fail-closed ante recibos contradictorios (ej. veredicto_ok=False con ok=True) o sin sello 64-hex
            if item.get("veredicto_ok") is False or item.get("ok") is False:
                continue
            veredicto_ok = item.get("veredicto_ok") is True or (
                "veredicto_ok" not in item and item.get("ok") is True
            )
            sello = str(item.get("sello_sha256") or item.get("selloSha256") or "").strip()
            if not veredicto_ok or not _RE_SHA256_HEX_SHY.match(sello):
                continue
            lista_ids = item.get("ids_memoria") or item.get("recuerdos_utiles") or item.get("ids")
            if isinstance(lista_ids, (list, set, tuple)):
                for mid in lista_ids:
                    sm = str(mid).strip()
                    if sm:
                        ids.add(sm)
            elif item.get("memoria_id") or item.get("id_memoria"):
                sm = str(item.get("memoria_id") or item.get("id_memoria")).strip()
                if sm:
                    ids.add(sm)
    return ids


def reescalar_homeostatico_shy(
    recuerdos: list[dict[str, Any]],
    *,
    presupuesto_objetivo: float,
    recibos_utiles: set[str] | list[Any] | dict[str, Any] | None = None,
    peso_minimo: float = PESO_MINIMO_SHY_DEFECTO,
) -> dict[str, Any]:
    """Reescalado sináptico homeostático SHY (*Synaptic Homeostasis Hypothesis*, Tononi & Cirelli).

    Mantiene la carga sináptica total dentro de `presupuesto_objetivo` reescalando
    proporcionalmente SOLO los recuerdos de nivel `context` que no registraron utilidad
    en recibos verificados.

    INVARIANTES INVIOLABLES:
    - Inmuniza al 100 % recuerdos de nivel `hold` y `constraint` (peso intacto bit a bit).
    - Inmuniza al 100 % recuerdos marcados explícitamente con `baja_frecuencia_critica=True`
      (ej. cierres fiscales trimestrales o anuales).
    - Protege recuerdos `context` con utilidad demostrada en recibos verificados en verde.
    - Jamás muta la lista ni los diccionarios de entrada del llamador.
    """
    presupuesto = _numero_finito_no_bool(presupuesto_objetivo, "presupuesto_objetivo")
    if presupuesto <= 0.0:
        raise ValueError(f"presupuesto_objetivo debe ser > 0 (recibido: {presupuesto_objetivo!r})")
    p_min = _numero_finito_no_bool(peso_minimo, "peso_minimo")
    if p_min < 0.0 or p_min > 1.0:
        raise ValueError(f"peso_minimo debe estar en [0.0, 1.0] (recibido: {peso_minimo!r})")
    if not isinstance(recuerdos, list):
        raise ValueError("recuerdos debe ser una lista de diccionarios")

    ids_utiles = _extraer_ids_utiles_de_recibos(recibos_utiles)

    normalizados: list[dict[str, Any]] = []
    ids_vistos: set[str] = set()
    indices_inmunes: list[int] = []
    indices_utiles: list[int] = []
    indices_escalables: list[int] = []

    for idx, raw in enumerate(recuerdos):
        if not isinstance(raw, dict):
            raise ValueError(f"recuerdo en índice {idx} debe ser un diccionario")
        rid = str(raw.get("id") or f"mem-{idx}").strip()
        if not rid:
            raise ValueError(f"recuerdo en índice {idx} tiene id vacío")
        if rid in ids_vistos:
            raise ValueError(f"ID de recuerdo duplicado en reescalar_homeostatico_shy: {rid!r}")
        ids_vistos.add(rid)

        nivel_raw = raw.get("nivel")
        nivel = str(nivel_raw if nivel_raw is not None else "context").strip().lower() or "context"
        peso = _numero_finito_no_bool(raw.get("peso", 1.0), f"recuerdos[{idx}].peso")
        if peso < 0.0:
            raise ValueError(f"recuerdos[{idx}].peso no puede ser negativo: {peso!r}")

        # Solo el booleano estricto `True` activa inmunidad por baja frecuencia crítica
        baja_frec = raw.get("baja_frecuencia_critica") is True
        util_directa = raw.get("utilidad_recibos", 0)
        sello_inline = str(raw.get("sello_recibo_sha256") or raw.get("sello_sha256") or "").strip()
        tiene_util_directa = (
            raw.get("recibo_verificado") is True
            and bool(_RE_SHA256_HEX_SHY.match(sello_inline))
            and not isinstance(util_directa, bool)
            and isinstance(util_directa, (int, float))
            and math.isfinite(float(util_directa))
            and float(util_directa) > 0.0
        )
        tiene_util = (rid in ids_utiles) or tiene_util_directa

        motivo_inmunidad: str | None = None
        if nivel in NIVELES_INMUNES_SHY:
            motivo_inmunidad = f"nivel-{nivel}"
        elif baja_frec:
            motivo_inmunidad = "baja_frecuencia_critica"

        copia = copy.deepcopy(raw)
        copia["id"] = rid
        copia["nivel"] = nivel
        copia["peso_anterior"] = peso
        copia["peso"] = peso
        copia["baja_frecuencia_critica"] = baja_frec

        if motivo_inmunidad is not None:
            copia["shy_estado"] = "inmune"
            copia["motivo_inmunidad"] = motivo_inmunidad
            indices_inmunes.append(idx)
        elif nivel != "context":
            # Fail-closed ante niveles desconocidos/protegidos distintos de `context`
            copia["shy_estado"] = "inmune"
            copia["motivo_inmunidad"] = f"nivel-protegido-{nivel}"
            indices_inmunes.append(idx)
        elif tiene_util:
            copia["shy_estado"] = "util-verificado"
            copia["motivo_inmunidad"] = "utilidad-en-recibo-verificado"
            indices_utiles.append(idx)
        else:
            copia["shy_estado"] = "sin-cambios"
            copia["motivo_inmunidad"] = None
            indices_escalables.append(idx)

        normalizados.append(copia)

    carga_inmunes = sum(normalizados[i]["peso_anterior"] for i in indices_inmunes)
    carga_utiles = sum(normalizados[i]["peso_anterior"] for i in indices_utiles)
    carga_fijos = carga_inmunes + carga_utiles
    carga_escalables = sum(normalizados[i]["peso_anterior"] for i in indices_escalables)
    carga_antes = carga_fijos + carga_escalables

    factor_escala = 1.0
    reescalados_ids: list[str] = []

    if carga_antes > presupuesto + 1e-12 and carga_escalables > 0.0:
        cupo_escalable = max(0.0, presupuesto - carga_fijos)
        factor_escala = cupo_escalable / carga_escalables

        if cupo_escalable <= 0.0:
            # Presupuesto saturado por nodos inmunes/útiles: jamás se tocan inmunes;
            # los context sin utilidad bajan al mínimo permitido (sin superar su peso previo).
            for i in indices_escalables:
                w_ant = normalizados[i]["peso_anterior"]
                w_nuevo = min(w_ant, p_min)
                normalizados[i]["peso"] = round(w_nuevo, 6)
                normalizados[i]["shy_estado"] = "reescalado"
                reescalados_ids.append(normalizados[i]["id"])
        else:
            # Proyección proporcional exacta respetando `peso_minimo` (sin rebasar `cupo_escalable`)
            p_min_efectivo = min(p_min, cupo_escalable / len(indices_escalables))
            pendientes = [i for i in indices_escalables if normalizados[i]["peso_anterior"] > 0.0]
            fijados: dict[int, float] = {}
            cupo_restante = cupo_escalable

            while pendientes:
                suma_pend = sum(normalizados[i]["peso_anterior"] for i in pendientes)
                if suma_pend <= 0.0:
                    break
                alpha = cupo_restante / suma_pend
                nuevos_fijos = [
                    i
                    for i in pendientes
                    if normalizados[i]["peso_anterior"] * alpha < min(normalizados[i]["peso_anterior"], p_min_efectivo)
                ]
                if not nuevos_fijos:
                    for i in pendientes:
                        fijados[i] = normalizados[i]["peso_anterior"] * alpha
                    factor_escala = alpha
                    break
                for i in nuevos_fijos:
                    val_piso = min(normalizados[i]["peso_anterior"], p_min_efectivo)
                    fijados[i] = val_piso
                    cupo_restante = max(0.0, cupo_restante - val_piso)
                fijos_set = set(nuevos_fijos)
                pendientes = [i for i in pendientes if i not in fijos_set]

            for i in indices_escalables:
                w_nuevo = fijados.get(i, 0.0)
                normalizados[i]["peso"] = round(w_nuevo, 6)
                normalizados[i]["shy_estado"] = "reescalado"
                reescalados_ids.append(normalizados[i]["id"])

    carga_despues = sum(r["peso"] for r in normalizados)
    return {
        "version_shy": VERSION_SUENIO_V3,
        "presupuesto_objetivo": presupuesto,
        "carga_antes": round(carga_antes, 6),
        "carga_despues": round(carga_despues, 6),
        "carga_inmunes": round(carga_inmunes, 6),
        "carga_utiles": round(carga_utiles, 6),
        "factor_escala": round(factor_escala, 6),
        "presupuesto_cumplido": carga_despues <= presupuesto + 1e-6,
        "presupuesto_saturado_por_inmunes": carga_fijos > presupuesto + 1e-9,
        "inmunes_preservados": [normalizados[i]["id"] for i in indices_inmunes],
        "utiles_preservados": [normalizados[i]["id"] for i in indices_utiles],
        "reescalados": reescalados_ids,
        "recuerdos": normalizados,
    }
