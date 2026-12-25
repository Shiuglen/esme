"""Hechos con tiempo: lo que es verdad ahora, lo que lo fue y por qué cambió.

La mente guardaba recuerdos sueltos (el Hipocampo) y los encontraba bien (0,929 contra 0,857 de
mem0). Lo que no sabía es cuál de dos recuerdos vale HOY: si en octubre dijiste «usa npm» y en
noviembre «usa pnpm», salían los dos y la IA elegía a ciegas. Es la pregunta en la que más fallan
las memorias de agentes (LongMemEval la llama «knowledge update»).

Lo que se hace aquí es el patrón de Graphiti (aristas con validez en el tiempo), sin sus llamadas
al modelo:

- **Un hecho es un recuerdo con casilla** (`tema`, «gestor de paquetes») y **ámbito** (tú, o un
  proyecto). En una casilla vale uno a la vez.
- **Nada se pisa.** El viejo se cierra con su fecha (`hasta`), queda enlazado al que lo sustituyó y
  sale del recall; su texto sigue en la historia («¿qué sabía en octubre?») y se puede volver a él.
- **Bitemporal.** `desde/hasta`: cuándo vale en el mundo. `apuntado/caducado`: cuándo lo supo y
  cuándo lo dejó de creer la mente.
- **Cero llamadas a un modelo.** La casilla la pone quien ya está trabajando: la IA del Taller en
  su «Aprendí (tema): …», o cualquier IA por MCP. Graphiti hace varias llamadas por episodio para
  extraer y comparar; aquí, ninguna.
- **Sin casilla no se adivina.** «usa npm» y «usa pnpm» se parecen muchísimo por vectores, que es
  justo lo que NO hay que fundir. Dos hechos muy parecidos sin casilla quedan «por aclarar»; solo
  la casilla sustituye sola.
- **Nadie se hace pasar por ti.** Lo que escribe una IA no tumba lo que dijiste tú: si chocan, los
  dos siguen y se marca «por aclarar» (contra el envenenamiento de la memoria).
- **Olvidar deshace.** Si olvidas el hecho nuevo, vuelve a valer el que había sustituido.
- **El resultado pesa.** Lo aprendido en una tarea que te quedaste sube de confianza; en una que
  descartaste, baja (`veredictos`).
- **Lo que se dice con fecha caduca solo** («tengo examen mañana», «hasta el viernes no se despliega»):
  `vence` es hasta cuándo vale (daimon/tiempo.py lo lee de la frase, o lo dice quien escribe). Al pasar,
  deja de valer sin que nadie lo toque, cerrado en esa fecha: sale de lo de hoy y del recall, y queda
  en la historia.
"""
from __future__ import annotations

import json
import math
import re
import unicodedata
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

from .immune import TRUST
from .tiempo import Vence, dia_corto, vence_de

TU = "tú"
_PROYECTO = "proyecto:"
_REPO = "repo:"
# Lo que se guarda como hecho aunque no traiga casilla: lo que se da por cierto, no un apunte suelto.
TIPOS_HECHO = {"hecho", "preferencia", "decision", "decisión", "regla", "aprendido"}
# Dos hechos sin casilla tan parecidos pueden decir lo contrario (npm / pnpm): se marcan, no se funden.
SIM_CHOQUE = 0.82
# Dos casillas dichas distinto que son la misma («gestor de paquetes» / «el gestor de paquetes que usa»).
SIM_TEMA = 0.86
# La frescura del núcleo: un hecho que nadie confirma en cuatro meses pesa la mitad.
VIDA_DIAS = 120.0
# Cuánto pesa lo aprendido según cómo acabó su tarea. Una tarea descartada también enseña: baja, no se borra.
PESO_VEREDICTO = {"te-lo-quedaste": 1.3, "descartada": 0.6}
CONFIANZA_VEREDICTO = {"te-lo-quedaste": TRUST["ai_verified"], "descartada": 0.3}
_FUENTE_TALLER = re.compile(r"taller:([a-z0-9]{6,16}):([a-z0-9][a-z0-9._-]{0,39})")

_SCHEMA = """
CREATE TABLE IF NOT EXISTS hechos(
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  evento TEXT NOT NULL, ambito TEXT NOT NULL, tema TEXT, tema_dicho TEXT,
  desde TEXT NOT NULL, hasta TEXT, apuntado TEXT NOT NULL, caducado TEXT,
  sustituido_por INTEGER, fuente TEXT NOT NULL, tarea TEXT, motor TEXT, confianza REAL NOT NULL,
  veredicto TEXT, confirmaciones INTEGER NOT NULL DEFAULT 0, ultima TEXT,
  fijado INTEGER NOT NULL DEFAULT 0, choca_con INTEGER, vence TEXT);
CREATE INDEX IF NOT EXISTS hechos_casilla ON hechos(ambito, tema, hasta);
CREATE INDEX IF NOT EXISTS hechos_evento ON hechos(evento);
CREATE INDEX IF NOT EXISTS hechos_tarea ON hechos(tarea);
CREATE TABLE IF NOT EXISTS temas(clave TEXT PRIMARY KEY, vec BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS alias_tema(clave TEXT PRIMARY KEY, es TEXT NOT NULL);
"""
_COLS = ("n, evento, ambito, tema, tema_dicho, desde, hasta, apuntado, caducado, sustituido_por, fuente, tarea, "
         "motor, confianza, veredicto, confirmaciones, ultima, fijado, choca_con, vence")


