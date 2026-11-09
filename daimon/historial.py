"""Trae lo que ya saben de ti: tu historial de ChatGPT o de Claude.ai, absorbido en tu mente.

Se lee la exportación tal como la da cada servicio (el .zip, o su conversations.json suelto) y no sale de tu
ordenador. Una exportación de años pesa cientos de megas, así que se lee conversación a conversación: la
memoria que hace falta es la de la conversación más larga, no la del fichero entero.

Qué entra:
- lo que escribiste tú, entero hasta MAX_MENSAJE caracteres por mensaje (más allá suele ser un registro o código
  pegado, no algo sobre ti);
- de cada respuesta, el principio: lo que te propusieron (se puede pedir sin respuestas);
- lo que ya sabían de ti: las instrucciones personalizadas de ChatGPT, las memorias de Claude y las instrucciones
  y documentos de tus proyectos de Claude.

Qué no entra: el razonamiento interno, las herramientas, las imágenes y los adjuntos, ni la rama de una
conversación que dejaste al editar un mensaje (en ChatGPT manda la rama que estabas viendo).

Cada conversación es una fuente (`chatgpt:<id>`, `claude:<id>`): traer otra vez una exportación más nueva
actualiza lo que cambió y no duplica nada. Los secretos se redactan antes de trocear, como en el resto de la
ingesta, y lo excluido por el sistema inmune no entra.
"""
from __future__ import annotations

import codecs
import hashlib
import json
import zipfile
from collections.abc import Callable, Iterable, Iterator
from contextlib import nullcontext
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from typing import IO

from .immune import TRUST, clean, redact
from .ingest import Event, _id
from .troceo import trocea

MAX_MENSAJE = 4000        # caracteres de un mensaje tuyo que entran
MIN_MENSAJE = 8           # «ok», «sí», «gracias», «sigue»: no dicen nada de ti
MAX_RESPUESTA = 600       # caracteres del principio de cada respuesta
MAX_DOCUMENTO = 20000     # caracteres de cada documento de un proyecto de Claude
LOTE = 2000               # recuerdos por tanda: entre tanda y tanda la mente sigue contestando

NOMBRE = {"chatgpt": "ChatGPT", "claude": "Claude"}


class HistorialInvalido(ValueError):
    """La ruta no es una exportación que se sepa leer. El mensaje se le puede enseñar a la persona."""


@dataclass
class Resumen:
    origen: set[str] = field(default_factory=set)
    conversaciones: int = 0
    mensajes_tuyos: int = 0
    respuestas: int = 0
    perfil: int = 0           # instrucciones personalizadas y memorias
    proyectos: int = 0
    recortados: int = 0       # mensajes que pasaban del tope y entraron recortados
    cortos: int = 0           # mensajes tuyos tan cortos que no dicen nada («ok», «sigue»)
    vacias: int = 0           # conversaciones sin nada de texto

    def como_dict(self) -> dict:
        origen = sorted(self.origen)
        return {"origen": origen[0] if len(origen) == 1 else ("mixto" if origen else "ninguno"),
                "conversaciones": self.conversaciones, "mensajes_tuyos": self.mensajes_tuyos,
                "respuestas": self.respuestas, "perfil": self.perfil, "proyectos": self.proyectos,
                "recortados": self.recortados, "cortos": self.cortos, "vacias": self.vacias}


# --- leer un array JSON enorme sin cargarlo entero -------------------------------------------------------

