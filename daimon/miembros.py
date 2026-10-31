"""El equipo de una mente compartida: quién entra, con qué papel, y cómo se le quita la llave.

Una mente de equipo (la que vive en un servidor, no en el PC de nadie) la usan varias personas.
Cada una entra con su propio token, nunca con el del dueño:

- **Invitar** crea un código de un solo uso que caduca (72 h por defecto). El código lleva la
  dirección del equipo, así que quien lo pega no tiene que saber nada más.
- **Darse de alta** canjea el código por un token personal. El token se enseña UNA vez; aquí sólo
  se guarda su huella (sha256), como el código: quien lea este fichero no puede entrar con él.
- **Revocar** quita la llave a una persona sin tocar la de nadie más.

Papeles: `colaborador` lee y escribe en la mente de equipo y deja encargos; `lector` sólo lee.
El dueño es quien arrancó el servidor (su token es el del arranque) y es el único que invita.

Como el resto de la mente: un fichero local (`miembros.json`, junto a la memoria), sin servidor
de cuentas aparte.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from pathlib import Path

PAPELES = ("colaborador", "lector")
HORAS_INVITACION = 72
PREFIJO = "ESMEQ-"
MAX_NOMBRE = 80
_FICHERO = "miembros.json"


class ErrEquipo(Exception):
    """Cada fallo dice por qué, con palabras para quien lo lee."""


def _ruta(home) -> Path:
    return Path(getattr(home, "path", home)) / _FICHERO


def _huella(secreto: str) -> str:
    return hashlib.sha256(secreto.encode()).hexdigest()


def _leer(home) -> dict:
    p = _ruta(home)
    if not p.exists():
        return {"miembros": [], "invitaciones": []}
    return json.loads(p.read_text(encoding="utf-8"))


def _guardar(home, datos: dict) -> None:
    p = _ruta(home)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(datos, ensure_ascii=False, indent=1), encoding="utf-8")
    os.chmod(tmp, 0o600)      # lleva huellas de llaves: sólo para el dueño del proceso
    tmp.replace(p)


def _nombre(texto) -> str:
    nombre = " ".join(str(texto or "").split())[:MAX_NOMBRE]
    if not nombre:
        raise ErrEquipo("Falta el nombre de la persona.")
    return nombre


def invitar(home, para: str, url: str, papel: str = "colaborador", horas: float = HORAS_INVITACION,
            ahora: float | None = None) -> dict:
    """Crea una invitación de un solo uso y devuelve el código (sólo esta vez) y cuándo caduca."""
    if papel not in PAPELES:
        raise ErrEquipo(f"El papel «{papel}» no existe: usa {' o '.join(PAPELES)}.")
    url = str(url or "").strip().rstrip("/")
    if not url.startswith(("https://", "http://")):
        raise ErrEquipo("La invitación necesita la dirección del equipo (https://…).")
    ahora = time.time() if ahora is None else ahora
    datos = _leer(home)
    iid, secreto = secrets.token_hex(4), secrets.token_urlsafe(24)
    caduca = ahora + horas * 3600
    datos["invitaciones"].append({"id": iid, "para": _nombre(para), "papel": papel, "huella": _huella(secreto),
                                  "creada": ahora, "caduca": caduca, "usada": None})
    _guardar(home, datos)
    cuerpo = json.dumps({"u": url, "i": iid, "s": secreto}, separators=(",", ":")).encode()
    return {"codigo": PREFIJO + base64.urlsafe_b64encode(cuerpo).decode().rstrip("="), "id": iid, "caduca": caduca}


def leer_codigo(codigo: str) -> dict:
    """Lo que lleva un código: la dirección del equipo, el id y el secreto. No comprueba nada más."""
    c = "".join(str(codigo or "").split())
    if not c.startswith(PREFIJO):
        raise ErrEquipo("Eso no es una invitación de equipo: empieza por «ESMEQ-».")
    try:
        cuerpo = c[len(PREFIJO):]
        d = json.loads(base64.urlsafe_b64decode(cuerpo + "=" * (-len(cuerpo) % 4)))
        return {"url": str(d["u"]), "id": str(d["i"]), "secreto": str(d["s"])}
    except Exception as e:  # noqa: BLE001 — cualquier código roto se dice igual
        raise ErrEquipo("La invitación está incompleta o dañada: cópiala entera.") from e


def alta(home, codigo: str, ahora: float | None = None) -> dict:
    """Canjea una invitación por un token personal. El token sólo se devuelve aquí."""
    ahora = time.time() if ahora is None else ahora
    c = leer_codigo(codigo)
    datos = _leer(home)
    inv = next((i for i in datos["invitaciones"] if i["id"] == c["id"]), None)
    if inv is None or not hmac.compare_digest(inv["huella"], _huella(c["secreto"])):
        raise ErrEquipo("Esta invitación no es de este equipo.")
    if inv["usada"]:
        raise ErrEquipo("Esta invitación ya se usó. Pide una nueva.")
    if inv["caduca"] < ahora:
        raise ErrEquipo("Esta invitación caducó. Pide una nueva.")
    token = secrets.token_urlsafe(32)
    miembro = {"id": secrets.token_hex(4), "nombre": inv["para"], "papel": inv["papel"],
               "huella": _huella(token), "desde": ahora, "revocado": None, "invitacion": inv["id"]}
    inv["usada"] = ahora
    datos["miembros"].append(miembro)
    _guardar(home, datos)
    return {"miembro": publico(miembro), "token": token}


def quien(home, token: str | None) -> dict | None:
    """El miembro vivo dueño de ese token, o nada. Compara huellas en tiempo constante."""
    if not token:
        return None
    h = _huella(token)
    for m in _leer(home)["miembros"]:
        if hmac.compare_digest(m["huella"], h) and not m["revocado"]:
            return publico(m)
    return None


def revocar(home, mid: str, ahora: float | None = None) -> dict:
    datos = _leer(home)
    m = next((x for x in datos["miembros"] if x["id"] == mid), None)
    if m is None:
        raise ErrEquipo(f"No hay nadie con el id «{mid}» en el equipo.")
    if not m["revocado"]:
        m["revocado"] = time.time() if ahora is None else ahora
        _guardar(home, datos)
    return publico(m)


def publico(m: dict) -> dict:
    """Un miembro sin su huella: lo que se puede enseñar."""
    return {k: v for k, v in m.items() if k != "huella"}


def lista(home) -> dict:
    datos = _leer(home)
    return {"miembros": [publico(m) for m in datos["miembros"]],
            "invitaciones": [{k: v for k, v in i.items() if k != "huella"} for i in datos["invitaciones"]]}
