"""Episodios: cómo acabó cada tarea, para que la siguiente parecida empiece sabiéndolo.

Los hechos (hechos.py) dicen qué vale hoy. Los episodios dicen qué pasó: qué se pidió, quién lo hizo, si te lo
quedaste, si la comprobación pasó y, sobre todo, **qué le corregiste**. Lo que la persona escribe al corregir o al
descartar es la lección más barata y más cierta que hay: la dice quien manda, con sus palabras, en el momento.

Diferencias con lo que se publica (ReasoningBank, la memoria de trabajo de los agentes):

- **No se llama a ningún modelo para «destilar» la lección.** El desenlace lo pone la persona (se lo quedó o no), el
  recibo lo pone la consola (la comprobación pasó o falló) y la corrección ya viene escrita.
- **El juicio no es del propio agente.** Un agente que se pone nota a sí mismo se equivoca a su favor.
- **Vale para todas las IAs.** Lo que falló con una se le cuenta a la siguiente, sea del proveedor que sea.

Un episodio es un recuerdo más (se recuerda por parecido, se olvida con certificado) con su ficha en `episodios`.
Si la tarea cambia de desenlace, su recuerdo anterior sale del recall: de cada tarea vale el último.
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone

import numpy as np

from .hechos import TU, ambito_de, nombre_ambito
from .immune import TRUST, clean
from .ingest import Event

VEREDICTOS = {"te-lo-quedaste", "descartada", "retirado"}
RECIBOS = {"verificado", "falla", "sin-pruebas", "texto", "sin-cambios", "error", "parada"}
MAX_TITULO, MAX_CORRECCION, MAX_CORRECCIONES, MAX_PRUEBA = 200, 240, 3, 120
# Parecido mínimo entre lo que se pide ahora y lo que se pidió en una tarea de antes para contarla como «parecida».
# Se comparan las dos peticiones con la misma lente y del mismo modo (la misma frase da 1): es una pregunta sobre
# tareas, no sobre toda la memoria, así que mil notas no tapan una tarea parecida. Como los umbrales de hechos.py,
# está puesto con el codificador de las pruebas: falta calibrarlo con la lente real (`sim_parecida` en la
# configuración de la mente lo cambia sin tocar el código).
SIM_PARECIDA = 0.6
TOPE_BLOQUE = 250            # fichas, como mucho, para «tareas parecidas» (y nunca más de un quinto del presupuesto)
MAX_PARECIDAS = 3

_SCHEMA = """
CREATE TABLE IF NOT EXISTS episodios(
  tarea TEXT PRIMARY KEY, evento TEXT, ambito TEXT NOT NULL, titulo TEXT NOT NULL,
  motor TEXT, motor_nombre TEXT, modelo TEXT, veredicto TEXT, recibo TEXT, prueba TEXT,
  correcciones TEXT NOT NULL DEFAULT '[]', ficheros INTEGER, turnos INTEGER,
  fin TEXT, apuntado TEXT NOT NULL, olvidado INTEGER NOT NULL DEFAULT 0, vec BLOB);
