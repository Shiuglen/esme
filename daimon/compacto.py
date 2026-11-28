"""Modo compacto quirúrgico para llamadas externas (MCP / Harness):
contexto acotado (<= 6.000 caracteres ~ 1.500 fichas), con procedencia explícita
(quién lo guardó y cuándo) y prioridad estricta:
  1. Hechos vigentes relevantes (lo que vale hoy)
  2. Decisiones, reglas, preferencias del usuario y episodios de tareas
  3. Recuerdos normales relevantes
  4. Informes de REA / volcados masivos (solo si sobra sitio o si la consulta pregunta explícitamente por REA)
"""
from __future__ import annotations

import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

from .baselines import MIN_FRAGMENTO, _corta
from .hechos import TU, ambito_de, nombre_ambito
from .immune import TRUST
from .ingest import Event
from .tokens import count

MAX_CHARS_COMPACTO = 6000
PRESUPUESTO_COMPACTO = MAX_CHARS_COMPACTO // 4
MAX_CHARS_ITEM = 480
MAX_CHARS_VOLCADO = 280
UMBRAL_VOLCADO_LARGO = 1200

TIPOS_DECISION = {"decision", "decisión", "preferencia", "regla", "hecho", "aprendido", "principio"}
_CONSULTA_REA_RE = re.compile(
    r"\b(rea|asar|ipc|canal(?:es)?\s+ipc|ingenier[ií]a\s+inversa|descompil|ghidra|espejo)\b",
    re.IGNORECASE,
)


def _palabras(texto: str) -> set[str]:
    plano = "".join(
        c for c in unicodedata.normalize("NFKD", (texto or "").lower())
        if not unicodedata.combining(c)
    )
    return {p for p in re.findall(r"[a-z0-9]+", plano) if len(p) >= 3}


def procedencia_legible(source: str | None, trust: float | None = None) -> str:
    """Devuelve una etiqueta corta y clara de quién guardó un recuerdo."""
    src = (source or "").strip()
    conf = float(trust) if trust is not None else 0.0
    if not src:
        return "desconocido"
    if src in ("tú", "tu", "encargo") or (src == "mcp" and conf >= TRUST["user"] - 1e-6):
        return "usuario"
    if src == "mcp":
        return "mcp:ia"
    if src.startswith(("mcp:", "taller:", "equipo:", "rea:", "chatgpt:", "claude:")):
        return src[:48]
    if src.startswith(("http://", "https://")):
        return src[:48]
    if "/" in src or "\\" in src:
        nombre = Path(src.replace("\\", "/")).name or src
        return f"archivo:{nombre[:36]}"
    return src[:48]


def fecha_legible(ts: str | None) -> str:
    """Fecha corta AAAA-MM-DD a partir de un timestamp ISO."""
    if not ts:
        return "sin-fecha"
    s = str(ts).strip()
    if len(s) >= 10 and s[4:5] == "-" and s[7:8] == "-":
        return s[:10]
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        return dt.strftime("%Y-%m-%d")
    except ValueError:
        return "sin-fecha"


def es_volcado_o_rea(e: Event) -> bool:
    """Detecta notas de REA o volcados masivos que no deben desplazar decisiones ni hechos."""
    src = (e.source or "").lower()
    if src.startswith("rea:"):
        return True
    if e.kind == "doc" and len(e.text) > 800:
        return True
    if len(e.text) > UMBRAL_VOLCADO_LARGO and e.kind not in TIPOS_DECISION:
        return True
    return False


def es_decision_o_usuario(e: Event) -> bool:
    """Decisiones explícitas, reglas, preferencias, hechos, tareas del Taller o aportes directos del usuario."""
    if (e.kind or "").lower() in TIPOS_DECISION:
        return True
    if (e.source or "").startswith("taller:"):
        return True
    if not es_volcado_o_rea(e) and e.trust >= TRUST["user"] - 0.05 and (e.kind or "").lower() in {"note", "user_msg"}:
        return True
    return False


def consulta_pide_rea(query: str) -> bool:
    return bool(_CONSULTA_REA_RE.search(query or ""))


def _limpia_una_linea(texto: str, tope: int) -> str:
    plano = " ".join((texto or "").split())
    if len(plano) <= tope:
        return plano
    return _corta(plano, tope)


