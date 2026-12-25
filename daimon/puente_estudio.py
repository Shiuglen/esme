"""CLI JSON seguro del Puente de Mente Viva para Esme Estudio v3 (100 % biblioteca estándar Python).

Conecta los motores `daimon.suenio` v3 (`reescalar_homeostatico_shy`) y `daimon.gobernanza_rutas`
(`GobernanzaRutas`, `PRIORIDAD_NIVEL`, `redactar_secretos`) sobre una carpeta aislada (`--ruta-datos`).

INVARIANTES DUROS DE SEGURIDAD:
- Bloqueo fail-closed inmediato de cualquier ruta que apunte o resuelva hacia la mente local (`ESME_DATA_DIR` / `~/esme/data/mente_v2`),
  `~/.config/Esme/mente` (incluso con `HOME` manipulado), `~/rea`, `~/.ssh`, `.claude`, `.docker`,
  `claves.env`, rutas del sistema, traversal (`..`) o enlaces simbólicos.
- Lectura segura sin TOCTOU con `O_RDONLY | O_NOFOLLOW` + verificación de ancestros sin symlinks +
  esquema cerrado, detección de ciclos `reemplaza` y sellos SHA-256 verificados con `hmac.compare_digest`.
- Escritura atómica con `O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW` (`0600`) + `fsync` + `os.replace`
  y `allow_nan=False` en toda serialización JSON.
- Cero importaciones pesadas (sin `numpy`, `onnx`, `mcp`): arranque sub-50 ms y < 30 MB VmRSS.

Uso:
    python3 -m daimon.puente_estudio --ruta-datos <dir> --accion <grafo|suenio|buscar> [--consulta <q>]
"""
from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import math
import os
import re
import stat
import sys
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

try:
    import pwd
except ImportError:  # pragma: no cover
    pwd = None  # type: ignore[assignment]

from .gobernanza_rutas import (
    GOBERNANZA_ARCHIVO,
    GobernanzaRutas,
    NIVELES_VALIDOS,
    PRIORIDAD_NIVEL,
    VERSION_GOBERNANZA,
    redactar_secretos,
)
from .suenio import (
    ARCHIVO_ESTADO_SUENIO_V2,
    PESO_MINIMO_SHY_DEFECTO,
    VERSION_SUENIO_V2,
    VERSION_SUENIO_V3,
    reescalar_homeostatico_shy,
)

VERSION_PUENTE_ESTUDIO = 1
ARCHIVO_NODOS_JSONL = "mente-bitemporal.jsonl"
ARCHIVO_ARISTAS_JSONL = "aristas-bitemporales.jsonl"
ARCHIVO_SUENIO_JSON = "suenio-estudio.json"
MAX_BYTES_ARCHIVO = 4 * 1024 * 1024  # 4 MiB
MAX_CHARS_TEXTO_NODO = 1200

_RE_CONTROL_RUTA = re.compile(r"[\x00-\x1f\x7f]")
_RE_SHA256 = re.compile(r"^[a-f0-9]{64}$")
_RE_ISO_ESTRICTA = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$")
_RE_DOMINIO_LIMPIO = re.compile(r"^[a-z0-9][a-z0-9._:/-]{0,63}$")
_RE_SECRETOS_EXTRA = re.compile(r"\b(?:npm_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}|pypi-AgEI[A-Za-z0-9_-]{20,})\b")

_CLAVES_PROTOTIPO = frozenset({"__proto__", "constructor", "prototype"})
_CLAVES_NODO_PERMITIDAS = frozenset({
    "id",
    "texto",
    "nivel",
    "dominio",
    "claveSemantica",
    "validoDesde",
    "reemplazadoEn",
    "reemplazadoPor",
    "confianza",
    "origen",
    "bajaFrecuenciaCritica",
    "archivado",
    "sha256",
})
_CLAVES_ARISTA_PERMITIDAS = frozenset({"id", "origen", "destino", "tipo", "motivo", "creadaEn", "sha256"})
_CLAVES_SUENIO_ESTADO_PERMITIDAS = frozenset({"version", "ciclos", "ultimoSuenio", "sha256"})
_CLAVES_INFORME_PERMITIDAS = frozenset({
    "version",
    "ciclo",
    "ejecutadoEn",
    "checkpointSha256",
    "reciboSha256",
    "fases",
    "nodosConsolidados",
    "nodosPodados",
    "holdsIntactos",
    "shy",
    "totalAristas",
})
_SEGMENTOS_PROHIBIDOS = frozenset({
    "mente_v2",
    ".ssh",
    ".gnupg",
    ".aws",
    ".kube",
    ".git",
    ".claude",
    ".docker",
    ".npmrc",
    ".netrc",
    ".git-credentials",
    "claves.env",
})
_STOPWORDS = frozenset({
    "de", "la", "que", "el", "en", "y", "a", "los", "se", "del", "las", "un", "por", "con", "una",
    "su", "para", "es", "al", "lo", "como", "mas", "pero", "sus", "le", "ya", "o", "este", "esta",
    "the", "and", "that", "for", "with", "this", "from", "are", "was", "have", "will", "your",
})


class RutaProhibidaError(PermissionError):
    """Error fail-closed cuando `--ruta-datos` apunta a una ruta prohibida o symlink."""


def _redactar_total(texto: str) -> str:
    return _RE_SECRETOS_EXTRA.sub("[SECRETO_REDACTADO]", redactar_secretos(str(texto or "")))