def objetos_json(flujo: IO[bytes], trozo: int = 1 << 20) -> Iterator:
    """Los elementos de un array JSON de primer nivel, de uno en uno.

    Se decodifica por trozos y cada elemento sale con `raw_decode`; lo ya leído se suelta. Si un elemento no
    cabe en lo leído, se lee el doble cada vez (así una conversación enorme no cuesta un número cuadrático de
    intentos). Un objeto suelto de primer nivel (no un array) se acepta si trae su lista en `conversations`."""
    dec = json.JSONDecoder()
    utf8 = codecs.getincrementaldecoder("utf-8")(errors="replace")
    buf, pos, fin, leer = "", 0, False, trozo

    def mas() -> bool:
        nonlocal buf, pos, fin
        if fin:
            return False
        datos = flujo.read(leer)
        if not datos:
            fin = True
            buf, pos = buf[pos:] + utf8.decode(b"", final=True), 0
            return False
        buf, pos = buf[pos:] + utf8.decode(datos), 0
        return True

    def salta(extra: str = "") -> str:
        """Salta espacios (y `extra`); devuelve el siguiente carácter significativo, o '' al final."""
        nonlocal pos
        while True:
            while pos < len(buf) and (buf[pos].isspace() or buf[pos] in extra or buf[pos] == "﻿"):
                pos += 1
            if pos < len(buf):
                return buf[pos]
            if not mas():
                return ""

    primero = salta()
    if primero == "{":
        while mas():
            pass
        dentro = json.loads(buf[pos:])
        lista = dentro.get("conversations") if isinstance(dentro, dict) else None
        if not isinstance(lista, list):
            raise HistorialInvalido("El fichero no trae una lista de conversaciones.")
        yield from lista
        return
    if primero != "[":
        raise HistorialInvalido("El fichero no es JSON de una exportación.")
    pos += 1
    while True:
        c = salta(",")
        if c in ("]", ""):
            return
        while True:
            try:
                obj, fin_obj = dec.raw_decode(buf, pos)
                break
            except json.JSONDecodeError as e:
                if fin:
                    raise HistorialInvalido(f"El JSON está cortado o roto ({e.msg}).") from None
                leer *= 2
                mas()
        pos = fin_obj
        leer = trozo
        yield obj


# --- de cada servicio, sus mensajes ------------------------------------------------------------------------

def _iso(valor, defecto: str = "") -> str:
    if isinstance(valor, (int, float)) and valor > 0:
        return datetime.fromtimestamp(valor, tz=timezone.utc).isoformat()
    if isinstance(valor, str) and valor:
        try:
            return datetime.fromisoformat(valor.replace("Z", "+00:00")).isoformat()
        except ValueError:
            pass
    return defecto or datetime.now(timezone.utc).isoformat()


def _sin_envoltorio(texto: str) -> str:
    """ChatGPT guarda las instrucciones personalizadas dentro de un preámbulo suyo y entre ```: solo vale lo de dentro."""
    if "```" in texto:
        dentro = [p.strip() for i, p in enumerate(texto.split("```")) if i % 2 == 1 and p.strip()]
        if dentro:
            return "\n\n".join(dentro)
    return texto.strip()


def _rama_chatgpt(conv: dict) -> list[dict]:
    """Los mensajes de la rama que estabas viendo (de `current_node` hacia arriba), en orden."""
    mapa = conv.get("mapping") if isinstance(conv.get("mapping"), dict) else {}
    nodo, camino, vistos = conv.get("current_node"), [], set()
    while isinstance(nodo, str) and nodo in mapa and nodo not in vistos:
        vistos.add(nodo)
        camino.append(mapa[nodo])
        nodo = mapa[nodo].get("parent") if isinstance(mapa[nodo], dict) else None
    if camino:
        camino.reverse()
    else:   # sin current_node: todo, por fecha
        camino = sorted((n for n in mapa.values() if isinstance(n, dict)),
                        key=lambda n: ((n.get("message") or {}).get("create_time") or 0))
    return [n["message"] for n in camino if isinstance(n, dict) and isinstance(n.get("message"), dict)]