@dataclass
class Hecho:
    n: int
    evento: str
    ambito: str
    tema: str | None
    tema_dicho: str | None
    desde: str
    hasta: str | None
    apuntado: str
    caducado: str | None
    sustituido_por: int | None
    fuente: str
    tarea: str | None
    motor: str | None
    confianza: float
    veredicto: str | None
    confirmaciones: int
    ultima: str | None
    fijado: int
    choca_con: int | None
    vence: str | None = None          # hasta cuándo vale lo que se dijo con fecha; al pasar, deja de valer solo
    texto: str = ""

    @property
    def vigente(self) -> bool:
        return self.hasta is None

    def a_dict(self) -> dict:
        d = asdict(self)
        d["id"] = d.pop("evento")
        d["vigente"] = self.vigente
        d["donde"] = nombre_ambito(self.ambito)
        d["fijado"] = bool(self.fijado)
        return d


def _ahora() -> str:
    return datetime.now(timezone.utc).isoformat()


def _fecha(t: str | None) -> str | None:
    """Una fecha ISO normalizada a UTC, o None si no se entiende (no se inventa)."""
    if not t:
        return None
    try:
        d = datetime.fromisoformat(str(t).replace("Z", "+00:00"))
    except ValueError:
        return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=timezone.utc)
    return d.astimezone(timezone.utc).isoformat()


def _dias(desde: str | None, ahora: datetime) -> float:
    try:
        d = datetime.fromisoformat(str(desde).replace("Z", "+00:00"))
        if d.tzinfo is None:
            d = d.replace(tzinfo=timezone.utc)
        return max((ahora - d).total_seconds() / 86400, 0.0)
    except (TypeError, ValueError):
        return 365.0


def ambito_de(carpeta: str | None) -> str:
    """El ámbito de una carpeta de trabajo, sin mirar el disco; sin carpeta, lo que vale es sobre ti.
    Acepta un ámbito ya hecho («tú», «proyecto:…», «repo:…»)."""
    c = (carpeta or "").strip()
    if not c or c == TU:
        return TU
    if c.startswith(_REPO):
        return c
    if c.startswith(_PROYECTO):
        c = c[len(_PROYECTO):]
    c = c.replace("\\", "/").rstrip("/") or "/"
    return _PROYECTO + c


def repo_de(url: str | None) -> str | None:
    """De la dirección de un remoto de git, su nombre estable: «github.com/ana/tienda». Sin usuario, sin
    contraseña y sin «.git»: en un ámbito nunca viaja una credencial."""
    u = (url or "").strip()
    if not u:
        return None
    m = re.fullmatch(r"(?:[a-z][a-z0-9+.-]*://)?(?:[^@/\s]+@)?([^/:\s]+)(?::\d+)?[:/]+(.+?)(?:\.git)?/?", u, re.I)
    if not m or "." not in m.group(1):
        return None
    ruta = "/".join(t for t in m.group(2).split("/") if t)
    return f"{m.group(1)}/{ruta}".lower() if ruta else None


def _raiz_git(carpeta: Path) -> tuple[Path, Path] | None:
    """La raíz del repositorio que contiene la carpeta y su `.git` común (el de verdad, también desde un worktree).
    Leyendo ficheros: no se lanza git."""
    for d in (carpeta, *carpeta.parents):
        g = d / ".git"
        try:
            if g.is_dir():
                return d, g
            if g.is_file():
                linea = g.read_text(encoding="utf-8", errors="replace").strip()
                if linea.startswith("gitdir:"):
                    gd = Path(linea.split(":", 1)[1].strip())
                    gd = gd if gd.is_absolute() else (d / gd)
                    comun = gd / "commondir"
                    if comun.is_file():
                        c = Path(comun.read_text(encoding="utf-8", errors="replace").strip())
                        gd = c if c.is_absolute() else (gd / c)
                    return d, gd.resolve()
        except OSError:
            return None
    return None


def _remoto(git_dir: Path) -> str | None:
    """La dirección del remoto «origin», leída de la configuración del repositorio."""
    try:
        texto = (git_dir / "config").read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None
    m = re.search(r'\[remote\s+"origin"\][^\[]*?^\s*url\s*=\s*(\S+)', texto, re.M | re.S)
    return m.group(1) if m else None


def _de_la_copia(carpeta: Path) -> str | None:
    """Si la carpeta es la copia aislada de una tarea, la carpeta de verdad de esa tarea («» si no tenía)."""
    try:
        from .sesion import _directorio_taller
        bruto = json.loads((_directorio_taller() / "tareas.json").read_text(encoding="utf-8"))
    except Exception:
        return None
    tareas = bruto if isinstance(bruto, list) else bruto.get("tareas", bruto) if isinstance(bruto, dict) else []
    if isinstance(tareas, dict):
        tareas = list(tareas.values())
    aqui = str(carpeta).replace("\\", "/").rstrip("/") + "/"
    for t in tareas if isinstance(tareas, list) else []:
        copia = t.get("copia") if isinstance(t, dict) else None
        ruta = str((copia or {}).get("ruta") or "").replace("\\", "/").rstrip("/")
        if ruta and aqui.startswith(ruta + "/"):
            return str(t.get("carpeta") or "")
    return None