CREATE INDEX IF NOT EXISTS episodios_evento ON episodios(evento);
"""
_COLS = "tarea, evento, ambito, titulo, motor, motor_nombre, modelo, veredicto, recibo, prueba, correcciones, ficheros, turnos, fin, apuntado"
_MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]


def _ahora() -> str:
    return datetime.now(timezone.utc).isoformat()


def _corto(x, n: int) -> str:
    t = " ".join(str(x or "").split())
    return t if len(t) <= n else t[: n - 1].rstrip() + "…"


def _dia(iso: str | None) -> str:
    try:
        d = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
    except ValueError:
        return ""
    return f"{d.day}-{_MESES[d.month - 1]}"


def _fecha(x) -> str | None:
    """Una fecha en ISO, venga como ISO o como milisegundos (lo que apunta la app)."""
    if isinstance(x, (int, float)) and x > 0:
        return datetime.fromtimestamp(x / 1000 if x > 1e11 else x, timezone.utc).isoformat()
    if isinstance(x, str) and x.strip():
        try:
            return datetime.fromisoformat(x.replace("Z", "+00:00")).astimezone(timezone.utc).isoformat()
        except ValueError:
            return None
    return None


def peticion(texto) -> str:
    """Lo que se compara entre tareas: la primera línea de lo que se pidió, como el título que le pone el Taller."""
    primera = next((l for l in str(texto or "").splitlines() if l.strip()), "")
    return _corto(primera, MAX_TITULO)


def desenlace(ep: dict) -> str:
    """Cómo acabó, en tres palabras: lo dice la persona, no el agente."""
    v = ep.get("veredicto")
    if v == "te-lo-quedaste":
        return "te la quedaste"
    if v == "descartada":
        return "la descartaste"
    if v == "retirado":
        return "la aplicaste y luego la deshiciste"
    return "la corregiste" if ep.get("correcciones") else "sin decidir"


def comprobacion(ep: dict) -> str:
    """Lo que dijo la consola: lo que se vio, no lo que el agente contó."""
    r, p = ep.get("recibo"), ep.get("prueba")
    con = f" con `{p}`" if p else ""
    return {"verificado": f"Se comprobó{con} y pasó.", "falla": f"La comprobación{' (`' + p + '`)' if p else ''} falló.",
            "sin-pruebas": "No se comprobó.", "error": "Acabó en error.", "parada": "Se paró a medias."}.get(r or "", "")


def enseña(ep: dict) -> bool:
    """¿Trae una lección de lo que salió mal? (lo corregiste, no te lo quedaste o no pasó la comprobación)"""
    return bool(ep.get("correcciones")) or ep.get("veredicto") in ("descartada", "retirado") or ep.get("recibo") in ("falla", "error")


def en_palabras(ep: dict) -> str:
    """El recuerdo de la tarea: primero lo que se pidió (es por lo que se la buscará), luego cómo acabó."""
    quien = " · ".join(x for x in (ep.get("motor_nombre") or ep.get("motor"), ep.get("modelo")) if x)
    partes = [f"Tarea «{ep['titulo']}»" + (f", con {quien}" if quien else "") + f": {desenlace(ep)}."]
    c = comprobacion(ep)
    if c:
        partes.append(c)
    if ep.get("correcciones"):
        partes.append("Le dijiste: " + "; ".join(f"«{x}»" for x in ep["correcciones"]) + ".")
    return " ".join(partes)


def linea(ep: dict, de: str = "") -> str:
    """La misma tarea en una línea para el contexto de otra IA."""
    quien = ep.get("motor_nombre") or ep.get("motor") or ""
    cabeza = " · ".join(x for x in (_dia(ep.get("fin") or ep.get("apuntado")), de, quien, desenlace(ep)) if x)
    cola = " ".join(x for x in (comprobacion(ep), ("Le dijiste: " + "; ".join(f"«{x}»" for x in ep["correcciones"]) + ".")
                                if ep.get("correcciones") else "") if x)
    return f"- {cabeza}: «{ep['titulo']}»." + (f" {cola}" if cola else "")


class Episodios:
    def __init__(self, home):
        self.home = home
        self.hippo = home.hippo
        self.db = home.hippo.db
        self.db.executescript(_SCHEMA)
        self.sim = float(home.config.get("sim_parecida", SIM_PARECIDA))

    # ── leer ────────────────────────────────────────────────────────────────────────────────────
    def _fila(self, r) -> dict:
        d = dict(zip(_COLS.split(", "), r))
        d["correcciones"] = json.loads(d["correcciones"] or "[]")
        d["id"] = d.pop("evento")
        d["donde"] = nombre_ambito(d["ambito"])
        d["desenlace"] = desenlace(d)
        d["enseña"] = enseña(d)
        return d

    def get(self, tarea: str) -> dict | None:
        r = self.db.execute(f"SELECT {_COLS} FROM episodios WHERE tarea=? AND olvidado=0", (str(tarea),)).fetchone()
        return self._fila(r) if r else None

    def lista(self, ambito: str | None = None, limite: int = 100) -> list[dict]:
        """Las tareas que la mente recuerda, las últimas primero; con `ambito`, las de ese proyecto."""
        limite = max(1, min(int(limite), 500))
        if ambito is None:
            filas = self.db.execute(f"SELECT {_COLS} FROM episodios WHERE olvidado=0 ORDER BY apuntado DESC LIMIT ?", (limite,))
        else:
            filas = self.db.execute(f"SELECT {_COLS} FROM episodios WHERE olvidado=0 AND ambito=? ORDER BY apuntado DESC LIMIT ?",
                                    (ambito_de(ambito), limite))
        return [self._fila(r) for r in filas]

    def de_evento(self) -> dict[str, dict]:
        return {d["id"]: d for d in (self._fila(r) for r in self.db.execute(
            f"SELECT {_COLS} FROM episodios WHERE olvidado=0 AND evento IS NOT NULL"))}

    def por_motor(self, ambito: str | None = None) -> list[dict]:
        """Cómo le fue a cada IA contigo: de las tareas que decidiste, cuántas te quedaste, cuántas corregiste y
        cuántas pasaron su comprobación. Con `ambito`, solo en ese proyecto. Son cuentas, no opiniones."""
        cuenta: dict[tuple, dict] = {}
        for ep in self.lista(ambito, 500):
            clave = (ep["motor"] or "", ep["modelo"] or "")
            c = cuenta.setdefault(clave, {"motor": ep["motor"], "motor_nombre": ep["motor_nombre"], "modelo": ep["modelo"],
                                          "tareas": 0, "quedadas": 0, "descartadas": 0, "retiradas": 0, "corregidas": 0,
                                          "verificadas": 0, "fallaron": 0})
            c["tareas"] += 1
            c["quedadas"] += ep["veredicto"] == "te-lo-quedaste"
            c["descartadas"] += ep["veredicto"] == "descartada"
            c["retiradas"] += ep["veredicto"] == "retirado"
            c["corregidas"] += bool(ep["correcciones"])
            c["verificadas"] += ep["recibo"] == "verificado"
            c["fallaron"] += ep["recibo"] in ("falla", "error")
        return sorted(cuenta.values(), key=lambda c: (-c["tareas"], c["motor"] or ""))

    # ── escribir ────────────────────────────────────────────────────────────────────────────────
    def apunta(self, datos: dict, ambito: str | None = TU) -> dict:
        """Guarda o pone al día el episodio de una tarea. Devuelve `{estado, id?}`:
        `nuevo`, `cambia` (otro desenlace: el recuerdo anterior sale del recall), `igual`, `rechazado` u `olvidado`."""
        tarea = _corto(datos.get("tarea") or datos.get("id"), 80)
        titulo = clean(_corto(datos.get("titulo") or datos.get("encargo"), MAX_TITULO))
        if not tarea or not titulo or not titulo.strip():
            return {"estado": "rechazado"}           # sin tarea, sin título o con un título que la mente no guarda
        previo = self.db.execute("SELECT evento, olvidado FROM episodios WHERE tarea=?", (tarea,)).fetchone()
        if previo and previo[1]:
            return {"estado": "olvidado"}            # lo olvidado no vuelve porque la tarea cambie de estado
        correcciones = []
        for c in (datos.get("correcciones") or [])[-MAX_CORRECCIONES:]:
            limpio = clean(_corto(c, MAX_CORRECCION))
            if limpio and limpio.strip():
                correcciones.append(limpio)
        veredicto = datos.get("veredicto") if datos.get("veredicto") in VEREDICTOS else None
        recibo = datos.get("recibo") if datos.get("recibo") in RECIBOS else None
        prueba = clean(_corto(datos.get("prueba"), MAX_PRUEBA)) if datos.get("prueba") else None
        ep = {"tarea": tarea, "ambito": ambito_de(ambito), "titulo": titulo,
              "motor": _corto(datos.get("motor"), 60) or None, "motor_nombre": _corto(datos.get("motor_nombre"), 60) or None,
              "modelo": _corto(datos.get("modelo"), 80) or None, "veredicto": veredicto, "recibo": recibo, "prueba": prueba or None,
              "correcciones": correcciones,
              "ficheros": int(datos["ficheros"]) if isinstance(datos.get("ficheros"), (int, float)) else None,
              "turnos": int(datos["turnos"]) if isinstance(datos.get("turnos"), (int, float)) else None,
              "fin": _fecha(datos.get("fin")), "apuntado": _ahora()}
        if not veredicto and not correcciones:
            return {"estado": "rechazado"}           # sin que la persona haya dicho nada, aún no hay nada que recordar
        texto = en_palabras(ep)
        eid = hashlib.sha1(f"episodio:{tarea}:{' '.join(texto.lower().split())}".encode()).hexdigest()[:16]
        if previo and previo[0] == eid:
            return {"estado": "igual", "id": eid}
        if self.hippo.estado(eid) == 1:
            return {"estado": "olvidado"}
        fuente = f"taller:{tarea}:{ep['motor']}" if ep["motor"] else f"taller:{tarea}"
        self.home.add([Event(eid, texto, fuente, "tarea", ep["fin"] or ep["apuntado"], TRUST["user"])])
        if self.hippo.estado(eid) != 0:
            return {"estado": "olvidado"}            # la mente no lo quiso guardar (bloqueado): no se apunta a medias
        if previo and previo[0]:
            self.hippo.obsoleta([previo[0]])         # de cada tarea vale su último desenlace
            self.hippo.link(previo[0], eid)          # y olvidar el último olvida también los de antes
        vec = self.hippo.lens.encode([peticion(titulo)])[0].astype(np.float32)
        self.db.execute(
            "INSERT OR REPLACE INTO episodios(tarea, evento, ambito, titulo, motor, motor_nombre, modelo, veredicto, recibo, "
            "prueba, correcciones, ficheros, turnos, fin, apuntado, vec) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (tarea, eid, ep["ambito"], titulo, ep["motor"], ep["motor_nombre"], ep["modelo"], veredicto, recibo, ep["prueba"],
             json.dumps(correcciones, ensure_ascii=False), ep["ficheros"], ep["turnos"], ep["fin"], ep["apuntado"], vec.tobytes()))
        self.db.commit()
        self.home.reindexa()
        return {"estado": "cambia" if previo else "nuevo", "id": eid}

    def al_olvidar(self, ids: list[str]) -> int:
        """Olvidar el recuerdo de una tarea es olvidar la tarea: su ficha se vacía y no vuelve a escribirse."""
        ids = list(ids)
        if not ids:
            return 0
        cur = self.db.execute(
            f"UPDATE episodios SET olvidado=1, evento=NULL, titulo='', correcciones='[]', prueba=NULL, vec=NULL "
            f"WHERE evento IN ({','.join('?' * len(ids))})", ids)
        self.db.commit()
        return cur.rowcount

    # ── recordar ────────────────────────────────────────────────────────────────────────────────
    def parecidos(self, consulta: str, carpeta: str | None = None, k: int = MAX_PARECIDAS, menos: str | None = None) -> list[dict]:
        """Las tareas de antes que se parecen a lo que se pide ahora. Primero las de este proyecto y, entre ellas,
        las que enseñan algo (se corrigieron, no te las quedaste o no pasaron): de un fallo se aprende más."""
        pedido = peticion(consulta)
        if not pedido:
            return []
        filas = self.db.execute(
            f"SELECT {_COLS}, vec FROM episodios WHERE olvidado=0 AND evento IS NOT NULL AND vec IS NOT NULL").fetchall()
        if not filas:
            return []                               # sin tareas apuntadas no se gasta ni una pasada por la lente
        q = self.hippo.lens.encode([pedido])[0].astype(np.float32)
        aqui = ambito_de(carpeta)
        out = []
        for r in filas:
            v = np.frombuffer(r[-1], dtype=np.float32)
            if v.shape != q.shape:
                continue                            # se apuntó con otra lente: no se compara lo que no es comparable
            s = float(q @ v)
            if s < self.sim:
                continue
            ep = self._fila(r[:-1])
            if ep["tarea"] == menos or self.hippo.estado(ep["id"]) != 0:
                continue
            out.append({**ep, "parecido": round(s, 3), "aqui": ep["ambito"] == aqui})
        out.sort(key=lambda d: (not d["aqui"], not d["enseña"], -d["parecido"], d["apuntado"]))
        return out[:max(0, int(k))]

    def nota_para(self, carpeta: str | None = None):
        """La apostilla de un episodio cuando entra suelto en un contexto: si la tarea fue en OTRO proyecto, lo dice."""
        aqui = ambito_de(carpeta)
        de = {r[0]: r[1] for r in self.db.execute(
            "SELECT evento, ambito FROM episodios WHERE olvidado=0 AND evento IS NOT NULL AND ambito NOT IN (?, ?)", (aqui, TU))}
        return lambda e: f"de {nombre_ambito(de[e.id])}" if e.id in de else ""

    def bloque(self, consulta: str, carpeta: str | None, presupuesto: int, menos: str | None = None) -> dict:
        """«[tareas parecidas]»: cómo acabaron, en pocas líneas, para la IA que va a hacer otra.
        `{texto, ids, tokens, tareas}` (`tareas`: las fichas, para quien lo pinte)."""
        from .tokens import count
        vacio = {"texto": "", "ids": [], "tokens": 0, "tareas": []}
        if presupuesto < 40:
            return vacio
        cabecera = "[tareas parecidas] Cómo acabaron antes. Si algo se descartó o se corrigió, no lo repitas."
        lineas, ids, tareas, usados = [], [], [], count(cabecera)
        for ep in self.parecidos(consulta, carpeta, MAX_PARECIDAS, menos):
            l = linea(ep, "" if ep["aqui"] or ep["ambito"] == TU else f"de {ep['donde']}")
            if usados + count(l) > presupuesto:
                continue
            lineas.append(l)
            ids.append(ep["id"])
            tareas.append(ep)
            usados += count(l)
        if not lineas:
            return vacio
        return {"texto": "\n".join([cabecera, *lineas]), "ids": ids, "tokens": usados, "tareas": tareas}
