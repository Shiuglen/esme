"""Sistema inmune: redacta secretos y excluye lo que nunca debe entrar en la mente."""
from __future__ import annotations

import os
import re
import unicodedata
from pathlib import Path

REDACTED = "[SECRET_REDACTED]"

# Confianza por procedencia: lo que dice el usuario pesa más que lo leído en la web.
TRUST = {"user": 1.0, "file": 0.8, "ai_verified": 0.6, "ai": 0.4, "web": 0.2}

_SECRETS = [
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?-----END [A-Z ]*PRIVATE KEY-----", re.S),
    re.compile(r"\b[a-z][a-z0-9+.\-]*://[^\s:/@]+:[^\s@]+@"),          # cadenas de conexión con usuario:clave@
    re.compile(r"\bAIza[0-9A-Za-z_\-]{20,}"),
    re.compile(r"\bxox[abposr]-[0-9A-Za-z\-]{10,}"),
    re.compile(r"sk-ant-[A-Za-z0-9_\-]{8,}"),
    re.compile(r"\bsk-[A-Za-z0-9_\-]{20,}"),
    re.compile(r"\b(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}"),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"\bBearer\s+[A-Za-z0-9._\-]{20,}"),
    re.compile(r"\beyJ[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+"),
]
_ASSIGN = re.compile(
    r"""(?i)\b((?:[a-z0-9]+_)*)(password|passwd|contraseña|contrasena|clave|token|secret|api[_-]?key)(["']?\s*[:=]\s*["']?)([^\s"',}]+)""")
_PROSE = re.compile(r"(?i)\b(la contraseña|la clave|el password|my password|the password)\s+(es|is)\s+(\S+)")

_EXCLUDE_CACHE_KEY: tuple[str, str, tuple[int, int] | None] | None = None
_EXCLUDE_CACHE_RE: re.Pattern[str] | None = None


def _norm(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text)
    return "".join(c for c in nfkd if not unicodedata.combining(c)).lower()


def _strip_accents(text: str) -> str:
    nfkd = unicodedata.normalize("NFKD", text)
    return "".join(c for c in nfkd if not unicodedata.combining(c))


def _exclude_file() -> Path | None:
    """Ruta del fichero de exclusiones del usuario (~/.config/esme/exclude.txt o ESME_EXCLUDE_FILE)."""
    raw = os.environ.get("ESME_EXCLUDE_FILE")
    if raw is not None:
        return Path(raw).expanduser() if raw.strip() else None
    base = Path(os.environ.get("XDG_CONFIG_HOME") or (Path.home() / ".config")).expanduser()
    return base / "esme" / "exclude.txt"


def _parse_patterns(raw: str) -> list[str]:
    out: list[str] = []
    for line in raw.splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        out.append(_strip_accents(s))
    return out


def _compile_excludes(patterns: list[str]) -> re.Pattern[str] | None:
    parts: list[str] = []
    for pat in patterns:
        wrapped = f"(?:{pat})"
        try:
            re.compile(wrapped, re.IGNORECASE)
            parts.append(wrapped)
        except re.error:
            parts.append(re.escape(pat))
    return re.compile("|".join(parts), re.IGNORECASE) if parts else None


def _get_exclude_re() -> re.Pattern[str] | None:
    """Compila (con caché invalidada por entorno/mtime) los patrones de exclusión configurados.

    Se buscan sobre texto normalizado (minúsculas, sin acentos). Fuentes opcionales (se combinan):
      - Variable de entorno `ESME_EXCLUDE_PATTERNS` (un patrón regex por línea, o separados por `|`).
      - Fichero `~/.config/esme/exclude.txt` (o `$XDG_CONFIG_HOME/esme/exclude.txt`, o `ESME_EXCLUDE_FILE`).
    """
    global _EXCLUDE_CACHE_KEY, _EXCLUDE_CACHE_RE
    env_raw = os.environ.get("ESME_EXCLUDE_PATTERNS", "")
    path = _exclude_file()
    stat_sig: tuple[int, int] | None = None
    if path is not None:
        try:
            st = path.stat()
            if path.is_file():
                stat_sig = (st.st_mtime_ns, st.st_size)
        except OSError:
            stat_sig = None

    key = (env_raw, str(path) if path is not None else "", stat_sig)
    if key == _EXCLUDE_CACHE_KEY:
        return _EXCLUDE_CACHE_RE

    patterns = _parse_patterns(env_raw)
    if path is not None and stat_sig is not None:
        try:
            patterns.extend(_parse_patterns(path.read_text(encoding="utf-8")))
        except OSError:
            pass

    compiled = _compile_excludes(patterns)
    _EXCLUDE_CACHE_KEY = key
    _EXCLUDE_CACHE_RE = compiled
    return compiled


def is_excluded(text: str) -> bool:
    pat = _get_exclude_re()
    return bool(pat.search(_norm(text))) if pat is not None else False


def redact(text: str) -> str:
    for pat in _SECRETS:
        text = pat.sub(REDACTED, text)
    text = _ASSIGN.sub(lambda m: m.group(1) + m.group(2) + m.group(3) + REDACTED, text)
    return _PROSE.sub(lambda m: f"{m.group(1)} {m.group(2)} {REDACTED}", text)


def clean(text: str) -> str | None:
    """None si el fragmento está excluido; si no, el texto con los secretos redactados."""
    return None if is_excluded(text) else redact(text)
