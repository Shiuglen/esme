"""Memoria en Dos Capas Gobernada por Rutas (OKF — okf-agent-memory, MIT).

Cierra la causa raíz de L-24 (cuando una consulta semántica como «arregla la voz» no recupera
una prohibición crítica sobre `bridge.ts`):
  - Jerarquía estricta: `hold` (3) > `constraint` (2) > `context` (1).
  - Patrones glob `code_refs` (p. ej. `daimon/**`, `app/**`, `**/bridge.ts`) con emparejamiento
    en tiempo polinómico (DP por segmentos + caracteres, inmune a ReDoS).
  - Cadena `superseded_by`: toda regla obsoleta sustituida por otra jamás se inyecta como activa;
    detección de ciclos en O(V + E) sin colgarse y rechazo de ciclos en escritura.
  - Capa Push (<= 400 fichas garantizadas): 100 % determinista por rutas objetivo (`hold` y `constraint`).
  - Capa Pull (<= 1.100 fichas garantizadas): recuerdos semánticos/episódicos filtrando obsoletos.

Escrito 100 % con la biblioteca estándar (sin numpy/onnx/mcp) para preservar el techo < 30 MB RSS.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
import stat
from datetime import datetime, timezone
from pathlib import Path

GOBERNANZA_ARCHIVO = "gobernanza_rutas.json"
VERSION_GOBERNANZA = 1
MAX_BYTES_GOBERNANZA = 2 * 1024 * 1024

MAX_FICHAS_PUSH = 400
MAX_CHARS_PUSH = MAX_FICHAS_PUSH * 4
MAX_FICHAS_PULL = 1100
MAX_CHARS_PULL = MAX_FICHAS_PULL * 4

MAX_LONGITUD_GLOB = 256
MAX_SEGMENTOS_GLOB = 64

PRIORIDAD_NIVEL: dict[str, int] = {
    "hold": 3,
    "constraint": 2,
    "context": 1,
}
NIVELES_VALIDOS = frozenset(PRIORIDAD_NIVEL)
NIVELES_PUSH = frozenset({"hold", "constraint"})

_RE_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_RE_ID_VALIDO = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
_RE_PEM = re.compile(
    r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)",
    re.IGNORECASE,
)
_RE_URL_CREDS = re.compile(r"\b([a-z][a-z0-9+.-]{1,15}://)([^/\s:@]+):([^/\s@]+)@", re.IGNORECASE)
_RE_KV_SECRETO = re.compile(
    r"\b([A-Za-z0-9_]*(?:API_KEY|SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY|ACCESS_KEY)[A-Za-z0-9_]*)"
    r"\s*([=:])\s*(['\"]?)([^\s'\",;]{4,})\3",
    re.IGNORECASE,
)
_RE_SECRETOS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\bsk-(?:ant|proj|live|test|or-v1)-[A-Za-z0-9_-]{8,}\b"),
    re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{12,}\b"),
    re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b"),
    re.compile(r"\bglpat-[A-Za-z0-9_-]{12,}\b"),
    re.compile(r"\bAIza[0-9A-Za-z_-]{20,}\b"),
    re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
    re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}\b"),
    re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b"),
    re.compile(r"\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}\b", re.IGNORECASE),
)


def redactar_secretos(texto: str) -> str:
    """Redacta patrones de claves, credenciales URL, Basic/Bearer, JWT y bloques PEM."""
    out = _RE_PEM.sub("[SECRETO_REDACTADO]", str(texto or ""))
    out = _RE_URL_CREDS.sub(r"\1\2:[SECRETO_REDACTADO]@", out)
    out = _RE_KV_SECRETO.sub(r"\1\2[SECRETO_REDACTADO]", out)
    for pat in _RE_SECRETOS:
        out = pat.sub("[SECRETO_REDACTADO]", out)
    return out


def estimar_fichas(texto: str) -> int:
    return math.ceil(len(texto) / 4) if texto else 0


def _escapar_xml(texto: str) -> str:
    """Escapa todos los metacaracteres XML (incluida comilla simple) para impedir cualquier ruptura de etiqueta."""
    limpio = _RE_CONTROL.sub("", str(texto or ""))
    limpio = " ".join(limpio.split())
    return (
        limpio.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
        .replace("'", "&#39;")
    )


def _cortar_escapado(texto: str, max_len: int) -> str:
    """Escapa a XML (incluida `'`) y acota a <= `max_len` caracteres sin partir nunca una entidad `&...;`."""
    if max_len <= 0:
        return ""
    limpio = " ".join(_RE_CONTROL.sub("", str(texto or "")).split())
    out: list[str] = []
    usado = 0
    for ch in limpio:
        esc = (
            "&amp;" if ch == "&" else
            "&lt;" if ch == "<" else
            "&gt;" if ch == ">" else
            "&quot;" if ch == '"' else
            "&#39;" if ch == "'" else
            ch
        )
        if usado + len(esc) > max_len:
            while out and usado + 1 > max_len:
                usado -= len(out.pop())
            if usado + 1 <= max_len:
                out.append("…")
            break
        out.append(esc)
        usado += len(esc)
    return "".join(out).rstrip()


def _normalizar_absoluta(ruta_posix: str) -> str | None:
    partes: list[str] = []
    for seg in ruta_posix.split("/"):
        if not seg or seg == ".":
            continue
        if seg == "..":
            if partes:
                partes.pop()
        else:
            partes.append(seg)
    return "/" + "/".join(partes)


def normalizar_ruta(ruta: str, raiz: str | None = None) -> str | None:
    """Normaliza una ruta a forma POSIX relativa limpia (sin `\\`, `//`, `/./` ni traversal fuera de raíz).

    Si se pasa `raiz` y la ruta de entrada es absoluta, exige estrictamente que esté contenida dentro
    de `raiz` (rechazando rutas hermanas como `/tmp/app-evil/...` o `/etc/passwd` con `None`).
    """
    if not isinstance(ruta, str):
        return None
    if not ruta.strip() or _RE_CONTROL.search(ruta):
        return None
    s = ruta.strip().replace("\\", "/")
    es_abs = s.startswith("/") or bool(re.match(r"^[A-Za-z]:/", s))
    if raiz:
        r_cruda = raiz.strip().replace("\\", "/")
        r_abs = _normalizar_absoluta(r_cruda) if r_cruda.startswith("/") else r_cruda.rstrip("/")
        if es_abs:
            s_abs = _normalizar_absoluta(s) if s.startswith("/") else s
            if not r_abs or s_abs is None:
                return None
            if s_abs == r_abs:
                return None
            prefijo = r_abs if r_abs == "/" else r_abs + "/"
            if not s_abs.startswith(prefijo):
                return None
            s = s_abs[len(prefijo):]
        else:
            if r_cruda and s.startswith(r_cruda.rstrip("/") + "/"):
                s = s[len(r_cruda.rstrip("/")) + 1:]
    while s.startswith("/"):
        s = s[1:]
    partes: list[str] = []
    for seg in s.split("/"):
        if not seg or seg == ".":
            continue
        if seg == "..":
            if not partes:
                return None
            partes.pop()
        else:
            partes.append(seg)
    return "/".join(partes) if partes else None


def normalizar_glob(patron: str) -> str | None:
    """Normaliza y valida un patrón glob de `code_refs`."""
    if not isinstance(patron, str):
        return None
    limpio = patron.strip().replace("\\", "/")
    if not limpio or len(limpio) > MAX_LONGITUD_GLOB or _RE_CONTROL.search(limpio):
        return None
    while limpio.startswith("./"):
        limpio = limpio[2:]
    while limpio.startswith("/"):
        limpio = limpio[1:]
    segs = [s for s in limpio.split("/") if s and s != "."]
    if not segs or len(segs) > MAX_SEGMENTOS_GLOB:
        return None
    if any(s == ".." for s in segs):
        return None
    # Colapsa `**/**` repetidos en un único `**`
    compactos: list[str] = []
    for s in segs:
        if s == "**" and compactos and compactos[-1] == "**":
            continue
        compactos.append(s)
    return "/".join(compactos)


def _casa_segmento(patron: str, texto: str) -> bool:
    """Empareja un segmento individual con `*` y `?` en O(N*M) sin expresiones regulares (cero ReDoS)."""
    pi = ti = 0
    estrella = -1
    marca_t = 0
    plen, tlen = len(patron), len(texto)
    while ti < tlen:
        if pi < plen and (patron[pi] == "?" or patron[pi] == texto[ti]):
            pi += 1
            ti += 1
        elif pi < plen and patron[pi] == "*":
            estrella = pi
            marca_t = ti
            pi += 1
        elif estrella != -1:
            pi = estrella + 1
            marca_t += 1
            ti = marca_t
        else:
            return False
    while pi < plen and patron[pi] == "*":
        pi += 1
    return pi == plen


def casa_glob(patron: str, ruta: str) -> bool:
    """Empareja un patrón glob (`daimon/**`, `app/**`, `**/bridge.ts`) contra una ruta POSIX en tiempo polinómico."""
    p_norm = normalizar_glob(patron)
    r_norm = normalizar_ruta(ruta)
    if p_norm is None or r_norm is None:
        return False
    p_segs = p_norm.split("/")
    r_segs = r_norm.split("/")
    m, n = len(p_segs), len(r_segs)
    # DP booleano O(m * n): dp[i][j] = p_segs[i:] casa con r_segs[j:]
    dp = [[False] * (n + 1) for _ in range(m + 1)]
    dp[m][n] = True
    for i in range(m - 1, -1, -1):
        if p_segs[i] == "**":
            dp[i][n] = dp[i + 1][n]
            for j in range(n - 1, -1, -1):
                dp[i][j] = dp[i + 1][j] or dp[i][j + 1]
        else:
            for j in range(n - 1, -1, -1):
                if dp[i + 1][j + 1] and _casa_segmento(p_segs[i], r_segs[j]):
                    dp[i][j] = True
    return dp[0][0]


def _especificidad_glob(patron: str) -> tuple[int, int]:
    """Mayor puntuación = patrón más específico (menos comodines, más segmentos literales)."""
    segs = patron.split("/")
    literales = sum(1 for s in segs if "*" not in s and "?" not in s)
    dobles = sum(1 for s in segs if s == "**")
    return (literales * 10 - dobles * 5, len(patron))


def detectar_ciclos_superseded(reglas: dict[str, dict]) -> list[list[str]]:
    """Detecta todos los ciclos en la cadena `superseded_by` en O(V + E) sin colgarse nunca."""
    estado: dict[str, int] = {}  # 0=no visitado, 1=en pila, 2=cerrado
    ciclos: list[list[str]] = []
    vistos_firma: set[tuple[str, ...]] = set()

    for inicio in sorted(reglas):
        if estado.get(inicio, 0) != 0:
            continue
        pila: list[str] = []
        pos_en_pila: dict[str, int] = {}
        actual: str | None = inicio
        while actual is not None and actual in reglas:
            st = estado.get(actual, 0)
            if st == 2:
                break
            if st == 1:
                idx = pos_en_pila[actual]
                ciclo = pila[idx:] + [actual]
                nucleo = ciclo[:-1]
                rotacion = min(tuple(nucleo[k:] + nucleo[:k]) for k in range(len(nucleo)))
                if rotacion not in vistos_firma:
                    vistos_firma.add(rotacion)
                    ciclos.append(ciclo)
                break
            estado[actual] = 1
            pos_en_pila[actual] = len(pila)
            pila.append(actual)
            sig = reglas[actual].get("superseded_by")
            actual = sig if isinstance(sig, str) and sig.strip() else None
        for nodo in pila:
            estado[nodo] = 2
    return ciclos


def _crearia_ciclo(reglas: dict[str, dict], origen: str, destino: str) -> bool:
    """Devuelve True si añadir `origen.superseded_by = destino` cerraría un ciclo."""
    if origen == destino:
        return True
    visitados: set[str] = {origen}
    actual: str | None = destino
    while actual is not None:
        if actual in visitados:
            return True
        visitados.add(actual)
        reg = reglas.get(actual)
        if not reg:
            break
        sig = reg.get("superseded_by")
        actual = sig if isinstance(sig, str) and sig.strip() else None
    return False


def _json_canonico(obj) -> str:
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _huella(obj) -> str:
    return hashlib.sha256(_json_canonico(obj).encode("utf-8")).hexdigest()


class GobernanzaRutas:
    """Registro determinista de reglas gobernadas por ruta (`hold > constraint > context`),
    cadena `superseded_by` acíclica y composición en dos capas (Push <= 400 fichas, Pull <= 1.100 fichas)."""

    def __init__(self, ruta_archivo: Path | None = None, reglas: list[dict] | None = None) -> None:
        self.ruta_archivo = Path(ruta_archivo).expanduser() if ruta_archivo is not None else None
        self._reglas: dict[str, dict] = {}
        if reglas:
            for r in reglas:
                self._insertar_cruda(r)

    @classmethod
    def cargar(cls, ruta_archivo: Path) -> "GobernanzaRutas":
        """Carga de forma atómica con `O_RDONLY | O_NOFOLLOW` + `fstat`.

        Solo devuelve registro vacío ante `FileNotFoundError` (ENOENT real); cualquier enlace
        simbólico (incluido un symlink colgante -> ELOOP) se rechaza con excepción.
        """
        ruta = Path(ruta_archivo).expanduser()
        fd = -1
        try:
            flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
            try:
                fd = os.open(ruta, flags)
            except FileNotFoundError:
                return cls(ruta_archivo=ruta)
            st = os.fstat(fd)
            if not stat.S_ISREG(st.st_mode):
                raise ValueError(f"{ruta} no es un archivo regular")
            if st.st_size <= 0 or st.st_size > MAX_BYTES_GOBERNANZA:
                raise ValueError(f"{ruta} excede el tamaño permitido")
            if hasattr(os, "getuid") and st.st_uid != os.getuid():
                raise ValueError(f"{ruta} pertenece a otro usuario")
            if (stat.S_IMODE(st.st_mode) & 0o022) != 0:
                raise ValueError(f"{ruta} tiene permisos escribibles por grupo/otros")
            with os.fdopen(fd, "rb") as fh:
                fd = -1
                bruto = fh.read(MAX_BYTES_GOBERNANZA + 1)
        finally:
            if fd >= 0:
                os.close(fd)
        if len(bruto) > MAX_BYTES_GOBERNANZA:
            raise ValueError(f"{ruta} excede el tamaño permitido")
        datos = json.loads(bruto.decode("utf-8"))
        if not isinstance(datos, dict) or datos.get("version") != VERSION_GOBERNANZA or not isinstance(datos.get("reglas"), list):
            raise ValueError(f"formato de gobernanza inválido en {ruta}")
        huella = datos.get("huella")
        if not isinstance(huella, dict) or huella.get("algoritmo") != "sha256" or not isinstance(huella.get("valor"), str):
            raise ValueError(f"falta huella SHA-256 en {ruta}")
        sin_huella = {k: v for k, v in datos.items() if k != "huella"}
        if _huella(sin_huella) != huella["valor"]:
            raise ValueError(f"la huella SHA-256 de {ruta} no coincide: archivo alterado")
        return cls(ruta_archivo=ruta, reglas=datos["reglas"])

    def _insertar_cruda(self, r: dict) -> dict:
        if not isinstance(r, dict):
            raise ValueError("la regla debe ser un diccionario")
        rid = str(r.get("id") or "").strip()
        if not _RE_ID_VALIDO.fullmatch(rid):
            raise ValueError(f"id de regla inválido: {rid!r}")
        nivel = str(r.get("nivel") or "").strip().lower()
        if nivel not in NIVELES_VALIDOS:
            raise ValueError(f"nivel de regla inválido ({nivel!r}); usa hold, constraint o context")
        texto = redactar_secretos(" ".join(_RE_CONTROL.sub("", str(r.get("texto") or "")).split()))
        if not texto:
            raise ValueError("el texto de la regla no puede estar vacío")
        raw_refs = r.get("code_refs")
        if not isinstance(raw_refs, list) or not raw_refs:
            raise ValueError("la regla debe declarar al menos un patrón en `code_refs`")
        refs: list[str] = []
        for pat in raw_refs:
            norm = normalizar_glob(pat)
            if norm is None:
                raise ValueError(f"patrón `code_refs` inválido: {pat!r}")
            if norm not in refs:
                refs.append(norm)
        sup = r.get("superseded_by")
        sup_norm: str | None = None
        if sup is not None and str(sup).strip():
            sup_norm = str(sup).strip()
            if not _RE_ID_VALIDO.fullmatch(sup_norm):
                raise ValueError(f"`superseded_by` inválido: {sup_norm!r}")
        fuente = " ".join(_RE_CONTROL.sub("", str(r.get("fuente") or "usuario")).split())[:64] or "usuario"
        fecha = str(r.get("fecha") or datetime.now(timezone.utc).strftime("%Y-%m-%d"))[:10]
        motivo = redactar_secretos(" ".join(_RE_CONTROL.sub("", str(r.get("motivo") or "")).split()))[:240]
        limpia = {
            "id": rid,
            "nivel": nivel,
            "texto": texto,
            "code_refs": refs,
            "superseded_by": sup_norm,
            "fuente": fuente,
            "fecha": fecha,
            "motivo": motivo,
        }
        self._reglas[rid] = limpia
        return limpia

    def registrar(
        self,
        *,
        id: str,
        nivel: str,
        texto: str,
        code_refs: list[str],
        superseded_by: str | None = None,
        fuente: str = "usuario",
        fecha: str | None = None,
        motivo: str = "",
    ) -> dict:
        """Registra una regla validando jerarquía, `code_refs`, existencia de `superseded_by` y ausencia de ciclos."""
        rid = str(id or "").strip()
        sup_norm = str(superseded_by).strip() if superseded_by is not None and str(superseded_by).strip() else None
        if sup_norm is not None:
            if _crearia_ciclo(self._reglas, rid, sup_norm):
                raise ValueError(f"ciclo detectado en `superseded_by`: {rid} -> {sup_norm}")
            if sup_norm not in self._reglas:
                raise ValueError(f"la regla sustituta `superseded_by` no existe: {sup_norm}")
        regla = self._insertar_cruda({
            "id": rid,
            "nivel": nivel,
            "texto": texto,
            "code_refs": code_refs,
            "superseded_by": sup_norm,
            "fuente": fuente,
            "fecha": fecha or datetime.now(timezone.utc).strftime("%Y-%m-%d"),
            "motivo": motivo,
        })
        if self.ruta_archivo is not None:
            self.guardar()
        return dict(regla)

    def sustituir(self, antigua_id: str, nueva_id: str) -> dict:
        """Marca `antigua_id` como obsoleta (`superseded_by = nueva_id`), rechazando referencias inexistentes o ciclos."""
        if antigua_id not in self._reglas:
            raise KeyError(f"regla antigua no existe: {antigua_id}")
        if nueva_id not in self._reglas:
            raise KeyError(f"regla nueva no existe: {nueva_id}")
        if _crearia_ciclo(self._reglas, antigua_id, nueva_id):
            raise ValueError(f"ciclo detectado en `superseded_by`: {antigua_id} -> {nueva_id}")
        self._reglas[antigua_id] = {**self._reglas[antigua_id], "superseded_by": nueva_id}
        if self.ruta_archivo is not None:
            self.guardar()
        return dict(self._reglas[antigua_id])

    def ids_obsoletas(self) -> set[str]:
        """IDs de las reglas con `superseded_by` apuntando a una regla existente (un ID fantasma no desactiva un `hold`)."""
        return {
            rid for rid, r in self._reglas.items()
            if isinstance(r.get("superseded_by"), str)
            and r["superseded_by"].strip()
            and r["superseded_by"].strip() in self._reglas
        }

    def ciclos(self) -> list[list[str]]:
        return detectar_ciclos_superseded(self._reglas)

    def reglas_activas(self) -> list[dict]:
        obsoletas = self.ids_obsoletas()
        return [
            dict(r) for rid, r in sorted(self._reglas.items())
            if rid not in obsoletas
        ]

    def listar(self) -> list[dict]:
        return [dict(self._reglas[k]) for k in sorted(self._reglas)]

    def capa_push(
        self,
        rutas: list[str],
        *,
        max_fichas: int | None = MAX_FICHAS_PUSH,
        raiz: str | None = None,
    ) -> dict:
        """Capa Push (<= 400 fichas): recupera de forma 100 % determinista todas las reglas vigentes
        `hold` y `constraint` cuyas `code_refs` casan con `rutas`, ordenadas estrictamente `hold > constraint`."""
        valor_fichas = MAX_FICHAS_PUSH if (max_fichas is None or isinstance(max_fichas, bool)) else int(max_fichas)
        tope_fichas = max(48, min(MAX_FICHAS_PUSH, valor_fichas))
        tope_chars = tope_fichas * 4

        rutas_norm: list[str] = []
        for rt in rutas or []:
            n = normalizar_ruta(rt, raiz=raiz)
            if n and n not in rutas_norm:
                rutas_norm.append(n)

        ciclos_det = self.ciclos()
        obsoletas = self.ids_obsoletas()
        obsoletas_coincidentes: list[str] = []
        coincidentes: list[tuple[int, tuple[int, int], str, dict, list[str], str]] = []

        for rid, r in self._reglas.items():
            rutas_match = [rt for rt in rutas_norm if any(casa_glob(p, rt) for p in r["code_refs"])]
            if not rutas_match:
                continue
            if rid in obsoletas:
                obsoletas_coincidentes.append(rid)
                continue
            if r["nivel"] not in NIVELES_PUSH:
                continue
            patrones_match = [p for p in r["code_refs"] if any(casa_glob(p, rt) for rt in rutas_match)]
            mejor_patron = max(patrones_match, key=_especificidad_glob)
            coincidentes.append((PRIORIDAD_NIVEL[r["nivel"]], _especificidad_glob(mejor_patron), rid, r, rutas_match, mejor_patron))

        # Jerarquía estricta: hold (3) > constraint (2), luego especificidad de patrón, luego id determinista
        coincidentes.sort(key=lambda t: (-t[0], -t[1][0], -t[1][1], t[2]))

        if not coincidentes:
            return {
                "bloque": "",
                "fichas": 0,
                "reglas": [],
                "ids": [],
                "holds": 0,
                "constraints": 0,
                "obsoletas_excluidas": sorted(obsoletas_coincidentes),
                "ciclos_detectados": ciclos_det,
                "truncadas": 0,
            }

        rutas_attr = _cortar_escapado(",".join(rutas_norm), min(120, max(0, tope_chars // 8)))
        cabecera = f'<gobernanza_rutas capa="push" rutas="{rutas_attr}">\n' if (rutas_attr and tope_chars >= 260) else '<gobernanza_rutas capa="push">\n'
        pie = "\n</gobernanza_rutas>"
        espacio = tope_chars - len(cabecera) - len(pie)

        lineas: list[str] = []
        incluidas: list[dict] = []
        usado = 0
        truncadas = 0

        for _, _, rid, r, rutas_match, patron_match in coincidentes:
            etiqueta = r["nivel"].upper()
            ref_txt = _cortar_escapado(patron_match, 48)
            fuente = _cortar_escapado(r["fuente"], 32)
            fecha = _cortar_escapado(r["fecha"], 10)
            prefijos_candidatos = [
                f"- [{etiqueta} | id={_cortar_escapado(rid, 40)} | ref={ref_txt} | fuente={fuente} | fecha={fecha}] ",
                f"- [{etiqueta} | id={_cortar_escapado(rid, 20)} | ref={_cortar_escapado(patron_match, 20)}] ",
                f"- [{etiqueta}] ",
            ]
            tope_texto = 280 if r["nivel"] == "hold" else 200
            sep = 1 if lineas else 0
            metida = False

            for idx_p, prefijo in enumerate(prefijos_candidatos):
                disponible_total = espacio - usado - sep
                # Solo compactamos el prefijo si el completo no deja sitio para el texto
                if idx_p > 0 and r["nivel"] != "hold" and lineas:
                    break
                linea_entera = prefijo + _cortar_escapado(r["texto"], tope_texto)
                if len(linea_entera) <= disponible_total:
                    lineas.append(linea_entera)
                    incluidas.append({**r, "rutas_coincidentes": rutas_match, "code_ref_coincidente": patron_match})
                    usado += sep + len(linea_entera)
                    metida = True
                    break
                libre = disponible_total - len(prefijo)
                min_cuerpo = 16 if (r["nivel"] == "hold" and not lineas) else 24
                if libre >= min_cuerpo:
                    rec = prefijo + _cortar_escapado(r["texto"], libre)
                    if len(rec) <= disponible_total:
                        lineas.append(rec)
                        incluidas.append({**r, "rutas_coincidentes": rutas_match, "code_ref_coincidente": patron_match})
                        usado += sep + len(rec)
                        metida = True
                        break
            if not metida:
                truncadas += 1

        bloque = (cabecera + "\n".join(lineas) + pie) if lineas else ""
        return {
            "bloque": bloque,
            "fichas": estimar_fichas(bloque),
            "reglas": incluidas,
            "ids": [r["id"] for r in incluidas],
            "holds": sum(1 for r in incluidas if r["nivel"] == "hold"),
            "constraints": sum(1 for r in incluidas if r["nivel"] == "constraint"),
            "obsoletas_excluidas": sorted(obsoletas_coincidentes),
            "ciclos_detectados": ciclos_det,
            "truncadas": truncadas,
        }

    def filtrar_pull(
        self,
        items: list[dict],
        *,
        rutas: list[str] | None = None,
        excluir_ids: set[str] | None = None,
        max_fichas: int | None = MAX_FICHAS_PULL,
        raiz: str | None = None,
    ) -> dict:
        """Capa Pull (<= 1.100 fichas): incorpora reglas activas `context` que casen con `rutas`
        y recuerdos semánticos/episódicos, filtrando siempre cualquier elemento obsoleto (`superseded_by`)."""
        valor_fichas = MAX_FICHAS_PULL if (max_fichas is None or isinstance(max_fichas, bool)) else int(max_fichas)
        tope_fichas = max(64, min(MAX_FICHAS_PULL, valor_fichas))
        tope_chars = tope_fichas * 4
        obsoletas = self.ids_obsoletas()
        fuera = set(excluir_ids or set()) | obsoletas

        rutas_norm: list[str] = []
        for rt in rutas or []:
            n = normalizar_ruta(rt, raiz=raiz)
            if n and n not in rutas_norm:
                rutas_norm.append(n)

        candidatos: list[dict] = []
        vistos: set[str] = set()
        filtrados_obsoletos: list[str] = []

        # 1. Reglas activas `context` relevantes a las rutas (jerarquía inferior a hold/constraint)
        for rid, r in sorted(self._reglas.items()):
            if r["nivel"] != "context":
                continue
            if rid in obsoletas:
                filtrados_obsoletos.append(rid)
                continue
            if rid in fuera:
                continue
            if rutas_norm and not any(casa_glob(p, rt) for p in r["code_refs"] for rt in rutas_norm):
                continue
            vistos.add(rid)
            candidatos.append({
                "id": rid,
                "tipo": "context",
                "fuente": r["fuente"],
                "fecha": r["fecha"],
                "texto": r["texto"],
            })

        # 2. Recuerdos semánticos/episódicos externos filtrando obsoletos
        for it in items or []:
            if not isinstance(it, dict):
                continue
            iid = str(it.get("id") or "").strip()
            sup = it.get("superseded_by")
            if (isinstance(sup, str) and sup.strip()) or (iid and iid in obsoletas):
                if iid:
                    filtrados_obsoletos.append(iid)
                continue
            if iid and (iid in fuera or iid in vistos):
                continue
            texto = " ".join(_RE_CONTROL.sub("", str(it.get("texto") or it.get("text") or "")).split())
            if not texto:
                continue
            if iid:
                vistos.add(iid)
            candidatos.append({
                "id": iid or f"pull-{len(candidatos) + 1}",
                "tipo": str(it.get("tipo") or it.get("kind") or "recuerdo"),
                "fuente": str(it.get("autor") or it.get("fuente") or it.get("source") or "mente-esme"),
                "fecha": str(it.get("fecha") or it.get("ts") or "sin-fecha")[:10],
                "texto": texto,
            })

        if not candidatos:
            return {
                "bloque": "",
                "fichas": 0,
                "items": [],
                "ids": [],
                "obsoletas_excluidas": sorted(set(filtrados_obsoletos)),
            }

        cabecera = '<memoria_esme capa="pull">\n'
        pie = "\n</memoria_esme>"
        espacio = tope_chars - len(cabecera) - len(pie)
        lineas: list[str] = []
        incluidos: list[dict] = []
        usado = 0

        for it in candidatos:
            prefijo = f"- [{_cortar_escapado(it['tipo'], 24)} | fuente={_cortar_escapado(it['fuente'], 40)} | fecha={_cortar_escapado(it['fecha'], 10)}] "
            cuerpo = _cortar_escapado(it["texto"], 380)
            linea = prefijo + cuerpo
            sep = 1 if lineas else 0
            if usado + sep + len(linea) <= espacio:
                lineas.append(linea)
                incluidos.append(it)
                usado += sep + len(linea)
            else:
                libre = espacio - usado - sep - len(prefijo)
                if libre >= 24:
                    rec = prefijo + _cortar_escapado(it["texto"], libre)
                    if usado + sep + len(rec) <= espacio:
                        lineas.append(rec)
                        incluidos.append(it)
                        usado += sep + len(rec)
                break

        bloque = (cabecera + "\n".join(lineas) + pie) if lineas else ""
        return {
            "bloque": bloque,
            "fichas": estimar_fichas(bloque),
            "items": incluidos,
            "ids": [it["id"] for it in incluidos],
            "obsoletas_excluidas": sorted(set(filtrados_obsoletos)),
        }

    def exportar(self) -> dict:
        sin_huella = {
            "version": VERSION_GOBERNANZA,
            "actualizado": datetime.now(timezone.utc).isoformat(),
            "reglas": self.listar(),
        }
        return {**sin_huella, "huella": {"algoritmo": "sha256", "valor": _huella(sin_huella)}}

    def guardar(self, ruta_destino: Path | None = None) -> dict:
        destino = Path(ruta_destino or self.ruta_archivo or "").expanduser()
        if not str(destino):
            raise ValueError("falta ruta_archivo para guardar GobernanzaRutas")
        destino.parent.mkdir(parents=True, exist_ok=True)
        if destino.is_symlink():
            raise ValueError(f"{destino} es un enlace simbólico: rechazado por seguridad")
        datos = self.exportar()
        contenido = (json.dumps(datos, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
        tmp = destino.parent / f".{destino.name}.{os.getpid()}.{os.urandom(4).hex()}.tmp"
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
        os.replace(tmp, destino)
        return datos