def resuelve_ambito(carpeta: str | None) -> str:
    """El ámbito de una carpeta de este ordenador, mirando el disco: la copia de una tarea cuenta como su carpeta
    de verdad; dentro de un repositorio con remoto, el proyecto es el repositorio (vale igual en cualquier copia
    y en cualquier ordenador); con repositorio sin remoto, su raíz; si no, la carpeta."""
    c = (carpeta or "").strip()
    if not c or c == TU or c.startswith((_REPO, _PROYECTO)):
        return ambito_de(c)
    try:
        ruta = Path(c).expanduser()
        real = _de_la_copia(ruta)
        if real is not None:
            if not real:
                return TU
            ruta = Path(real).expanduser()
        git = _raiz_git(ruta)
    except (OSError, ValueError):
        return ambito_de(c)
    if git:
        repo = repo_de(_remoto(git[1]))
        return _REPO + repo if repo else ambito_de(str(git[0]))
    return ambito_de(str(ruta))


def nombre_ambito(ambito: str) -> str:
    """Cómo se le dice a la persona: «ti» o el nombre del proyecto."""
    if ambito == TU:
        return "ti"
    resto = ambito[len(_REPO):] if ambito.startswith(_REPO) else ambito[len(_PROYECTO):] if ambito.startswith(_PROYECTO) else ambito
    return resto.rstrip("/").rsplit("/", 1)[-1] or ambito


def _con_antepasados(ambito: str) -> list[str]:
    """Un proyecto y las carpetas que lo contienen: lo que vale en la carpeta de arriba vale en la de abajo."""
    if not ambito.startswith(_PROYECTO):
        return [ambito]
    partes = ambito[len(_PROYECTO):].split("/")
    out = [_PROYECTO + ("/".join(partes[:i]) or "/") for i in range(len(partes), 1, -1)]
    return out or [ambito]


def clave_tema(tema: str | None) -> str:
    """La casilla normalizada: minúsculas, sin acentos ni signos, espacios simples. «Gestor de paquetes» = «gestor  de paquetes»."""
    plano = "".join(c for c in unicodedata.normalize("NFKD", str(tema or "").lower()) if not unicodedata.combining(c))
    return " ".join(re.findall(r"[a-z0-9]+", plano))[:60]


def de_tarea(fuente: str | None) -> tuple[str | None, str | None]:
    """La tarea y la IA de una procedencia del Taller («taller:<tarea>:<ia>»)."""
    m = _FUENTE_TALLER.fullmatch(fuente or "")
    return (m.group(1), m.group(2)) if m else (None, None)