def _normalizar_para_json_js(obj: Any) -> Any:
    """Normaliza floats enteros (1.0 -> 1) para producir SHA-256 bit-idéntico al `jsonCanonico` de Node/TS."""
    if isinstance(obj, bool) or obj is None or isinstance(obj, (str, int)):
        return obj
    if isinstance(obj, float):
        if not math.isfinite(obj):
            raise ValueError(f"número no finito prohibido en JSON: {obj!r}")
        return int(obj) if obj.is_integer() else obj
    if isinstance(obj, dict):
        return {k: _normalizar_para_json_js(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_normalizar_para_json_js(v) for v in obj]
    return obj


def _json_canonico(obj: Any) -> str:
    return json.dumps(
        _normalizar_para_json_js(obj),
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
        allow_nan=False,
    )


def _json_canonico_py_nativo(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def _sha256_hex(texto: str) -> str:
    return hashlib.sha256(texto.encode("utf-8")).hexdigest()


def _validar_iso_utc(valor: Any, nombre_campo: str = "ahora") -> str:
    if not isinstance(valor, str) or not _RE_ISO_ESTRICTA.match(valor.strip()):
        raise ValueError(f"{nombre_campo} no es una fecha ISO-8601 UTC válida: {valor!r}")
    s = valor.strip()
    iso_parse = s[:-1] + "+00:00" if s.endswith("Z") else s
    try:
        dt = datetime.fromisoformat(iso_parse)
    except ValueError as exc:
        raise ValueError(f"{nombre_campo} tiene fecha ISO-8601 inválida: {valor!r}") from exc
    if dt.tzinfo is None:
        raise ValueError(f"{nombre_campo} debe incluir zona horaria explícita (Z u offset)")
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _quitar_tildes(texto: str) -> str:
    nfd = unicodedata.normalize("NFD", str(texto or ""))
    return "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")


def _tokenizar(texto: str) -> list[str]:
    norm = _quitar_tildes(unicodedata.normalize("NFKC", texto)).lower()
    crudos = re.findall(r"[a-z0-9._/-]{2,}", norm)
    out: list[str] = []
    for t in crudos:
        limpio = t.strip("._/-")
        if len(limpio) >= 2 and limpio not in _STOPWORDS:
            out.append(limpio)
    return out


def _verificar_sin_claves_prototipo(obj: Any, profundidad: int = 0) -> None:
    if profundidad > 16:
        raise ValueError("estructura JSON demasiado profunda")
    if isinstance(obj, dict):
        for k, v in obj.items():
            if str(k) in _CLAVES_PROTOTIPO:
                raise ValueError(f"clave de prototipo prohibida en JSON: {k!r}")
            _verificar_sin_claves_prototipo(v, profundidad + 1)
    elif isinstance(obj, list):
        for item in obj:
            _verificar_sin_claves_prototipo(item, profundidad + 1)


def _homes_usuario() -> tuple[Path, ...]:
    homes: list[Path] = []
    seen: set[str] = set()
    for cand in (os.path.expanduser("~"),):
        if cand:
            p = Path(os.path.normpath(os.path.abspath(cand)))
            if str(p) not in seen:
                seen.add(str(p))
                homes.append(p)
    if pwd is not None and hasattr(os, "getuid"):
        try:
            pw_dir = pwd.getpwuid(os.getuid()).pw_dir
            if pw_dir:
                p = Path(os.path.normpath(os.path.abspath(pw_dir)))
                if str(p) not in seen:
                    seen.add(str(p))
                    homes.append(p)
        except KeyError:
            pass
    return tuple(homes)


def _rutas_prohibidas_absolutas() -> tuple[Path, ...]:
    esme_data_dir = Path(os.environ.get("ESME_DATA_DIR") or (Path.home() / "esme" / "data" / "mente_v2"))
    candidatas: list[Path] = [
        esme_data_dir,
        Path("/etc"),
        Path("/proc"),
        Path("/sys"),
        Path("/dev"),
        Path("/root"),
        Path("/boot"),
        Path("/sbin"),
        Path("/usr/sbin"),
    ]
    for home in _homes_usuario():
        candidatas.extend([
            home / "esme" / "data" / "mente_v2",
            home / "Daimon" / "data" / "mente_v2",
            home / ".config" / "Esme" / "mente",
            home / "rea",
            home / ".ssh",
            home / ".gnupg",
            home / ".aws",
            home / ".kube",
            home / ".claude",
            home / ".docker",
        ])
    unicas = sorted({os.path.normpath(str(p)) for p in candidatas})
    return tuple(Path(p) for p in unicas)


def _raices_demasiado_amplias() -> tuple[Path, ...]:
    candidatas: list[Path] = [
        Path("/"),
        Path("/home"),
        Path("/tmp"),
        Path("/var"),
        Path("/var/tmp"),
        Path("/usr"),
    ]
    for home in _homes_usuario():
        candidatas.extend([
            home,
            home / "esme",
            home / "esme" / "data",
            home / "Daimon",
            home / "Daimon" / "data",
        ])
    unicas = sorted({os.path.normpath(str(p)) for p in candidatas})
    return tuple(Path(p) for p in unicas)


def _comprobar_politica_ruta(ruta_abs: Path) -> None:
    norm_str = os.path.normpath(str(ruta_abs))
    norm = Path(norm_str)
    for amplia in _raices_demasiado_amplias():
        if norm == amplia:
            raise RutaProhibidaError(f"ruta demasiado amplia prohibida como dirDatos aislado: {norm}")
    for prohibida in _rutas_prohibidas_absolutas():
        p_str = str(prohibida)
        if norm_str == p_str or norm_str.startswith(p_str + os.sep):
            raise RutaProhibidaError(f"acceso bloqueado fail-closed a ruta protegida: {p_str}")
    if re.search(r"/\.config/esme/mente(?:/|$)", norm_str, re.IGNORECASE):
        raise RutaProhibidaError("acceso bloqueado fail-closed a ruta protegida .config/Esme/mente")
    if re.match(r"^/home/[^/]+/(?:rea|\.config/esme/mente)(?:/|$)", norm_str, re.IGNORECASE):
        raise RutaProhibidaError("acceso bloqueado fail-closed a directorio privado ~/rea o .config/Esme/mente")
    for parte in norm.parts:
        if parte.lower() in _SEGMENTOS_PROHIBIDOS:
            raise RutaProhibidaError(f"acceso bloqueado fail-closed por segmento protegido: {parte!r}")


def _verificar_ancestros_sin_symlinks(ruta_abs: Path) -> Path:
    norm = Path(os.path.normpath(str(ruta_abs)))
    ancestros = list(reversed(norm.parents)) + [norm]
    ultimo_existente: Path = Path("/")
    pendientes: list[str] = []
    faltante = False

    for anc in ancestros:
        if str(anc) == "/":
            ultimo_existente = anc
            continue
        if faltante:
            pendientes.append(anc.name)
            continue
        try:
            st = os.lstat(anc)
        except FileNotFoundError:
            faltante = True
            pendientes.append(anc.name)
            continue
        if stat.S_ISLNK(st.st_mode):
            raise RutaProhibidaError(f"enlace simbólico bloqueado fail-closed en ruta: {anc}")
        ultimo_existente = anc

    real_base = Path(os.path.realpath(ultimo_existente))
    return real_base.joinpath(*pendientes) if pendientes else real_base


def validar_ruta_datos_estudio(ruta: str | Path, *, crear_si_no_existe: bool = False) -> Path:
    """Valida fail-closed `--ruta-datos` bloqueando `mente_v2`, `rea`, `.ssh`, `.config/Esme/mente`, traversal y symlinks."""
    cruda = str(ruta or "").strip()
    if not cruda or len(cruda) > 512:
        raise RutaProhibidaError("ruta de datos vacía o demasiado larga")
    if _RE_CONTROL_RUTA.search(cruda) or "\x00" in cruda:
        raise RutaProhibidaError("ruta de datos contiene caracteres de control prohibidos")
    if "\\" in cruda:
        raise RutaProhibidaError("ruta de datos contiene separadores invertidos prohibidos")
    if re.match(r"^~[^/]", cruda):
        raise RutaProhibidaError("expansión de usuario ajeno rechazada")
    for seg in cruda.split("/"):
        if seg == ".." or "%2e%2e" in seg.lower():
            raise RutaProhibidaError("ruta de datos contiene traversal '..' prohibido")

    expandida = os.path.expanduser(cruda)
    abs_p = Path(os.path.abspath(expandida))
    _comprobar_politica_ruta(abs_p)

    real_proyectada = _verificar_ancestros_sin_symlinks(abs_p)
    _comprobar_politica_ruta(real_proyectada)

    try:
        st = os.lstat(abs_p)
    except FileNotFoundError:
        if not crear_si_no_existe:
            raise FileNotFoundError(f"directorio de datos aislado no existe: {abs_p}")
        abs_p.mkdir(parents=True, exist_ok=True, mode=0o700)
        st = os.lstat(abs_p)

    if stat.S_ISLNK(st.st_mode) or not stat.S_ISDIR(st.st_mode):
        raise RutaProhibidaError(f"ruta de datos debe ser un directorio real: {abs_p}")
    if hasattr(os, "getuid") and st.st_uid != os.getuid():
        raise RutaProhibidaError(f"ruta de datos pertenece a otro usuario: {abs_p}")
    if (stat.S_IMODE(st.st_mode) & 0o002) != 0:
        raise RutaProhibidaError(f"ruta de datos tiene permisos inseguros (escritura para otros): {abs_p}")

    real_final = _verificar_ancestros_sin_symlinks(abs_p)
    _comprobar_politica_ruta(real_final)
    return real_final


def _leer_archivo_nofollow(dir_datos: Path, nombre: str) -> str | None:
    if "/" in nombre or "\\" in nombre or ".." in nombre:
        raise RutaProhibidaError(f"nombre de archivo inválido: {nombre!r}")
    _verificar_ancestros_sin_symlinks(dir_datos)
    ruta = dir_datos / nombre
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    fd = -1
    try:
        try:
            fd = os.open(ruta, flags)
        except FileNotFoundError:
            return None
        except OSError as exc:
            if exc.errno == 40:  # ELOOP
                raise RutaProhibidaError(f"enlace simbólico bloqueado al leer {nombre}") from exc
            raise
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise RutaProhibidaError(f"{nombre} no es un archivo regular")
        if st.st_size > MAX_BYTES_ARCHIVO:
            raise ValueError(f"{nombre} excede el límite seguro ({MAX_BYTES_ARCHIVO} bytes)")
        if hasattr(os, "getuid") and st.st_uid != os.getuid():
            raise RutaProhibidaError(f"{nombre} pertenece a otro usuario")
        if (stat.S_IMODE(st.st_mode) & 0o022) != 0:
            raise RutaProhibidaError(f"{nombre} tiene permisos inseguros (escritura grupo/otros)")
        with os.fdopen(fd, "rb") as fh:
            fd = -1
            bruto = fh.read(MAX_BYTES_ARCHIVO + 1)
    finally:
        if fd >= 0:
            os.close(fd)
    if len(bruto) > MAX_BYTES_ARCHIVO:
        raise ValueError(f"{nombre} excede el límite seguro ({MAX_BYTES_ARCHIVO} bytes)")
    return bruto.decode("utf-8")


def _escribir_atomico_0600(dir_datos: Path, nombre: str, texto: str) -> None:
    if "/" in nombre or "\\" in nombre or ".." in nombre:
        raise RutaProhibidaError(f"nombre de archivo inválido: {nombre!r}")
    _verificar_ancestros_sin_symlinks(dir_datos)
    ruta = dir_datos / nombre
    try:
        st_dest = os.lstat(ruta)
        if stat.S_ISLNK(st_dest.st_mode) or not stat.S_ISREG(st_dest.st_mode):
            raise RutaProhibidaError(f"destino inseguro (symlink o no-archivo): {nombre}")
    except FileNotFoundError:
        pass

    buf = texto.encode("utf-8")
    if len(buf) > MAX_BYTES_ARCHIVO:
        raise ValueError(f"{nombre} excede límite seguro ({MAX_BYTES_ARCHIVO} bytes)")
    tmp = dir_datos / f".{nombre}.{os.getpid()}.{os.urandom(6).hex()}.tmp"
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(tmp, flags, 0o600)
    try:
        mv = memoryview(buf)
        escrito = 0
        while escrito < len(buf):
            escrito += os.write(fd, mv[escrito:])
        os.fchmod(fd, 0o600)
        os.fsync(fd)
    except Exception:
        os.close(fd)
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
    else:
        os.close(fd)
    os.replace(tmp, ruta)


def _sellar_nodo_jsonl(nodo: dict[str, Any]) -> dict[str, Any]:
    sin_sha = {k: v for k, v in nodo.items() if k != "sha256" and v is not None}
    sha = _sha256_hex(f"esme-nodo-mente-v1\n{_json_canonico(sin_sha)}")
    return {**sin_sha, "sha256": sha}


def _validar_nodo_jsonl(reg: Any, origen_ctx: str) -> dict[str, Any]:
    if not isinstance(reg, dict):
        raise ValueError(f"nodo malformado en {origen_ctx}")
    _verificar_sin_claves_prototipo(reg)
    extras = set(reg.keys()) - _CLAVES_NODO_PERMITIDAS
    if extras:
        raise ValueError(f"campos no permitidos {sorted(extras)} en {origen_ctx}")
    nid = reg.get("id")
    texto = reg.get("texto")
    nivel = reg.get("nivel")
    dominio = reg.get("dominio")
    valido_desde = reg.get("validoDesde")
    confianza = reg.get("confianza")
    origen = reg.get("origen")
    sha = reg.get("sha256")

    if not isinstance(nid, str) or len(nid) < 3 or len(nid) > 96:
        raise ValueError(f"id de nodo inválido en {origen_ctx}")
    if not isinstance(texto, str) or not texto or len(texto) > MAX_CHARS_TEXTO_NODO:
        raise ValueError(f"texto de nodo inválido en {origen_ctx}")
    if not isinstance(nivel, str) or nivel not in NIVELES_VALIDOS:
        raise ValueError(f"nivel de nodo inválido ({nivel!r}) en {origen_ctx}")
    if not isinstance(dominio, str) or not _RE_DOMINIO_LIMPIO.match(dominio):
        raise ValueError(f"dominio de nodo inválido en {origen_ctx}")
    _validar_iso_utc(valido_desde, f"validoDesde ({origen_ctx})")
    if isinstance(confianza, bool) or not isinstance(confianza, (int, float)) or not math.isfinite(float(confianza)):
        raise ValueError(f"confianza inválida en {origen_ctx}")
    if float(confianza) < 0.0 or float(confianza) > 1.0:
        raise ValueError(f"confianza fuera de rango [0,1] en {origen_ctx}: {confianza!r}")
    if not isinstance(origen, str) or not origen or len(origen) > 96:
        raise ValueError(f"origen inválido en {origen_ctx}")
    if not isinstance(sha, str) or not _RE_SHA256.match(sha):
        raise ValueError(f"sha256 inválido en {origen_ctx}")

    if "claveSemantica" in reg and not isinstance(reg["claveSemantica"], str):
        raise ValueError(f"claveSemantica inválida en {origen_ctx}")
    if "reemplazadoEn" in reg:
        _validar_iso_utc(reg["reemplazadoEn"], f"reemplazadoEn ({origen_ctx})")
    if "reemplazadoPor" in reg and not isinstance(reg["reemplazadoPor"], str):
        raise ValueError(f"reemplazadoPor inválido en {origen_ctx}")
    if "bajaFrecuenciaCritica" in reg and not isinstance(reg["bajaFrecuenciaCritica"], bool):
        raise ValueError(f"bajaFrecuenciaCritica inválida en {origen_ctx}")
    if "archivado" in reg:
        if not isinstance(reg["archivado"], bool):
            raise ValueError(f"archivado inválido en {origen_ctx}")
        if reg["archivado"] is True and nivel in ("hold", "constraint"):
            raise ValueError(f"invariante violado en {origen_ctx}: nivel {nivel!r} jamás puede marcarse archivado")

    sin_sha = {k: v for k, v in reg.items() if k != "sha256"}
    esperado = _sha256_hex(f"esme-nodo-mente-v1\n{_json_canonico(sin_sha)}")
    if not hmac.compare_digest(esperado, sha):
        raise ValueError(f"integridad SHA-256 inválida en {origen_ctx}")
    return reg


def _validar_arista_jsonl(ar: Any, origen_ctx: str) -> dict[str, Any]:
    if not isinstance(ar, dict):
        raise ValueError(f"arista malformada en {origen_ctx}")
    _verificar_sin_claves_prototipo(ar)
    extras = set(ar.keys()) - _CLAVES_ARISTA_PERMITIDAS
    if extras:
        raise ValueError(f"campos no permitidos {sorted(extras)} en {origen_ctx}")
    aid = ar.get("id")
    origen = ar.get("origen")
    destino = ar.get("destino")
    tipo = ar.get("tipo")
    creada_en = ar.get("creadaEn")
    sha = ar.get("sha256")

    if not isinstance(aid, str) or not aid or not isinstance(origen, str) or not origen or not isinstance(destino, str) or not destino:
        raise ValueError(f"ids de arista inválidos en {origen_ctx}")
    if tipo not in ("reemplaza", "relaciona"):
        raise ValueError(f"tipo de arista inválido ({tipo!r}) en {origen_ctx}")
    if "motivo" in ar and not isinstance(ar["motivo"], str):
        raise ValueError(f"motivo de arista inválido en {origen_ctx}")
    _validar_iso_utc(creada_en, f"creadaEn ({origen_ctx})")
    if not isinstance(sha, str) or not _RE_SHA256.match(sha):
        raise ValueError(f"sha256 inválido en {origen_ctx}")

    sin_sha = {k: v for k, v in ar.items() if k != "sha256"}
    esperado = _sha256_hex(f"esme-arista-mente-v1\n{_json_canonico(sin_sha)}")
    if not hmac.compare_digest(esperado, sha):
        raise ValueError(f"integridad SHA-256 inválida en {origen_ctx}")
    return ar


def _validar_informe_suenio(inf: Any) -> dict[str, Any]:
    if not isinstance(inf, dict):
        raise ValueError("ultimoSuenio inválido: debe ser diccionario o null")
    _verificar_sin_claves_prototipo(inf)
    extras = set(inf.keys()) - _CLAVES_INFORME_PERMITIDAS
    if extras:
        raise ValueError(f"campos no permitidos en ultimoSuenio: {sorted(extras)}")
    if isinstance(inf.get("ciclo"), bool) or not isinstance(inf.get("ciclo"), int) or inf["ciclo"] < 1:
        raise ValueError("ciclo inválido en ultimoSuenio")
    _validar_iso_utc(inf.get("ejecutadoEn"), "ultimoSuenio.ejecutadoEn")
    recibo = inf.get("reciboSha256")
    if not isinstance(recibo, str) or not _RE_SHA256.match(recibo):
        raise ValueError("reciboSha256 inválido en ultimoSuenio")
    sin_recibo = {k: v for k, v in inf.items() if k != "reciboSha256"}
    esp_ts = _sha256_hex(f"esme-autodream-recibo-v1\n{_json_canonico(sin_recibo)}")
    esp_py = _sha256_hex(f"esme-puente-estudio-suenio-v1\n{_json_canonico(sin_recibo)}")
    if not (hmac.compare_digest(esp_ts, recibo) or hmac.compare_digest(esp_py, recibo)):
        raise ValueError("reciboSha256 de ultimoSuenio no coincide")
    return inf


def _detectar_ciclo_reemplaza(aristas: list[dict[str, Any]]) -> bool:
    ady: dict[str, list[str]] = {}
    for a in aristas:
        if a.get("tipo") != "reemplaza":
            continue
        u = str(a["origen"])
        v = str(a["destino"])
        if u == v:
            return True
        ady.setdefault(u, []).append(v)

    estado: dict[str, int] = {}  # 1=visitando, 2=hecho

    def dfs(u: str) -> bool:
        estado[u] = 1
        for v in ady.get(u, ()):
            e = estado.get(v, 0)
            if e == 1:
                return True
            if e == 0 and dfs(v):
                return True
        estado[u] = 2
        return False

    for nodo in list(ady.keys()):
        if estado.get(nodo, 0) == 0 and dfs(nodo):
            return True
    return False


def _parsear_gobernanza_en_memoria(raw: str) -> list[dict[str, Any]]:
    datos = json.loads(raw)
    _verificar_sin_claves_prototipo(datos)
    if not isinstance(datos, dict) or datos.get("version") != VERSION_GOBERNANZA or not isinstance(datos.get("reglas"), list):
        raise ValueError(f"formato de {GOBERNANZA_ARCHIVO} inválido")
    huella = datos.get("huella")
    if not isinstance(huella, dict) or huella.get("algoritmo") != "sha256" or not isinstance(huella.get("valor"), str):
        raise ValueError(f"falta huella SHA-256 en {GOBERNANZA_ARCHIVO}")
    sin_huella = {k: v for k, v in datos.items() if k != "huella"}
    esperada = _sha256_hex(_json_canonico_py_nativo(sin_huella))
    if not hmac.compare_digest(esperada, huella["valor"]):
        raise ValueError(f"huella SHA-256 inválida en {GOBERNANZA_ARCHIVO}")
    gob = GobernanzaRutas(reglas=datos["reglas"])
    return gob.listar()


def _parsear_suenio_v2_en_memoria(raw: str) -> dict[str, Any]:
    datos = json.loads(raw)
    _verificar_sin_claves_prototipo(datos)
    if not isinstance(datos, dict) or datos.get("version") != VERSION_SUENIO_V2:
        raise ValueError(f"versión de {ARCHIVO_ESTADO_SUENIO_V2} incompatible")
    huella = datos.get("huella")
    if not isinstance(huella, dict) or huella.get("algoritmo") != "sha256" or not isinstance(huella.get("valor"), str):
        raise ValueError(f"falta huella SHA-256 en {ARCHIVO_ESTADO_SUENIO_V2}")
    sin_huella = {k: v for k, v in datos.items() if k != "huella"}
    esperada = _sha256_hex(_json_canonico_py_nativo(sin_huella))
    if not hmac.compare_digest(esperada, huella["valor"]):
        raise ValueError(f"huella SHA-256 inválida en {ARCHIVO_ESTADO_SUENIO_V2}")
    return sin_huella


def _cargar_datos_estudio(
    dir_datos: Path,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]] | None, list[dict[str, Any]], dict[str, Any] | None]:
    nodos: list[dict[str, Any]] = []
    nodos_jsonl: list[dict[str, Any]] | None = None
    aristas: list[dict[str, Any]] = []
    ultimo_suenio: dict[str, Any] | None = None
    ids_nodos_vistos: set[str] = set()
    ids_aristas_vistos: set[str] = set()

    # 1. Nodos JSONL escritos por `puente-mente-viva.ts` (lectura única sin TOCTOU + esquema cerrado + SHA-256)
    raw_nodos = _leer_archivo_nofollow(dir_datos, ARCHIVO_NODOS_JSONL)
    if raw_nodos is not None:
        nodos_jsonl = []
        for idx, linea in enumerate(raw_nodos.splitlines(), start=1):
            s = linea.strip()
            if not s:
                continue
            reg = _validar_nodo_jsonl(json.loads(s), f"{ARCHIVO_NODOS_JSONL}:{idx}")
            nid = str(reg["id"])
            if nid in ids_nodos_vistos:
                raise ValueError(f"ID de nodo duplicado {nid!r} en {ARCHIVO_NODOS_JSONL}:{idx}")
            ids_nodos_vistos.add(nid)
            nodos_jsonl.append(reg)
            nodos.append(reg)

    # 2. Aristas JSONL (esquema cerrado + sin duplicados + SHA-256 + detección real de ciclos `reemplaza`)
    raw_aristas = _leer_archivo_nofollow(dir_datos, ARCHIVO_ARISTAS_JSONL)
    if raw_aristas is not None:
        for idx, linea in enumerate(raw_aristas.splitlines(), start=1):
            s = linea.strip()
            if not s:
                continue
            ar = _validar_arista_jsonl(json.loads(s), f"{ARCHIVO_ARISTAS_JSONL}:{idx}")
            aid = str(ar["id"])
            if aid in ids_aristas_vistos:
                raise ValueError(f"ID de arista duplicado {aid!r} en {ARCHIVO_ARISTAS_JSONL}:{idx}")
            ids_aristas_vistos.add(aid)
            aristas.append(ar)

    if _detectar_ciclo_reemplaza(aristas):
        raise ValueError("grafo bi-temporal corrupto: ciclo detectado en aristas 'reemplaza'")

    # 3. Estado sueño estudio (esquema cerrado + SHA-256 + verificación de ultimoSuenio)
    raw_suenio = _leer_archivo_nofollow(dir_datos, ARCHIVO_SUENIO_JSON)
    if raw_suenio is not None:
        est = json.loads(raw_suenio)
        _verificar_sin_claves_prototipo(est)
        if not isinstance(est, dict):
            raise ValueError(f"formato inválido en {ARCHIVO_SUENIO_JSON}")
        extras = set(est.keys()) - _CLAVES_SUENIO_ESTADO_PERMITIDAS
        if extras:
            raise ValueError(f"campos no permitidos {sorted(extras)} en {ARCHIVO_SUENIO_JSON}")
        sha = str(est.get("sha256") or "")
        sin_sha = {k: v for k, v in est.items() if k != "sha256"}
        esperado = _sha256_hex(f"esme-suenio-estado-v1\n{_json_canonico(sin_sha)}")
        if not _RE_SHA256.match(sha) or not hmac.compare_digest(esperado, sha):
            raise ValueError(f"integridad SHA-256 inválida en {ARCHIVO_SUENIO_JSON}")
        if est.get("version") != VERSION_PUENTE_ESTUDIO or isinstance(est.get("ciclos"), bool) or not isinstance(est.get("ciclos"), int) or est["ciclos"] < 0:
            raise ValueError(f"metadatos inválidos en {ARCHIVO_SUENIO_JSON}")
        us = est.get("ultimoSuenio")
        ultimo_suenio = None if us is None else _validar_informe_suenio(us)

    # 4. Integrar reglas de `gobernanza_rutas.json` (lectura ÚNICA `O_NOFOLLOW`, 0 TOCTOU)
    raw_gob = _leer_archivo_nofollow(dir_datos, GOBERNANZA_ARCHIVO)
    if raw_gob is not None:
        for reg in _parsear_gobernanza_en_memoria(raw_gob):
            rid = f"gob-{reg['id']}"
            if rid in ids_nodos_vistos:
                continue
            nivel = str(reg.get("nivel") or "constraint")
            if nivel not in NIVELES_VALIDOS:
                nivel = "constraint"
            conf = 1.0 if nivel == "hold" else 0.9 if nivel == "constraint" else 0.75
            fecha_raw = str(reg.get("fecha") or "")
            valido_iso = (
                f"{fecha_raw}T00:00:00Z"
                if re.match(r"^\d{4}-\d{2}-\d{2}$", fecha_raw)
                else datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
            )
            nodo_gob = _sellar_nodo_jsonl({
                "id": rid,
                "texto": _redactar_total(str(reg.get("texto") or "")),
                "nivel": nivel,
                "dominio": "gobernanza",
                "validoDesde": valido_iso,
                "confianza": conf,
                "origen": str(reg.get("fuente") or "gobernanza_rutas"),
                **({"reemplazadoPor": f"gob-{reg['superseded_by']}"} if reg.get("superseded_by") else {}),
            })
            ids_nodos_vistos.add(rid)
            nodos.append(nodo_gob)

    # 5. Integrar hechos bi-temporales de `suenio_v2.json` (lectura ÚNICA `O_NOFOLLOW`, 0 TOCTOU)
    raw_sv2 = _leer_archivo_nofollow(dir_datos, ARCHIVO_ESTADO_SUENIO_V2)
    if raw_sv2 is not None:
        est_v2 = _parsear_suenio_v2_en_memoria(raw_sv2)
        for hid, h in sorted((est_v2.get("hechos_bitemporales") or {}).items()):
            nid = f"sv2-{hid}"
            if nid in ids_nodos_vistos:
                continue
            trust_raw = float(h.get("trust", 0.8))
            trust = max(0.0, min(1.0, trust_raw)) if math.isfinite(trust_raw) else 0.8
            nodo_h = _sellar_nodo_jsonl({
                "id": nid,
                "texto": _redactar_total(str(h.get("texto") or "")),
                "nivel": "context",
                "dominio": str(h.get("ambito") or "general"),
                "validoDesde": str(h.get("valid_from") or datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")),
                "confianza": trust,
                "origen": str(h.get("fuente") or "suenio_v2"),
                **({"reemplazadoEn": str(h["valid_until"])} if h.get("valid_until") else {}),
                **({"reemplazadoPor": f"sv2-{h['superseded_by']}"} if h.get("superseded_by") else {}),
            })
            ids_nodos_vistos.add(nid)
            nodos.append(nodo_h)

    return nodos, nodos_jsonl, aristas, ultimo_suenio


def _calcular_estadisticas(nodos: list[dict[str, Any]], aristas: list[dict[str, Any]]) -> dict[str, Any]:
    activos = 0
    reemplazados = 0
    archivados = 0
    por_nivel = {"hold": 0, "constraint": 0, "context": 0}
    carga_activa = 0.0
    for n in nodos:
        niv = str(n.get("nivel") or "context")
        if niv in por_nivel:
            por_nivel[niv] += 1
        if n.get("reemplazadoEn") or n.get("reemplazadoPor"):
            reemplazados += 1
        elif n.get("archivado") is True:
            archivados += 1
        else:
            activos += 1
            carga_activa += float(n.get("confianza", 0.75))
    return {
        "totalNodos": len(nodos),
        "activos": activos,
        "reemplazados": reemplazados,
        "archivados": archivados,
        "porNivel": por_nivel,
        "totalAristas": len(aristas),
        "cargaSinapticaActiva": round(carga_activa, 6),
    }


def ejecutar_grafo(ruta_datos: str | Path) -> dict[str, Any]:
    dir_seguro = validar_ruta_datos_estudio(ruta_datos)
    nodos, _, aristas, ultimo_suenio = _cargar_datos_estudio(dir_seguro)
    return {
        "ok": True,
        "accion": "grafo",
        "version": VERSION_PUENTE_ESTUDIO,
        "nodos": nodos,
        "aristas": aristas,
        "estadisticas": _calcular_estadisticas(nodos, aristas),
        "ultimoSuenio": ultimo_suenio,
    }


def ejecutar_buscar(ruta_datos: str | Path, consulta: str, *, limite: int = 12) -> dict[str, Any]:
    dir_seguro = validar_ruta_datos_estudio(ruta_datos)
    nodos, _, _, _ = _cargar_datos_estudio(dir_seguro)
    tope = max(1, min(100, int(limite)))
    activos = [
        n for n in nodos
        if not n.get("reemplazadoEn") and not n.get("reemplazadoPor") and n.get("archivado") is not True
    ]
    if not activos:
        return {"ok": True, "accion": "buscar", "consulta": consulta, "resultados": []}

    q_toks = _tokenizar(consulta)
    docs = [_tokenizar(f"{n.get('texto', '')} {n.get('dominio', '')} {n.get('claveSemantica', '')}") for n in activos]
    n_docs = len(activos)
    avg_dl = max(1.0, sum(len(d) for d in docs) / n_docs)
    df: dict[str, int] = {}
    for d in docs:
        for t in set(d):
            df[t] = df.get(t, 0) + 1

    resultados: list[dict[str, Any]] = []
    for nodo, doc in zip(activos, docs):
        bm25 = 0.0
        if q_toks:
            tf: dict[str, int] = {}
            for t in doc:
                tf[t] = tf.get(t, 0) + 1
            dl = max(1, len(doc))
            for qt in set(q_toks):
                f = tf.get(qt, 0)
                if f == 0:
                    continue
                nq = df.get(qt, 0)
                idf = math.log(1.0 + (n_docs - nq + 0.5) / (nq + 0.5))
                bm25 += idf * ((f * 2.5) / (f + 1.5 * (0.25 + 0.75 * dl / avg_dl)))
            if bm25 <= 0.0:
                plano = _quitar_tildes(f"{nodo.get('texto', '')} {nodo.get('dominio', '')}").lower()
                if not any(len(qt) >= 3 and qt in plano for qt in q_toks):
                    continue
                bm25 = 0.25

        nivel = str(nodo.get("nivel") or "context")
        prioridad = PRIORIDAD_NIVEL.get(nivel, 1)
        factor_nivel = 3.0 if nivel == "hold" else 1.5 if nivel == "constraint" else 0.0
        confianza = float(nodo.get("confianza", 0.75))
        bm25_norm = bm25 / (bm25 + 1.5)
        puntuacion = round(factor_nivel + bm25_norm * 2.0 + confianza * 0.6, 6)
        resultados.append({
            "nodo": nodo,
            "puntuacion": puntuacion,
            "bm25": round(bm25, 6),
            "prioridadNivel": prioridad,
        })

    resultados.sort(
        key=lambda r: (
            -r["puntuacion"],
            -r["prioridadNivel"],
            str(r["nodo"].get("id", "")),
        )
    )
    return {
        "ok": True,
        "accion": "buscar",
        "consulta": consulta,
        "resultados": resultados[:tope],
    }


def ejecutar_suenio(
    ruta_datos: str | Path,
    *,
    presupuesto_objetivo: float = 6.0,
    peso_minimo: float = PESO_MINIMO_SHY_DEFECTO,
    recibos_utiles: list[Any] | set[str] | None = None,
    ahora: str | None = None,
) -> dict[str, Any]:
    """Ejecuta consolidación SHY v3 (`daimon.suenio.reescalar_homeostatico_shy`) sobre `ruta_datos`."""
    dir_seguro = validar_ruta_datos_estudio(ruta_datos)
    ahora_iso = (
        _validar_iso_utc(ahora, "ahora")
        if ahora is not None
        else datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    )
    nodos, nodos_jsonl, aristas, ultimo_previo = _cargar_datos_estudio(dir_seguro)
    if _detectar_ciclo_reemplaza(aristas):
        raise ValueError("Auto-Dream abortado: ciclo detectado en aristas 'reemplaza'")

    activos = [
        n for n in nodos
        if not n.get("reemplazadoEn") and not n.get("reemplazadoPor") and n.get("archivado") is not True
    ]
    entrada_shy = [
        {
            "id": str(n["id"]),
            "nivel": str(n.get("nivel") or "context"),
            "peso": float(n.get("confianza", 0.75)),
            "baja_frecuencia_critica": n.get("bajaFrecuenciaCritica") is True,
            "texto": str(n.get("texto") or ""),
        }
        for n in activos
    ]
    res_shy = reescalar_homeostatico_shy(
        entrada_shy,
        presupuesto_objetivo=presupuesto_objetivo,
        recibos_utiles=recibos_utiles,
        peso_minimo=peso_minimo,
    )

    pesos_nuevos = {r["id"]: float(r["peso"]) for r in res_shy["recuerdos"]}

    # Actualizar confianzas sobre la instantánea JSONL ya verificada (0 re-lectura sin verificar)
    if nodos_jsonl is not None:
        actualizados_jsonl: list[dict[str, Any]] = []
        for reg in nodos_jsonl:
            copia = dict(reg)
            nid = str(copia["id"])
            if (
                nid in pesos_nuevos
                and copia.get("nivel") == "context"
                and copia.get("bajaFrecuenciaCritica") is not True
                and not copia.get("reemplazadoEn")
                and copia.get("archivado") is not True
            ):
                copia["confianza"] = round(pesos_nuevos[nid], 6)
                copia = _sellar_nodo_jsonl(copia)
            actualizados_jsonl.append(copia)
        contenido_jsonl = "\n".join(_json_canonico(n) for n in actualizados_jsonl) + ("\n" if actualizados_jsonl else "")
        _escribir_atomico_0600(dir_seguro, ARCHIVO_NODOS_JSONL, contenido_jsonl)

    ciclo_nuevo = int((ultimo_previo or {}).get("ciclo", 0)) + 1
    holds_intactos = sum(1 for n in activos if n.get("nivel") == "hold")
    constraints_intactos = sum(1 for n in activos if n.get("nivel") == "constraint")
    checkpoint_sha256 = _sha256_hex(
        "esme-autodream-ckpt-v1\n"
        + _json_canonico({
            "nodos": sorted(str(n.get("sha256", "")) for n in nodos),
            "aristas": sorted(str(a.get("sha256", "")) for a in aristas),
        })
    )
    shy_resumen = {
        "presupuestoObjetivo": res_shy["presupuesto_objetivo"],
        "cargaAntes": res_shy["carga_antes"],
        "cargaDespues": res_shy["carga_despues"],
        "factorEscala": res_shy["factor_escala"],
        "presupuestoCumplido": res_shy["presupuesto_cumplido"],
        "inmunesPreservados": res_shy["inmunes_preservados"],
        "utilesPreservados": res_shy["utiles_preservados"],
        "reescalados": res_shy["reescalados"],
    }
    cuerpo = {
        "version": VERSION_SUENIO_V3,
        "ciclo": ciclo_nuevo,
        "ejecutadoEn": ahora_iso,
        "checkpointSha256": checkpoint_sha256,
        "fases": {
            "orientar": {
                "totalNodos": len(nodos),
                "activosAntes": len(activos),
                "cicloAciclicoVerificado": True,
            },
            "recolectar": {
                "duplicadosDetectados": 0,
                "candidatosContexto": sum(1 for n in activos if n.get("nivel") == "context"),
                "protegidosInmunes": len(res_shy["inmunes_preservados"]),
            },
            "consolidar": {
                "duplicadosConsolidados": 0,
                "shy": shy_resumen,
            },
            "podar": {
                "archivados": [],
                "holdsIntactos": holds_intactos,
                "constraintsIntactos": constraints_intactos,
            },
        },
        "shy": shy_resumen,
        "nodosConsolidados": 0,
        "nodosPodados": 0,
        "holdsIntactos": holds_intactos,
        "totalAristas": len(aristas),
    }
    recibo_sha256 = _sha256_hex(f"esme-puente-estudio-suenio-v1\n{_json_canonico(cuerpo)}")
    informe = {**cuerpo, "reciboSha256": recibo_sha256}

    estado_sin_sha = {
        "version": VERSION_PUENTE_ESTUDIO,
        "ciclos": ciclo_nuevo,
        "ultimoSuenio": informe,
    }
    estado_sellado = {
        **estado_sin_sha,
        "sha256": _sha256_hex(f"esme-suenio-estado-v1\n{_json_canonico(estado_sin_sha)}"),
    }
    _escribir_atomico_0600(
        dir_seguro,
        ARCHIVO_SUENIO_JSON,
        json.dumps(_normalizar_para_json_js(estado_sellado), ensure_ascii=False, indent=2, allow_nan=False) + "\n",
    )

    return {
        "ok": True,
        "accion": "suenio",
        "informe": informe,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python3 -m daimon.puente_estudio",
        description="Puente JSON seguro de Mente Viva bi-temporal + SHY v3 para Esme Estudio v3.",
    )
    parser.add_argument("--ruta-datos", required=True, help="Directorio aislado de memoria del estudio (jamás mente_v2)")
    parser.add_argument("--accion", required=True, choices=["grafo", "suenio", "buscar"], help="Operación a ejecutar")
    parser.add_argument("--consulta", default="", help="Texto de búsqueda para --accion buscar")
    parser.add_argument("--limite", type=int, default=12, help="Límite de resultados para --accion buscar")
    parser.add_argument("--presupuesto", type=float, default=6.0, help="Presupuesto sináptico SHY para --accion suenio")
    parser.add_argument("--ahora", default=None, help="Marca temporal ISO UTC opcional (pruebas deterministas)")

    args = parser.parse_args(argv)
    try:
        if args.accion == "grafo":
            res = ejecutar_grafo(args.ruta_datos)
        elif args.accion == "suenio":
            res = ejecutar_suenio(args.ruta_datos, presupuesto_objetivo=args.presupuesto, ahora=args.ahora)
        else:
            res = ejecutar_buscar(args.ruta_datos, args.consulta, limite=args.limite)
        sys.stdout.write(json.dumps(res, ensure_ascii=False, allow_nan=False) + "\n")
        return 0
    except RutaProhibidaError as exc:
        sys.stdout.write(
            json.dumps(
                {"ok": False, "codigo": "ruta-prohibida", "error": _redactar_total(str(exc))},
                ensure_ascii=False,
                allow_nan=False,
            )
            + "\n"
        )
        return 2
    except Exception as exc:
        sys.stdout.write(
            json.dumps(
                {"ok": False, "codigo": "error", "error": _redactar_total(str(exc))},
                ensure_ascii=False,
                allow_nan=False,
            )
            + "\n"
        )
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