def _mensaje_chatgpt(m: dict) -> tuple[str, str] | None:
    """(papel, texto) de un mensaje de ChatGPT; papel es «user», «assistant» o «perfil». None si no es texto."""
    contenido = m.get("content") if isinstance(m.get("content"), dict) else {}
    tipo = contenido.get("content_type")
    if tipo == "user_editable_context":
        partes = [_sin_envoltorio(t) for t in (contenido.get("user_profile"), contenido.get("user_instructions"))
                  if isinstance(t, str) and t.strip()]
        return ("perfil", "\n\n".join(partes)) if partes else None
    if (m.get("metadata") or {}).get("is_visually_hidden_from_conversation"):
        return None
    papel = (m.get("author") or {}).get("role")
    if papel not in ("user", "assistant") or tipo not in ("text", "multimodal_text"):
        return None
    if papel == "assistant" and m.get("recipient", "all") != "all":
        return None   # una llamada a una herramienta, no una respuesta
    texto = "\n".join(p for p in contenido.get("parts") or [] if isinstance(p, str)).strip()
    return (papel, texto) if texto else None


def _mensaje_claude(m: dict) -> tuple[str, str] | None:
    papel = {"human": "user", "assistant": "assistant"}.get(m.get("sender"))
    if not papel:
        return None
    bloques = m.get("content") if isinstance(m.get("content"), list) else []
    texto = "\n".join(b.get("text", "") for b in bloques
                      if isinstance(b, dict) and b.get("type") == "text" and isinstance(b.get("text"), str)).strip()
    if not texto and not bloques and isinstance(m.get("text"), str):
        texto = m["text"].strip()
    return (papel, texto) if texto else None