class Hechos:
    """La capa de hechos sobre el Hipocampo de una mente (misma base de datos, así el olvido es uno)."""

    def __init__(self, home):
        self.home = home
        self.hippo = home.hippo
        self.db = self.hippo.db
        self.db.executescript(_SCHEMA)
        if "vence" not in {r[1] for r in self.db.execute("PRAGMA table_info(hechos)")}:   # una mente de antes
            self.db.execute("ALTER TABLE hechos ADD COLUMN vence TEXT")
        self.db.execute("CREATE INDEX IF NOT EXISTS hechos_vence ON hechos(hasta, vence)")
        self.db.commit()
        self._caducando = False
        # Los dos umbrales se pusieron con el codificador de las pruebas y se cambian en la configuración sin tocar
        # el código. Con la lente real y notas de verdad (`scripts/calibra_hechos.py`, `scripts/avisos_reales.py`,
        # docs/resultados/2026-11-14-umbrales-hechos.md) ningún umbral separa «se contradicen» de «hablan de lo
        # mismo»: bajar estos caza más choques del banco y llena de avisos de sobra una mente de verdad.
        cfg = getattr(home, "config", None) or {}
        self.sim_tema = float(cfg.get("sim_tema", SIM_TEMA))
        self.sim_choque = float(cfg.get("sim_choque", SIM_CHOQUE))

    # ── lo que caduca ───────────────────────────────────────────────────────────────────────────
    def zona(self):
        """La zona horaria de la persona (`zona` en la configuración, p. ej. «Europe/Madrid»), o la del sistema."""
        nombre = (getattr(self.home, "config", None) or {}).get("zona")
        if nombre:
            try:
                from zoneinfo import ZoneInfo
                return ZoneInfo(str(nombre))
            except Exception:
                pass
        return None

    def vence_de(self, texto: str, dicho: str | None = None, pedido: str | None = None) -> Vence | None:
        """Hasta cuándo vale `texto`: lo que diga quien escribe (`pedido`, una fecha o una fecha y hora) o, si no, lo
        que se lea en la frase, contando desde `dicho` (ahora, si no)."""
        tz = self.zona()
        if pedido:
            p = str(pedido).strip()
            try:
                if re.fullmatch(r"\d{4}-\d{2}-\d{2}", p):       # un día: vale hasta que acaba, en tu zona
                    d = datetime.fromisoformat(p).replace(hour=23, minute=59, second=59)
                    d = d.replace(tzinfo=tz) if tz else d.astimezone()
                    return Vence(d.astimezone(timezone.utc), p, True)
            except ValueError:
                return None
            f = _fecha(p)
            return Vence(datetime.fromisoformat(f), p, True) if f else None
        desde = datetime.fromisoformat(_fecha(dicho) or _ahora())
        return vence_de(texto, desde, tz)

    def caduca(self) -> list[int]:
        """Lo que tenía fecha y ya pasó deja de valer solo: sale de lo de hoy y del recall, y queda en la historia
        cerrado en su fecha (la mente sabía desde que lo apuntó que acababa ahí). Devuelve los hechos que caducaron."""
        if self._caducando:
            return []
        self._caducando = True
        try:
            ahora = _ahora()
            vencidos = self._filas("hasta IS NULL AND vence IS NOT NULL AND vence <= ?", (ahora,), crudo=True)
            for h in vencidos:
                self._cierra(h, None, h.vence, h.vence)
            if vencidos:
                self.db.commit()
                self.home.reindexa()
            return [h.n for h in vencidos]
        finally:
            self._caducando = False

    # ── leer ────────────────────────────────────────────────────────────────────────────────────
    def _filas(self, where: str, args: tuple = (), orden: str = "n", crudo: bool = False) -> list[Hecho]:
        if not crudo:
            self.caduca()
        out = []
        for r in self.db.execute(f"SELECT {_COLS} FROM hechos WHERE {where} ORDER BY {orden}", args).fetchall():
            h = Hecho(*r)
            h.texto = self.hippo.texto(h.evento) or ""
            out.append(h)
        return out

    def get(self, n: int) -> Hecho | None:
        fs = self._filas("n=?", (int(n),))
        return fs[0] if fs else None

    def _ambitos(self, ambito: str | list[str] | None, con_tu: bool) -> list[str] | None:
        if ambito is None:
            return None
        lista = []
        for a in ([ambito] if isinstance(ambito, str) else ambito):
            lista += [x for x in _con_antepasados(ambito_de(a)) if x not in lista]
        if con_tu and TU not in lista:
            lista.append(TU)
        return lista

    def vigentes(self, ambito: str | list[str] | None = None, con_tu: bool = True) -> list[Hecho]:
        """Lo que vale ahora. Sin ámbito, todo; con un proyecto, ese proyecto y lo tuyo."""
        amb = self._ambitos(ambito, con_tu)
        if amb is None:
            return self._filas("hasta IS NULL", orden="n DESC")
        return self._filas(f"hasta IS NULL AND ambito IN ({','.join('?' * len(amb))})", tuple(amb), orden="n DESC")

    def historia(self, n: int | None = None, tema: str | None = None, ambito: str | None = None) -> list[Hecho]:
        """Todo lo que ha valido en una casilla, del más viejo al más nuevo. Con `n`, la de ese hecho
        (o su cadena de sustituciones, si no tiene casilla)."""
        if n is not None:
            h = self.get(n)
            if h is None:
                return []
            if h.tema:
                return self._filas("ambito=? AND tema=?", (h.ambito, h.tema), orden="apuntado, n")
            cadena, vistos, pendientes = [], set(), [h.n]
            while pendientes:
                x = pendientes.pop()
                if x in vistos:
                    continue
                vistos.add(x)
                for f in self._filas("n=? OR sustituido_por=?", (x, x)):
                    cadena.append(f)
                    pendientes += [f.n] + ([f.sustituido_por] if f.sustituido_por else [])
            return sorted({f.n: f for f in cadena}.values(), key=lambda f: (f.apuntado, f.n))
        clave = clave_tema(tema)
        if not clave:
            return []
        return self._filas("ambito=? AND tema=?", (ambito_de(ambito), self._casilla(clave, ambito_de(ambito), crear=False)),
                           orden="apuntado, n")

    def al_momento(self, cuando: str, ambito: str | list[str] | None = None, segun: str = "mente") -> list[Hecho]:
        """Lo que valía en un momento. `segun="mente"`: lo que la mente daba por cierto entonces (lo
        olvidado no está: olvidar es total). `segun="mundo"`: lo que valía entonces según las fechas
        de los propios hechos."""
        t = _fecha(cuando)
        if t is None:
            return []
        a, b = ("apuntado", "caducado") if segun == "mente" else ("desde", "hasta")
        where, args = f"{a} <= ? AND ({b} IS NULL OR {b} > ?)", (t, t)
        amb = self._ambitos(ambito, True)
        if amb is not None:
            where += f" AND ambito IN ({','.join('?' * len(amb))})"
            args += tuple(amb)
        return self._filas(where, args, orden="n DESC")

    def choques(self, ambito: str | list[str] | None = None) -> list[tuple[Hecho, Hecho]]:
        """Lo que está por aclarar: dos hechos vigentes que pueden decir lo contrario."""
        vivos = {h.n: h for h in self.vigentes(ambito)}
        return [(h, vivos[h.choca_con]) for h in vivos.values() if h.choca_con in vivos]

    # ── escribir ────────────────────────────────────────────────────────────────────────────────
    def _vector_tema(self, clave: str, guardar: bool = True) -> np.ndarray:
        r = self.db.execute("SELECT vec FROM temas WHERE clave=?", (clave,)).fetchone()
        if r:
            return np.frombuffer(r[0], dtype=np.float32)
        v = self.hippo.lens.encode([clave])[0].astype(np.float32)
        if guardar:
            self.db.execute("INSERT OR REPLACE INTO temas VALUES (?,?)", (clave, v.tobytes()))
        return v

    def _casilla(self, clave: str, ambito: str, crear: bool = True) -> str:
        """La casilla de verdad para un tema dicho: la misma si ya existe en ese ámbito, o la más parecida
        por sentido («gestor de paquetes» y «gestor de paquetes del proyecto» son la misma)."""
        alias = self.db.execute("SELECT es FROM alias_tema WHERE clave=?", (clave,)).fetchone()
        if alias:                        # la persona ya dijo que ese nombre es esta casilla
            return alias[0]
        existentes = [r[0] for r in self.db.execute(
            "SELECT DISTINCT tema FROM hechos WHERE ambito=? AND tema IS NOT NULL", (ambito,))]
        if clave in existentes or not existentes:
            return clave
        try:
            v = self._vector_tema(clave, guardar=crear)
            mejor, sim = clave, self.sim_tema
            for e in existentes:
                s = float(v @ self._vector_tema(e, guardar=crear))
                if s >= sim:
                    mejor, sim = e, s
            return mejor
        except Exception:      # sin lente que codifique, la casilla es la dicha: nunca se adivina
            return clave

    def _es_la_misma_casilla(self, otro: str, casilla: str) -> None:
        """La persona eligió entre dos hechos de casillas con nombre distinto: son la misma, y se recuerda."""
        if not otro or not casilla or otro == casilla:
            return
        self.db.execute("INSERT OR REPLACE INTO alias_tema VALUES (?,?)", (otro, casilla))
        self.db.execute("UPDATE alias_tema SET es=? WHERE es=?", (casilla, otro))
        self.db.execute("DELETE FROM alias_tema WHERE clave=es")

    def _inserta(self, evento: str, ambito: str, tema: str | None, tema_dicho: str | None, desde: str, ahora: str,
                 fuente: str, confianza: float, vence: str | None = None) -> int:
        tarea, motor = de_tarea(fuente)
        cur = self.db.execute(
            "INSERT INTO hechos(evento, ambito, tema, tema_dicho, desde, apuntado, fuente, tarea, motor, confianza, ultima, vence) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            (evento, ambito, tema, tema_dicho, desde, ahora, fuente, tarea, motor, float(confianza), ahora, vence))
        return int(cur.lastrowid)

    def _cierra(self, viejo: Hecho, por: int | None, hasta: str, ahora: str) -> None:
        """Deja de valer: con su fecha y quién lo sustituyó. Su recuerdo sale del recall si nadie más lo usa."""
        self.db.execute("UPDATE hechos SET hasta=?, caducado=?, sustituido_por=?, choca_con=NULL WHERE n=?",
                        (max(hasta, viejo.desde), ahora, por, viejo.n))
        # quien chocaba con el viejo sigue sin aclarar: ahora choca con quien lo sustituyó (el aviso no se pierde)
        self.db.execute("UPDATE hechos SET choca_con=? WHERE choca_con=? AND n<>?", (por, viejo.n, por if por is not None else -1))
        self.db.execute("UPDATE hechos SET choca_con=NULL WHERE choca_con=?", (viejo.n,))
        sigue = self.db.execute("SELECT 1 FROM hechos WHERE evento=? AND hasta IS NULL", (viejo.evento,)).fetchone()
        if not sigue:
            self.hippo.obsoleta([viejo.evento])

    def _parecido(self, evento: str, ambito: str, excluir: int) -> Hecho | None:
        """El hecho vigente del mismo ámbito que más se parece a este, si se parece tanto que puede contradecirlo."""
        try:
            v = self.hippo.vector(evento)
        except Exception:
            return None
        mejor, sim = None, self.sim_choque
        for h in self._filas("hasta IS NULL AND ambito=? AND n<>? AND evento<>?", (ambito, excluir, evento)):
            if self.hippo.estado(h.evento) != 0:
                continue
            s = float(v @ self.hippo.vector(h.evento))
            if s >= sim:
                mejor, sim = h, s
        return mejor

    def apunta(self, evento: str, *, tema: str | None = None, ambito: str | None = TU, fuente: str = TU,
               confianza: float = TRUST["user"], desde: str | None = None, vence: str | None = None) -> dict:
        """Hace de un recuerdo ya guardado un hecho. Devuelve qué pasó:

        - `confirmado`: ya valía lo mismo (se cuenta una confirmación más);
        - `nuevo`: casilla libre;
        - `sustituye`: había otro en su casilla; el viejo queda en la historia (`antes`);
        - `por-aclarar`: choca con otro y no se decide solo (sin casilla, o una IA contra lo que dijiste tú);
        - `olvidado`: ese recuerdo se olvidó: no vuelve por la puerta de atrás.

        `vence` es hasta cuándo vale, si quien escribe lo sabe (una fecha, o fecha y hora). Si no, se lee de la frase
        («mañana», «hasta el viernes»…: daimon/tiempo.py), contando desde que se dijo; y si no dice nada, vale hasta
        que algo lo sustituya. Si ya vale y se vuelve a decir, vale hasta la más lejana de las dos."""
        if self.hippo.estado(evento) in (None, 1):
            return {"estado": "olvidado"}
        ambito = ambito_de(ambito)
        ahora = _ahora()
        desde = _fecha(desde) or ahora
        fin = self.vence_de(self.hippo.texto(evento) or "", desde, vence)
        caduca = fin.cuando.isoformat() if fin else None
        dicho = " ".join(str(tema or "").split())[:80] or None
        clave = clave_tema(dicho)
        clave = self._casilla(clave, ambito) if clave else None

        mismo = self._filas("hasta IS NULL AND ambito=? AND evento=?", (ambito, evento))
        if mismo and mismo[0].vence:
            # dicho otra vez: vale hasta la fecha más lejana de las dos
            caduca = max(mismo[0].vence, caduca) if caduca else mismo[0].vence
        if mismo and not (clave and mismo[0].tema != clave):
            h = mismo[0]
            self.db.execute("UPDATE hechos SET confirmaciones=confirmaciones+1, ultima=?, "
                            "tema=COALESCE(tema, ?), tema_dicho=COALESCE(tema_dicho, ?), confianza=MAX(confianza, ?), "
                            "vence=? WHERE n=?",
                            (ahora, clave, dicho, float(confianza), caduca, h.n))
            self.db.commit()
            out = {"estado": "confirmado", "hecho": h.n, "tema": h.tema or clave}
            return {**out, "vence": caduca} if caduca else out

        if mismo:                            # la misma frase, ahora con su casilla (o con otra): se muda, no se duplica
            h = mismo[0]
            n, desde, confianza = h.n, h.desde, max(float(confianza), h.confianza)
            self.db.execute("UPDATE hechos SET tema=?, tema_dicho=?, choca_con=NULL, ultima=?, confianza=?, vence=? WHERE n=?",
                            (clave, dicho, ahora, confianza, caduca, n))
            self.db.execute("UPDATE hechos SET choca_con=NULL WHERE choca_con=?", (n,))
        else:
            self.hippo.revive([evento])      # vuelve a valer algo que había caducado: su recuerdo vuelve al recall
            n = self._inserta(evento, ambito, clave, dicho, desde, ahora, fuente, confianza, caduca)
        estado, antes, choca = "nuevo", [], None
        if clave:
            for v in self._filas("hasta IS NULL AND ambito=? AND tema=? AND n<>?", (ambito, clave, n)):
                if confianza + 1e-9 >= v.confianza:
                    self._cierra(v, n, desde, ahora)
                    estado = "sustituye"
                    antes.append(v.texto)
                else:
                    choca = v.n
        if estado == "nuevo" and choca is None:
            # sin casilla, o con una casilla que nadie ocupaba: si casi repite algo que ya vale (quizá es la misma
            # casilla dicha con otro nombre), no se decide solo. Parecerse no dice si es «lo mismo, que cambió» o
            # «otra cosa»: eso lo sabe quien escribe (se le dice) o la persona (elige, o dice que valen los dos).
            p = self._parecido(evento, ambito, n)
            choca = p.n if p else None
        rival = self.get(choca) if choca is not None else None
        if choca is not None:
            self.db.execute("UPDATE hechos SET choca_con=? WHERE n=?", (choca, n))
            estado = "por-aclarar"
        self.db.commit()
        if estado == "sustituye":
            self.home.reindexa()
        out = {"estado": estado, "hecho": n, "tema": clave}
        if caduca:
            out["vence"] = caduca
        if antes:
            out["antes"] = antes[0] if len(antes) == 1 else antes
        if choca is not None:
            out["choca_con"] = choca
            if rival is not None:
                out["choca_texto"] = rival.texto
                if rival.tema:
                    out["choca_tema"] = rival.tema_dicho or rival.tema
        return out

    def elige(self, n: int) -> dict:
        """«Esto es lo que vale»: lo decide la persona. Si el hecho es historia, vuelve a valer (otro tramo, la
        historia no se reescribe); los que chocaban con él o ocupaban su casilla dejan de valer."""
        h = self.get(n)
        if h is None or self.hippo.estado(h.evento) in (None, 1):
            return {"estado": "olvidado"}
        ahora = _ahora()
        if h.vigente:
            gana = h.n
            self.db.execute("UPDATE hechos SET confianza=MAX(confianza, ?), confirmaciones=confirmaciones+1, ultima=?, "
                            "choca_con=NULL WHERE n=?", (TRUST["user"], ahora, gana))
        else:
            self.hippo.revive([h.evento])
            gana = self._inserta(h.evento, h.ambito, h.tema, h.tema_dicho, ahora, ahora, TU, TRUST["user"])
        rivales = {v.n: v for v in self._filas("hasta IS NULL AND n<>? AND (choca_con=? OR n=?)",
                                               (gana, gana, h.choca_con or -1))}
        sucesor = h.sustituido_por            # si era historia, quien lo sustituyó (y quien a ese) deja de valer
        while sucesor and not h.vigente:
            s = self.get(sucesor)
            if s is None:
                break
            if s.vigente and s.n != gana:
                rivales[s.n] = s
            sucesor = s.sustituido_por
        if h.tema:
            rivales.update({v.n: v for v in self._filas("hasta IS NULL AND ambito=? AND tema=? AND n<>?",
                                                        (h.ambito, h.tema, gana))})
        casilla = h.tema
        for v in rivales.values():           # elegir entre dos nombres de casilla enseña que son la misma
            if v.tema and not casilla:
                casilla = v.tema             # el elegido no tenía casilla: ocupa la del que retira
                self.db.execute("UPDATE hechos SET tema=?, tema_dicho=? WHERE n=?", (v.tema, v.tema_dicho, gana))
            elif v.tema and v.tema != casilla:
                self._es_la_misma_casilla(v.tema, casilla)
        for v in rivales.values():
            if v.evento != h.evento:
                self._cierra(v, gana, ahora, ahora)
            else:
                self.db.execute("UPDATE hechos SET hasta=?, caducado=?, sustituido_por=? WHERE n=?", (ahora, ahora, gana, v.n))
        self.db.commit()
        self.home.reindexa()
        return {"estado": "vale", "hecho": gana, "retirados": sorted(rivales)}

    def valen_los_dos(self, n: int) -> bool:
        """«No chocan: son cosas distintas». Se quita el aviso y los dos siguen valiendo, cada uno en su casilla."""
        cur = self.db.execute("UPDATE hechos SET choca_con=NULL WHERE hasta IS NULL AND (n=? OR choca_con=?) "
                              "AND (choca_con IS NOT NULL)", (int(n), int(n)))
        self.db.commit()
        return cur.rowcount > 0

    def fija(self, n: int, fijado: bool = True) -> bool:
        """Fijado: siempre en el núcleo, pase lo que pase con su peso."""
        cur = self.db.execute("UPDATE hechos SET fijado=? WHERE n=? AND hasta IS NULL", (1 if fijado else 0, int(n)))
        self.db.commit()
        return cur.rowcount > 0

    def al_olvidar(self, ids: list[str]) -> list[int]:
        """Después de olvidar recuerdos: sus hechos desaparecen (olvidar es total) y, si alguno había sustituido
        a otro que nadie más ocupa, el sustituido vuelve a valer. Devuelve los hechos que vuelven."""
        ids = list(ids)
        if not ids:
            return []
        marcas = ",".join("?" * len(ids))
        borrados = [r[0] for r in self.db.execute(f"SELECT n FROM hechos WHERE evento IN ({marcas})", ids)]
        if not borrados:
            return []
        bm = ",".join("?" * len(borrados))
        self.db.execute(f"DELETE FROM hechos WHERE n IN ({bm})", borrados)
        self._sin_casillas_huerfanas()
        self.db.execute(f"UPDATE hechos SET choca_con=NULL WHERE choca_con IN ({bm})", borrados)
        vuelven = []
        for v in self._filas(f"sustituido_por IN ({bm})", tuple(borrados), orden="n DESC"):
            ocupado = v.tema and self.db.execute(
                "SELECT 1 FROM hechos WHERE hasta IS NULL AND ambito=? AND tema=?", (v.ambito, v.tema)).fetchone()
            if ocupado or self.hippo.estado(v.evento) == 1:
                self.db.execute("UPDATE hechos SET sustituido_por=NULL WHERE n=?", (v.n,))
                continue
            self.db.execute("UPDATE hechos SET hasta=NULL, caducado=NULL, sustituido_por=NULL WHERE n=?", (v.n,))
            self.hippo.revive([v.evento])
            vuelven.append(v.n)
        self.db.commit()
        return vuelven

    def _sin_casillas_huerfanas(self) -> None:
        """El nombre de una casilla también es de la persona («mi tratamiento»): cuando ya no queda ningún hecho que
        lo use, ni siquiera en la historia, se van su nombre, su vector y los alias que apuntaban a ella."""
        usados: set[str] = set()
        for tema, dicho in self.db.execute("SELECT tema, tema_dicho FROM hechos WHERE tema IS NOT NULL OR tema_dicho IS NOT NULL"):
            usados.update(x for x in (tema, clave_tema(dicho) if dicho else None) if x)
        self.db.executemany("DELETE FROM alias_tema WHERE clave=?", [
            (c,) for c, es in self.db.execute("SELECT clave, es FROM alias_tema").fetchall() if es not in usados])
        self.db.executemany("DELETE FROM temas WHERE clave=?", [
            (c,) for (c,) in self.db.execute("SELECT clave FROM temas").fetchall() if c not in usados])

    def veredictos(self, veredictos: list[dict]) -> int:
        """Lo que aprendió cada tarea pesa según cómo acabó: te la quedaste, la descartaste o deshiciste lo
        aplicado (eso retira el veredicto). Manda el último de cada tarea. Devuelve cuántos hechos cambiaron."""
        ultimo: dict[str, str] = {}
        for v in veredictos or []:
            if not isinstance(v, dict) or not v.get("tarea"):
                continue
            ultimo[str(v["tarea"])] = ("retirado" if v.get("retirado") else
                                       "te-lo-quedaste" if v.get("exito") else "descartada")
        cambiados = 0
        for tarea, ver in ultimo.items():
            for h in self._filas("tarea=?", (tarea,)):
                if h.veredicto == ver or (h.veredicto is None and ver == "retirado"):
                    continue
                conf = CONFIANZA_VEREDICTO.get(ver, TRUST["ai"])
                self.db.execute("UPDATE hechos SET veredicto=?, confianza=? WHERE n=?",
                                (None if ver == "retirado" else ver, conf, h.n))
                self.hippo.confianza(h.evento, conf)
                cambiados += 1
        self.db.commit()
        return cambiados

    def nota_para(self, carpeta: str | list[str] | None = None):
        """La apostilla de un recuerdo cuando entra en un contexto: si es un hecho que vale solo en OTRO proyecto,
        lo dice («de tienda»). Lo aprendido en un sitio puede servir en otro, pero la IA tiene que saber de dónde es.
        Y si vale aquí pero choca con otro y nadie ha dicho cuál vale, también lo dice («por aclarar»)."""
        aqui = set(self._ambitos(carpeta or TU, True) or [TU])
        de: dict[str, str] = {}
        propios: set[str] = set()
        self.caduca()
        filas = self.db.execute("SELECT n, evento, ambito, choca_con, vence FROM hechos WHERE hasta IS NULL").fetchall()
        de_n = {n: evento for n, evento, _a, _c, _v in filas}
        dudosos: set[str] = set()            # lo que vale aquí pero está por aclarar: el aviso viaja con la frase
        hasta: dict[str, str] = {}           # lo que vale con fecha: la IA sabe hasta cuándo («mañana» ya no es mañana)
        tz = self.zona()
        for n, evento, ambito, choca, vence in filas:
            if ambito in aqui:
                propios.add(evento)
                if choca is not None and choca in de_n:
                    dudosos.update((evento, de_n[choca]))
                if vence:
                    hasta[evento] = f"vale hasta el {dia_corto(vence, tz)}"
            else:
                de[evento] = ambito

        def nota(e) -> str:
            if e.id in de and e.id not in propios:
                return f"de {nombre_ambito(de[e.id])}"
            return ", ".join(x for x in ("por aclarar" if e.id in dudosos else "", hasta.get(e.id, "")) if x)
        return nota

    def contexto(self, consulta: str, presupuesto: int, carpeta: str | None = None, motor: str | None = None,
                 con_nucleo: bool = True, tarea: str | None = None) -> tuple[dict, str, int, list[str]]:
        """Lo que recibe una IA antes de trabajar: primero lo que vale hoy (de ti y de este proyecto; pocas líneas,
        de este mismo presupuesto y nunca más de un cuarto), luego cómo acabaron las tareas parecidas (episodios.py:
        nunca más de un quinto) y después lo que la mente recuerda de la consulta, sin repetir lo anterior.
        Devuelve (núcleo, contexto, fichas del contexto, ids del contexto); si hay tareas parecidas, el núcleo las
        trae en `parecidas` (`{texto, ids, tokens, tareas}`). `tarea` es la que pregunta: no se cuenta a sí misma."""
        vacio = {"texto": "", "ids": [], "tokens": 0, "hechos": 0}
        nucleo = vacio
        parecidas = None
        notas = [self.nota_para(carpeta)]
        episodios = getattr(self.home, "episodios", None)
        if episodios is not None:
            notas.append(episodios.nota_para(carpeta))
        if con_nucleo:
            tope = min(350, presupuesto // 4) if presupuesto > 0 else 350
            if tope >= 40:
                nucleo = self.nucleo(carpeta, tope)
            if episodios is not None:
                from .episodios import TOPE_BLOQUE
                parecidas = episodios.bloque(consulta, carpeta, min(TOPE_BLOQUE, presupuesto // 5) if presupuesto > 0
                                             else TOPE_BLOQUE, menos=tarea)
        fuera = set(nucleo["ids"])
        resto = presupuesto - nucleo["tokens"] if presupuesto > 0 else presupuesto
        if parecidas and parecidas["texto"]:
            nucleo = {**nucleo, "parecidas": parecidas}
            fuera |= set(parecidas["ids"])
            resto = resto - parecidas["tokens"] if presupuesto > 0 else resto
        texto, usados, ids = self.home.thalamus.compose(
            consulta, resto, motor=motor, fuera=fuera, nota=lambda e: next((n for n in (f(e) for f in notas) if n), ""))
        return nucleo, texto, usados, ids

    # ── el núcleo ──────────────────────────────────────────────────────────────────────────────
    def peso(self, h: Hecho, ahora: datetime | None = None) -> float:
        ahora = ahora or datetime.now(timezone.utc)
        fresco = math.exp(-_dias(h.ultima or h.apuntado, ahora) / VIDA_DIAS)
        return (h.confianza * PESO_VEREDICTO.get(h.veredicto or "", 1.0)
                * (1 + 0.5 * math.log1p(h.confirmaciones)) * (0.5 + 0.5 * fresco))

    def nucleo(self, carpeta: str | None = None, presupuesto: int = 350, excluir: set[str] | None = None) -> dict:
        """Lo que toda IA debería saber antes de empezar, en pocas líneas: lo tuyo y lo de este proyecto, lo
        más firme primero (fijado, dicho por ti, confirmado, de tareas que te quedaste), y lo que está por aclarar.

        Es el «bloque de memoria» de Letta, con dos diferencias: no lo reescribe un modelo en cada turno (se
        calcula de los hechos, gratis) y sirve igual a cualquier IA, de cualquier proveedor."""
        from .tokens import count

        ambito = ambito_de(carpeta)
        ahora = datetime.now(timezone.utc)
        tz = self.zona()
        vivos = self.vigentes(ambito)
        por_aclarar = self.choques(ambito)
        en_choque = {h.n for par in por_aclarar for h in par}
        fuera = excluir or set()             # lo que ya va en el contexto de la tarea no se paga dos veces
        orden = sorted((h for h in vivos if h.n not in en_choque and h.evento not in fuera),
                       key=lambda h: (-h.fijado, -self.peso(h, ahora), -h.n))
        cabecera = "[lo que sé hoy] Lo que vale ahora. Si algo cambió, guárdalo con `remember` y su `tema`: la mente recuerda lo de antes."
        presupuesto = max(int(presupuesto), 0)
        lineas: dict[str, list[str]] = {}
        ids: list[str] = []
        usados = count(cabecera)

        def linea(h: Hecho) -> str:
            t = " ".join(h.texto.split())
            t = (t[:200] + "…") if len(t) > 200 else t
            marca = " (te lo quedaste)" if h.veredicto == "te-lo-quedaste" else ""
            if h.vence:
                marca += f" (hasta el {dia_corto(h.vence, tz)})"
            return f"- {h.tema_dicho + ': ' if h.tema_dicho else ''}{t}{marca}"

        for h in orden:
            l = linea(h)
            titulo = "De ti:" if h.ambito == TU else f"De {nombre_ambito(h.ambito)}:"
            coste = count(l) + (count(titulo) if titulo not in lineas else 0)
            if usados + coste > presupuesto and not h.fijado:
                continue
            lineas.setdefault(titulo, []).append(l)
            ids.append(h.evento)
            usados += coste
        aclarar = ""
        if por_aclarar:
            a, b = por_aclarar[0]
            nuevo, viejo = (a, b) if a.n > b.n else (b, a)
            aclarar = f"Por aclarar: «{' '.join(nuevo.texto.split())[:120]}» choca con «{' '.join(viejo.texto.split())[:120]}». Si sabes cuál vale, pregúntalo."
            if usados + count(aclarar) > presupuesto:
                aclarar = ""
        if not lineas and not aclarar:
            return {"texto": "", "ids": [], "tokens": 0, "hechos": 0}
        cuerpo = [cabecera] + [f"{t}\n" + "\n".join(ls) for t, ls in lineas.items()] + ([aclarar] if aclarar else [])
        texto = "\n".join(cuerpo)
        return {"texto": texto, "ids": ids, "tokens": count(texto), "hechos": len(ids),
                "por_aclarar": len(por_aclarar)}