def _linea_item(tipo: str, autor: str, fecha: str, texto: str, extra: str = "") -> str:
    cab = f"{tipo} · {autor} · {fecha}"
    if extra:
        cab = f"{cab} · {extra}"
    return f"[{cab}] {texto}"


def componer_compacto(
    home,
    query: str,
    *,
    max_chars: int = MAX_CHARS_COMPACTO,
    budget: int = 0,
    carpeta: str | None = None,
    motor: str | None = None,
    tarea: str | None = None,
    excluir_ids: set[str] | None = None,
) -> dict:
    """Compone contexto quirúrgico acotado a `max_chars` (y `budget` tokens si se indica).

    Prioriza:
      1) hechos vigentes relevantes (y fijados),
      2) episodios de tareas parecidas,
      3) decisiones/reglas/preferencias del usuario y recuerdos directos,
      4) recuerdos normales,
      5) REA / volcados masivos solo al final (o en nivel 3 si la consulta pide explícitamente REA).
    """
    tope_chars = max(256, int(max_chars or MAX_CHARS_COMPACTO))
    if budget and budget > 0:
        tope_chars = min(tope_chars, max(256, int(budget) * 4))
    presupuesto_tokens = max(64, tope_chars // 4)

    if len(home.hippo) == 0:
        return {
            "texto": "",
            "tokens": 0,
            "ids": [],
            "items": [],
            "compacto": True,
            "max_chars": tope_chars,
        }

    q_palabras = _palabras(query)
    pide_rea = consulta_pide_rea(query)
    ambito = ambito_de(carpeta) if carpeta else TU
    ahora = datetime.now(timezone.utc)

    # Vector de consulta para puntuar hechos vigentes sin depender del boost de REA
    try:
        q_vec = home.hippo.lens.encode([query], role="query")[0] if (query or "").strip() else None
    except Exception:
        q_vec = None

    vistos: set[str] = set(excluir_ids or ())
    secciones: list[tuple[str, list[dict]]] = []

    # ── 1. Hechos vigentes (prioridad máxima) ────────────────────────────────────────────────────
    hechos_vivos = home.hechos.vigentes(ambito)
    hechos_puntuados: list[tuple[float, object, Event | None]] = []
    for h in hechos_vivos:
        ev = home.hippo.get(h.evento)
        texto_h = f"{h.tema_dicho or ''} {h.texto}"
        p_h = _palabras(texto_h)
        solape = (len(q_palabras & p_h) / max(len(q_palabras), 1)) if q_palabras else 0.0
        sim = 0.0
        if q_vec is not None and ev is not None:
            try:
                sim = float(home.hippo.vector(ev.id) @ q_vec)
            except Exception:
                sim = 0.0
        peso_base = home.hechos.peso(h, ahora)
        relevancia = (3.0 if h.fijado else 0.0) + 2.0 * solape + 1.5 * max(sim, 0.0) + 0.35 * peso_base
        if h.fijado or solape > 0 or sim >= 0.25 or not q_palabras:
            hechos_puntuados.append((relevancia, h, ev))
    hechos_puntuados.sort(key=lambda t: (-t[0], -t[1].n))

    items_hechos: list[dict] = []
    for _, h, ev in hechos_puntuados[:8]:
        if h.evento in vistos:
            continue
        vistos.add(h.evento)
        autor = procedencia_legible(h.fuente, h.confianza)
        fecha = fecha_legible(h.ultima or h.desde or (ev.ts if ev else ""))
        pref = f"{h.tema_dicho}: " if h.tema_dicho else ""
        extra = f"de {nombre_ambito(h.ambito)}" if h.ambito != TU else ""
        texto_limpio = _limpia_una_linea(pref + h.texto, 260)
        items_hechos.append({
            "id": h.evento,
            "categoria": "hecho",
            "tipo": "hecho",
            "autor": autor,
            "fuente": h.fuente or autor,
            "fecha": fecha,
            "texto": texto_limpio,
            "linea": _linea_item("hecho", autor, fecha, texto_limpio, extra),
        })
    if items_hechos:
        secciones.append(("[hechos vigentes]", items_hechos))

    # ── 2. Episodios de tareas parecidas ─────────────────────────────────────────────────────────
    items_episodios: list[dict] = []
    episodios_mod = getattr(home, "episodios", None)
    if episodios_mod is not None and (query or "").strip():
        try:
            parecidos = episodios_mod.parecidos(query, ambito, limite=4, menos=tarea)
        except Exception:
            parecidos = []
        for ep in parecidos:
            eid = ep.get("evento") or f"ep:{ep.get('tarea', '')}"
            if eid in vistos:
                continue
            vistos.add(eid)
            motor_ep = ep.get("motor_nombre") or ep.get("motor") or "taller"
            autor = f"taller:{ep.get('tarea', '')}:{motor_ep}".rstrip(":")
            fecha = fecha_legible(ep.get("fin") or ep.get("apuntado"))
            partes = [f"Tarea «{ep.get('titulo', '')}»"]
            if ep.get("veredicto"):
                partes.append(f"veredicto={ep['veredicto']}")
            if ep.get("recibo"):
                partes.append(f"recibo={ep['recibo']}")
            if ep.get("correcciones"):
                partes.append("corrección: " + "; ".join(str(c) for c in ep["correcciones"][:2]))
            texto_limpio = _limpia_una_linea(" · ".join(partes), 300)
            items_episodios.append({
                "id": eid,
                "categoria": "episodio",
                "tipo": "episodio",
                "autor": autor,
                "fuente": autor,
                "fecha": fecha,
                "texto": texto_limpio,
                "linea": _linea_item("episodio", autor, fecha, texto_limpio),
            })
    if items_episodios:
        secciones.append(("[episodios de tareas]", items_episodios))

    # ── 3. Decisiones, recuerdos relevantes y (al final) REA / volcados ──────────────────────────
    # Pedimos candidatos al tálamo, pero recalculamos el orden por prioridad quirúrgica para que
    # un informe de REA nunca tape decisiones del usuario ni hechos por coincidencia de nombre.
    ranked = home.thalamus.rank(query, motor=motor, budget=presupuesto_tokens)
    notas_fn = home.hechos.nota_para(carpeta)

    nivel_decisiones: list[tuple[float, Event]] = []
    nivel_normal: list[tuple[float, Event]] = []
    nivel_rea: list[tuple[float, Event]] = []

    for e, score, x in ranked:
        if e.id in vistos:
            continue
        # Puntuación sin la palanca artificial de REA cuando no se pidió REA
        sim = float(x[0])
        lex = float(x[10])
        p_e = _palabras(e.text)
        solape = (len(q_palabras & p_e) / max(len(q_palabras), 1)) if q_palabras else 0.0
        base_score = 1.6 * sim + 0.8 * lex + 0.9 * solape + 0.25 * float(e.trust)

        if es_volcado_o_rea(e):
            if pide_rea:
                nivel_normal.append((score, e))
            else:
                nivel_rea.append((base_score, e))
        elif es_decision_o_usuario(e):
            nivel_decisiones.append((base_score + 0.5, e))
        else:
            nivel_normal.append((base_score, e))

    nivel_decisiones.sort(key=lambda t: -t[0])
    nivel_normal.sort(key=lambda t: -t[0])
    nivel_rea.sort(key=lambda t: -t[0])

    def _construye_items(lista: list[tuple[float, Event]], categoria: str, limite: int, tope_item: int) -> list[dict]:
        out: list[dict] = []
        for _, e in lista:
            if len(out) >= limite:
                break
            if e.id in vistos:
                continue
            vistos.add(e.id)
            autor = procedencia_legible(e.source, e.trust)
            fecha = fecha_legible(e.ts)
            extra = notas_fn(e) or ""
            texto_limpio = _limpia_una_linea(e.text, tope_item)
            out.append({
                "id": e.id,
                "categoria": categoria,
                "tipo": e.kind or "note",
                "autor": autor,
                "fuente": e.source or autor,
                "fecha": fecha,
                "texto": texto_limpio,
                "linea": _linea_item(e.kind or "note", autor, fecha, texto_limpio, extra),
            })
        return out

    items_decisiones = _construye_items(nivel_decisiones, "decision", limite=10, tope_item=MAX_CHARS_ITEM)
    if items_decisiones:
        secciones.append(("[decisiones y contexto prioritario]", items_decisiones))

    items_normales = _construye_items(nivel_normal, "recuerdo", limite=8, tope_item=MAX_CHARS_ITEM)
    if items_normales:
        secciones.append(("[recuerdos relevantes]", items_normales))

    # REA / volcados solo entran al final, acotados a un máximo de 2 extractos breves
    max_rea = 2 if (items_hechos or items_episodios or items_decisiones or items_normales) else 3
    items_rea = _construye_items(nivel_rea, "rea", limite=max_rea, tope_item=MAX_CHARS_VOLCADO)
    if items_rea:
        secciones.append(("[referencias técnicas / REA]", items_rea))

    # ── 4. Empaquetado estricto <= tope_chars ────────────────────────────────────────────────────
    # Reservamos margen proporcional para el pie `[recuerdos: ...]` sin vaciar topes pequeños (ej. 256 chars)
    pie_reserva = min(140, max(36, tope_chars // 5))
    limite_cuerpo = max(80, tope_chars - pie_reserva)
    min_trozo = min(MIN_FRAGMENTO, max(24, limite_cuerpo // 4))

    bloques_texto: list[str] = []
    incluidos: list[dict] = []
    usado = 0

    for titulo, items in secciones:
        lineas_sec: list[str] = []
        coste_cab = len(titulo) + 1 + (2 if bloques_texto else 0)
        if usado + coste_cab + min_trozo > limite_cuerpo:
            break
        usado_sec = coste_cab
        for it in items:
            linea = f"- {it['linea']}"
            extra_nl = 1 if lineas_sec else 0
            if usado + usado_sec + extra_nl + len(linea) <= limite_cuerpo:
                lineas_sec.append(linea)
                incluidos.append(it)
                usado_sec += extra_nl + len(linea)
            else:
                espacio = limite_cuerpo - (usado + usado_sec + extra_nl)
                if espacio >= min_trozo:
                    recortada = _corta(linea, espacio)
                    lineas_sec.append(recortada)
                    incluidos.append({**it, "linea": recortada[2:] if recortada.startswith("- ") else recortada})
                    usado_sec += extra_nl + len(recortada)
                break
        if lineas_sec:
            bloques_texto.append(titulo + "\n" + "\n".join(lineas_sec))
            usado += usado_sec

    if not incluidos:
        return {
            "texto": "",
            "tokens": 0,
            "ids": [],
            "items": [],
            "compacto": True,
            "max_chars": tope_chars,
        }

    # Los episodios no son candidatos de `thalamus.rank()`, así que sus ids no van al pie de feedback
    ids_out = [
        it["id"]
        for it in incluidos
        if it["categoria"] != "episodio" and not str(it["id"]).startswith("ep:")
    ]
    # Guardar en _last del tálamo para que `feedback` siga funcionando después de un recall compacto
    if ranked:
        home.thalamus._last[query] = {e.id: x for e, _, x in ranked}

    cuerpo = "\n\n".join(bloques_texto)
    pie = ""
    if ids_out:
        # Construimos el pie completo sin cortarlo nunca a medias (jamás partir el `]` de cierre)
        max_pie = max(36, tope_chars // 3)
        for k in range(min(len(ids_out), 12), 0, -1):
            resto = len(ids_out) - k
            sufijo = f" (+{resto} más)" if resto > 0 else ""
            candidato = f"\n\n[recuerdos: {', '.join(ids_out[:k])}{sufijo}]"
            if len(candidato) <= max_pie:
                pie = candidato
                break
    espacio_final_cuerpo = tope_chars - len(pie)
    if espacio_final_cuerpo < 40:
        pie = ""
        espacio_final_cuerpo = tope_chars
    if len(cuerpo) > espacio_final_cuerpo:
        cuerpo = _corta(cuerpo, max(16, espacio_final_cuerpo - 1))
        if len(cuerpo) > espacio_final_cuerpo:
            cuerpo = cuerpo[:espacio_final_cuerpo]
    texto_final = cuerpo + pie

    return {
        "texto": texto_final,
        "tokens": count(texto_final),
        "ids": ids_out,
        "items": [
            {
                "id": it["id"],
                "categoria": it["categoria"],
                "tipo": it["tipo"],
                "autor": it["autor"],
                "fuente": it["fuente"],
                "fecha": it["fecha"],
                "texto": it["texto"],
            }
            for it in incluidos
        ],
        "compacto": True,
        "max_chars": tope_chars,
    }