def _recorta(texto: str, tope: int) -> tuple[str, bool]:
    if len(texto) <= tope:
        return texto, False
    corte = texto.rfind(" ", 0, tope)
    return texto[:corte if corte > tope // 2 else tope].rstrip() + "…", True


# --- de mensajes a recuerdos --------------------------------------------------------------------------------

class Lector:
    """Recorre una exportación y da, por cada fuente (una conversación, el perfil, un proyecto), sus recuerdos.

    `resumen` se va llenando mientras se recorre; al acabar dice qué entró y qué se dejó fuera."""

    def __init__(self, ruta: str | Path, *, respuestas: bool = True):
        self.ruta = Path(ruta).expanduser()
        self.respuestas = respuestas
        self.resumen = Resumen()
        self._vistos: set[str] = set()
        if not self.ruta.is_file():
            raise HistorialInvalido("No encuentro ese fichero.")
        if self.ruta.suffix.lower() not in (".zip", ".json"):
            raise HistorialInvalido("Tiene que ser el .zip de la exportación, o su conversations.json.")

    # Qué ficheros de la exportación se leen, de qué clase es cada uno y cómo se abren.
    def _miembros(self, z: zipfile.ZipFile | None) -> list[tuple[str, Callable[[], IO[bytes]]]]:
        if z is None:
            return [(self._clase(self.ruta.name) or "conversaciones", lambda: self.ruta.open("rb"))]
        miembros = [(self._clase(PurePosixPath(n).name), (lambda n=n: z.open(n))) for n in sorted(z.namelist())
                    if not n.endswith("/") and PurePosixPath(n).suffix.lower() == ".json"]
        utiles = [m for m in miembros if m[0]]
        if not any(clase == "conversaciones" for clase, _ in utiles):
            raise HistorialInvalido("Ese .zip no trae conversaciones: tiene que ser el que te llegó por correo de ChatGPT o de Claude.")
        return utiles

    @staticmethod
    def _clase(nombre: str) -> str:
        n = nombre.lower()
        if n.startswith("conversations"):
            return "conversaciones"
        if n == "projects.json":
            return "proyectos"
        if n.startswith("memories"):
            return "memorias"
        return ""

    def __iter__(self) -> Iterator[list[Event]]:
        z = None
        if self.ruta.suffix.lower() == ".zip":
            try:
                z = zipfile.ZipFile(self.ruta)
            except zipfile.BadZipFile:
                raise HistorialInvalido("El .zip está dañado o no es un .zip.") from None
        with z if z is not None else nullcontext():
            yield from self._recorre(self._miembros(z))

    def _recorre(self, miembros: list[tuple[str, Callable[[], IO[bytes]]]]) -> Iterator[list[Event]]:
        for clase, abrir in miembros:
            with abrir() as f:
                if clase == "conversaciones":
                    for conv in objetos_json(f):
                        if isinstance(conv, dict):
                            evs = self._conversacion(conv)
                            if evs:
                                yield evs
                elif clase == "proyectos":
                    for p in objetos_json(f):
                        if isinstance(p, dict):
                            evs = self._proyecto(p)
                            if evs:
                                yield evs
                elif clase == "memorias":
                    evs = self._memorias(json.load(f))
                    if evs:
                        yield evs

    def _evento(self, texto: str, fuente: str, kind: str, ts: str, trust: float, prefijo: str,
                uno: bool = False) -> list[Event]:
        """Los recuerdos de un texto: redactado, troceado, con su cabecera, limpio y sin repetir. `uno`: solo el primero."""
        out = []
        for trozo in trocea(fuente, redact(texto)):
            if uno and out:
                break
            limpio = clean(f"{prefijo}{trozo.texto}")
            if limpio is None:
                continue
            clave = " ".join(limpio.lower().split())
            if not clave or clave in self._vistos:
                continue
            self._vistos.add(clave)
            out.append(Event(_id(limpio), limpio, fuente, kind, ts, trust))
        return out

    def _conversacion(self, conv: dict) -> list[Event]:
        if "mapping" in conv:
            servicio, campo = "chatgpt", "create_time"
            mensajes = [(m, _mensaje_chatgpt(m)) for m in _rama_chatgpt(conv)]
            ident, titulo, inicio = conv.get("conversation_id") or conv.get("id"), conv.get("title"), conv.get("create_time")
        elif "chat_messages" in conv:
            servicio, campo = "claude", "created_at"
            mensajes = [(m, _mensaje_claude(m)) for m in conv.get("chat_messages") or [] if isinstance(m, dict)]
            ident, titulo, inicio = conv.get("uuid"), conv.get("name"), conv.get("created_at")
        else:
            return []
        self.resumen.origen.add(servicio)
        self.resumen.conversaciones += 1
        if not isinstance(ident, str) or not ident:
            ident = hashlib.sha1(f"{titulo}|{inicio}".encode()).hexdigest()[:16]
        fuente = f"{servicio}:{ident}"
        titulo = " ".join(str(titulo or "").split())[:120]
        cabeza = f"[{NOMBRE[servicio]} · {titulo}] " if titulo else f"[{NOMBRE[servicio]}] "
        defecto = _iso(inicio)
        out: list[Event] = []
        for m, leido in mensajes:
            if not leido:
                continue
            papel, texto = leido
            ts = _iso(m.get(campo), defecto)
            if papel == "perfil":
                evs = self._evento(texto, f"{servicio}:perfil", "note", ts, TRUST["user"],
                                   f"[{NOMBRE[servicio]} · lo que le contaste de ti] ")
                self.resumen.perfil += bool(evs)
                out.extend(evs)
                continue
            if papel == "user":
                if len(texto) < MIN_MENSAJE:
                    self.resumen.cortos += 1
                    continue
                texto, recortado = _recorta(texto, MAX_MENSAJE)
                self.resumen.recortados += recortado
                evs = self._evento(texto, fuente, "user_msg", ts, TRUST["user"], f"{cabeza}Tú: ")
                self.resumen.mensajes_tuyos += bool(evs)
            else:
                if not self.respuestas:
                    continue
                texto, _ = _recorta(texto, MAX_RESPUESTA)
                evs = self._evento(texto, fuente, "ai_msg", ts, TRUST["ai"], f"{cabeza}{NOMBRE[servicio]}: ", uno=True)
                self.resumen.respuestas += bool(evs)
            out.extend(evs)
        if not out:
            self.resumen.vacias += 1
        return out

    def _proyecto(self, p: dict) -> list[Event]:
        ident = p.get("uuid") if isinstance(p.get("uuid"), str) and p.get("uuid") else \
            hashlib.sha1(str(p.get("name")).encode()).hexdigest()[:16]
        fuente, nombre = f"claude:proyecto:{ident}", " ".join(str(p.get("name") or "").split())[:120]
        ts = _iso(p.get("updated_at") or p.get("created_at"))
        cabeza = f"[Claude · proyecto {nombre}] " if nombre else "[Claude · proyecto] "
        out: list[Event] = []
        for clave in ("description", "prompt_template"):
            if isinstance(p.get(clave), str) and p[clave].strip():
                out += self._evento(p[clave], fuente, "note", ts, TRUST["user"], cabeza)
        for d in p.get("docs") or []:
            if isinstance(d, dict) and isinstance(d.get("content"), str) and d["content"].strip():
                texto, _ = _recorta(d["content"], MAX_DOCUMENTO)
                out += self._evento(texto, fuente, "doc", _iso(d.get("created_at"), ts), TRUST["file"],
                                    f"{cabeza}{d.get('filename') or 'documento'}: ")
        if out:
            self.resumen.origen.add("claude")
            self.resumen.proyectos += 1
        return out

    def _memorias(self, datos) -> list[Event]:
        """Las memorias de Claude: cualquier texto largo bajo una clave que hable de memoria.

        No se fija la forma exacta del fichero a propósito: cambia entre versiones de la exportación, y lo que
        importa es el texto que Claude guardaba sobre ti."""
        textos: list[str] = []

        def recorre(x, clave: str = "") -> None:
            if isinstance(x, dict):
                for k, v in x.items():
                    recorre(v, f"{clave}.{k}".lower())
            elif isinstance(x, list):
                for v in x:
                    recorre(v, clave)
            elif isinstance(x, str) and "memor" in clave and len(x.strip()) >= 40:
                textos.append(x.strip())

        recorre(datos)
        out: list[Event] = []
        for t in textos:
            out += self._evento(t, "claude:memoria", "note", _iso(None), TRUST["ai"], "[Claude · lo que recordaba de ti] ")
        if out:
            self.resumen.origen.add("claude")
            self.resumen.perfil += 1
        return out


def _tandas(grupos: Iterable[list[Event]], lote: int) -> Iterator[list[Event]]:
    """Junta los recuerdos de varias fuentes hasta `lote`; una fuente nunca se parte entre dos tandas
    (la sincronización por fuente de la mente marcaría como obsoleto lo que viene en la tanda siguiente)."""
    tanda: list[Event] = []
    for g in grupos:
        tanda.extend(g)
        if len(tanda) >= lote:
            yield tanda
            tanda = []
    if tanda:
        yield tanda


def _por_fuente(grupos: Iterable[list[Event]]) -> Iterator[list[Event]]:
    """Agrupa por fuente lo que llega: el perfil de ChatGPT viaja dentro de cada conversación y debe ir junto."""
    perfil: dict[str, list[Event]] = {}
    for g in grupos:
        propios = [e for e in g if not e.source.endswith(":perfil")]
        for e in g:
            if e.source.endswith(":perfil"):
                perfil.setdefault(e.source, []).append(e)
        if propios:
            yield propios
    yield from perfil.values()


def absorbe_historial(home, ruta: str | Path, *, respuestas: bool = True, lote: int = LOTE, lock=None,
                      al_avanzar: Callable[[dict], None] | None = None) -> dict:
    """Lee la exportación y la mete en la mente por tandas, soltando el cerrojo entre tanda y tanda."""
    lector = Lector(ruta, respuestas=respuestas)
    añadidos = 0
    for tanda in _tandas(_por_fuente(lector), lote):
        with lock if lock is not None else nullcontext():
            añadidos += home.ingest(tanda)
        if al_avanzar:
            al_avanzar({**lector.resumen.como_dict(), "añadidos": añadidos})
    return {**lector.resumen.como_dict(), "añadidos": añadidos, "memories": len(home.hippo)}
