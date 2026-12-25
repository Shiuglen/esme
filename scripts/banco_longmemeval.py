#!/usr/bin/env python3
"""LongMemEval con la mente de Esme: entre unas 50 conversaciones de una persona, ¿encuentra lo que hace falta?

LongMemEval (Wu et al., ICLR 2025, https://github.com/xiaowu0162/LongMemEval) es la vara pública de las memorias de
agentes. supermemory publica en su README (14-nov-2026) un **95 % de Recall@15**, con unas 720 fichas de contexto y por
categorías: actualizaciones 99 %, lo que dijo el asistente 100 %, lo que dijo el usuario 97 %, varias sesiones 93 %,
razonamiento temporal 91 % y preferencias 90 %. No dice si es por turno o por sesión: aquí se dan los dos.

Se mide lo mismo que la parte de recuperación del banco oficial (`src/retrieval/run_retrieval.py` y `eval_utils.py`),
reescrito aquí sin copiar su código:

- **Por turno:** cada mensaje del usuario es un recuerdo, con el id oficial (`<sesión>_<n>`). Un turno de una sesión
  con la respuesta que no la lleva cambia «answer» por «noans». Acierta@k si entre los k primeros hay alguno con la
  respuesta (`recall_any`); `recall_all`, si están todos; y `ndcg_any`.
- **Por sesión:** el mismo orden pasado a sesiones, alargando k hasta tener k sesiones distintas (`turn2session`).
- k = 1, 3, 5, 10, 15, 30 y 50. Se saltan las preguntas de abstención (`_abs`) y las que no tienen la respuesta en
  ningún mensaje del usuario, como el oficial: así quedan fuera las de «lo que dijo el asistente».
- `--turnos todos` mete también lo que dijo el asistente (como hace quien guarda la conversación entera). Entonces
  sí cuentan esas preguntas, y es lo que hay que comparar con el 100 % de supermemory en esa categoría.

Además de las medidas oficiales, lo que de verdad le llega a la IA: `entra@720` es si la respuesta cabe en el bloque
que Esme compone con 720 fichas (lo que dice usar supermemory), y `entra@2400`/`entra@4000`, con los presupuestos de
la app (Rápido y por defecto).

Las fechas se corren para que la pregunta se haga hoy: una sesión de 3 días antes de la pregunta queda a 3 días de
ahora. Sin eso, todo tendría más de tres años y la recencia de la mente no diría nada.

Cada pregunta tiene su propia mente, con sus conversaciones y nada más. El orden es el de la mente de verdad
(`thalamus.rank`: vectores, léxico y los demás rasgos), y también el de solo vectores (`hippo.recall`) para ver qué
añade el resto. `--lente real` usa la lente configurada (EmbeddingGemma) y guarda los vectores en `--cache`, porque
muchas conversaciones se repiten entre preguntas. `--lente hash` sirve para probar el banco, no para medir.

    uv run python scripts/banco_longmemeval.py --datos longmemeval_s_cleaned.json --lente real [--muestra 100]
        [--cache ~/.cache/esme-lme] [--json salida.json]

Los datos se bajan de https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned (no van en el repositorio).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import sqlite3
import sys
import tempfile
import time
from collections import defaultdict
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from daimon.home import Home  # noqa: E402
from daimon.immune import TRUST  # noqa: E402
from daimon.ingest import Event  # noqa: E402

KS = [1, 3, 5, 10, 15, 30, 50]
SUPERMEMORY = {"todas": 0.95, "knowledge-update": 0.99, "single-session-assistant": 1.00,
               "single-session-user": 0.97, "multi-session": 0.93, "temporal-reasoning": 0.91,
               "single-session-preference": 0.90}


# ── las medidas, como el banco oficial ──────────────────────────────────────────────────────────
def _dcg(rel: list[int], k: int) -> float:
    r = np.asarray(rel[:k], dtype=float)
    return float(r[0] + np.sum(r[1:] / np.log2(np.arange(2, r.size + 1)))) if r.size else 0.0


def medidas(orden: list[str], correctos: set[str], ids: list[str], k: int) -> tuple[float, float, float]:
    """(recall_any, recall_all, ndcg_any) de los k primeros de `orden` (ids), sobre todo el corpus `ids`."""
    arriba = set(orden[:k])
    any_ = float(any(c in arriba for c in correctos))
    all_ = float(all(c in arriba for c in correctos))
    ideal = _dcg(sorted((1 if i in correctos else 0 for i in ids), reverse=True), k)
    real = _dcg([1 if i in correctos else 0 for i in orden[:k]], k)
    return any_, all_, (real / ideal if ideal else 0.0)


def _sesion(cid: str) -> str:
    return "_".join(cid.split("_")[:-1])


def medidas_sesion(orden: list[str], correctos: set[str], ids: list[str], k: int) -> tuple[float, float, float]:
    """Lo mismo, pasado a sesiones: k se alarga hasta que entren k sesiones distintas (turn2session del oficial)."""
    orden_s, ids_s = [_sesion(x) for x in orden], [_sesion(x) for x in ids]
    corr_s = {_sesion(x) for x in correctos}
    ek = k
    while ek <= len(orden_s) and len(set(orden_s[:ek])) < k:
        ek += 1
    return medidas(orden_s, corr_s, ids_s, ek)


# ── el corpus de una pregunta ─────────────────────────────────────────────────────────────────
def _fecha(t: str) -> datetime | None:
    """«2023/05/20 (Sat) 02:21» → datetime en UTC, o None si no se entiende."""
    try:
        return datetime.strptime(t.split(" (")[0] + " " + t.split(") ")[-1], "%Y/%m/%d %H:%M").replace(tzinfo=timezone.utc)
    except (ValueError, IndexError):
        return None


def _roles(turnos: str) -> tuple[str, ...]:
    return ("user", "assistant") if turnos == "todos" else ("user",)


def corpus(entrada: dict, granularidad: str = "turn", turnos: str = "usuario",
           ahora: datetime | None = None) -> tuple[list[str], list[str], list[str], list[str]]:
    """(ids, textos, fechas, roles) como los arma el oficial. Las fechas, corridas para que la pregunta sea `ahora`."""
    roles = _roles(turnos)
    ahora = ahora or datetime.now(timezone.utc)
    pregunta_t = _fecha(entrada.get("question_date", ""))
    ids, textos, fechas, quien = [], [], [], []
    for sid, sesion, fecha in zip(entrada["haystack_session_ids"], entrada["haystack_sessions"], entrada["haystack_dates"]):
        t = _fecha(fecha)
        ts = (ahora - (pregunta_t - t) if (t and pregunta_t) else ahora).isoformat()
        if granularidad == "session":
            texto = " ".join(x["content"] for x in sesion if x["role"] in roles)
            con = any(x.get("has_answer") for x in sesion if x["role"] in roles)
            ids.append(sid if ("answer" not in sid or con) else sid.replace("answer", "noans"))
            textos.append(texto)
            fechas.append(ts)
            quien.append("user")
            continue
        for i, x in enumerate(sesion):
            if x["role"] not in roles:
                continue
            cid = f"{sid}_{i + 1}"
            if "answer" in sid and not x.get("has_answer"):
                cid = cid.replace("answer", "noans")
            ids.append(cid)
            textos.append(x["content"])
            fechas.append(ts)
            quien.append(x["role"])
    return ids, textos, fechas, quien


def tiene_objetivo(entrada: dict, turnos: str = "usuario") -> bool:
    """Como el oficial: sin un mensaje (de los que se guardan) que lleve la respuesta, la pregunta no se cuenta."""
    roles = _roles(turnos)
    return any(x.get("has_answer") for s in entrada["haystack_sessions"] for x in s if x["role"] in roles)


# ── la lente, con memoria de lo ya codificado ──────────────────────────────────────────────────
class LenteGuardada:
    """Envuelve un codificador: lo ya codificado (mismo texto) sale de un SQLite, y solo lo nuevo se calcula."""

    def __init__(self, enc, dim: int, ruta: Path | None):
        self.enc, self.dim, self.nuevos, self.vistos = enc, dim, 0, 0
        self.db = None
        if ruta:
            ruta.mkdir(parents=True, exist_ok=True)
            self.db = sqlite3.connect(ruta / "vectores.sqlite")
            self.db.execute("CREATE TABLE IF NOT EXISTS v(h TEXT PRIMARY KEY, x BLOB)")
        self.mem: dict[str, np.ndarray] = {}

    def __call__(self, textos: list[str]) -> np.ndarray:
        hs = [hashlib.sha1(t.encode("utf-8", "replace")).hexdigest() for t in textos]
        faltan = []
        for h, t in zip(hs, textos):
            if h in self.mem:
                continue
            r = self.db.execute("SELECT x FROM v WHERE h=?", (h,)).fetchone() if self.db else None
            if r:
                self.mem[h] = np.frombuffer(r[0], dtype=np.float32)
            elif h not in {x for x, _ in faltan}:
                faltan.append((h, t))
        for i in range(0, len(faltan), 32):
            trozo = faltan[i:i + 32]
            xs = np.asarray(self.enc([t for _, t in trozo]), dtype=np.float32)
            for (h, _), x in zip(trozo, xs):
                self.mem[h] = x
                if self.db:
                    self.db.execute("INSERT OR REPLACE INTO v VALUES (?,?)", (h, x.tobytes()))
            if self.db:
                self.db.commit()
        self.nuevos += len(faltan)
        self.vistos += len(textos) - len(faltan)
        return np.stack([self.mem[h] for h in hs]) if hs else np.zeros((0, self.dim), dtype=np.float32)


def lente(tipo: str, cache: Path | None):
    if tipo == "hash":
        from tests.fakes import fake_encoder
        enc, dim = fake_encoder(256)
    else:
        from daimon.home import encoder_from_config
        enc, dim = encoder_from_config({})
    return LenteGuardada(enc, dim, cache)


# ── correr ────────────────────────────────────────────────────────────────────────────────────
def muestra(datos: list[dict], n: int | None, semilla: int = 7, turnos: str = "usuario") -> list[dict]:
    """Sin abstención ni preguntas sin objetivo; con `n`, una muestra con las proporciones de cada tipo (siempre la misma)."""
    datos = [d for d in datos if "_abs" not in d["question_id"] and tiene_objetivo(d, turnos)]
    if not n or n >= len(datos):
        return datos
    por_tipo: dict[str, list[dict]] = defaultdict(list)
    for d in datos:
        por_tipo[d["question_type"]].append(d)
    rng = random.Random(semilla)
    out = []
    for tipo, xs in sorted(por_tipo.items()):
        cuantas = max(1, round(n * len(xs) / len(datos)))
        out += rng.sample(xs, min(cuantas, len(xs)))
    return out


PRESUPUESTOS = [720, 2400, 4000]          # el de supermemory y los de la app (Rápido y por defecto)


def config_de(nombre: str) -> dict:
    """«app»: una mente nueva de la app (arranca con `serve`, sin config.json); «init»: la que crea `daimon init`."""
    if nombre == "app":
        return {}
    from daimon.cli import CONFIG_INIT
    return {k: v for k, v in CONFIG_INIT.items() if k != "encoder"}     # la lente la pone el banco


@contextmanager
def mente(entrada: dict, enc: LenteGuardada, granularidad: str = "turn", turnos: str = "usuario", config: str = "app"):
    """La mente de una pregunta: sus conversaciones y nada más. Da (home, ids, textos, correctos)."""
    ids, textos, fechas, quien = corpus(entrada, granularidad, turnos)
    with tempfile.TemporaryDirectory() as d:
        (Path(d) / "mente").mkdir()
        (Path(d) / "mente" / "config.json").write_text(json.dumps(config_de(config)), encoding="utf-8")
        home = Home(Path(d) / "mente", encoder=(enc, enc.dim))
        home.add([Event(i, t, "longmemeval", "user_msg" if q == "user" else "ai_msg", f,
                        TRUST["user"] if q == "user" else TRUST["ai"])
                  for i, t, f, q in zip(ids, textos, fechas, quien) if t.strip()])
        try:
            yield home, ids, textos, {i for i in ids if "answer" in i}
        finally:
            home.hippo.db.close()


def pregunta(entrada: dict, enc: LenteGuardada, granularidad: str = "turn", turnos: str = "usuario",
             config: str = "app") -> dict:
    from daimon.tokens import count
    entra: dict[str, float] = {}
    with mente(entrada, enc, granularidad, turnos, config) as (home, ids, textos, correctos):
        sesiones_ok = {_sesion(i) if granularidad == "turn" else i for i in correctos}
        # El oficial ordena todo el corpus; la mente mira hasta 120 candidatos. Detrás de los suyos va el resto en
        # el orden de los vectores, para que el paso a sesiones (que alarga k) no se quede sin lista.
        orden_v = [h.event.id for h in home.hippo.recall(entrada["question"], k=len(ids), hops=0)]
        orden = [e.id for e, _s, _x in home.thalamus.rank(entrada["question"], budget=0)]
        vistos = set(orden)
        orden += [i for i in orden_v if i not in vistos]
        textos_de = dict(zip(ids, textos))
        for b in PRESUPUESTOS:
            # Cuenta solo si el recuerdo entró entero: uno recortado («…») puede haber perdido justo la respuesta.
            texto, _usado, dentro = home.thalamus.compose(entrada["question"], b)
            enteros = [i for i in dentro if textos_de[i] in texto]
            entra[f"turno@{b}"] = float(any(i in correctos for i in enteros))
            entra[f"sesion@{b}"] = float(any((_sesion(i) if granularidad == "turn" else i) in sesiones_ok for i in enteros))
            entra[f"recortado@{b}"] = float(any(i in correctos for i in dentro) and not any(i in correctos for i in enteros))
    out = {"id": entrada["question_id"], "tipo": entrada["question_type"], "recuerdos": len(ids),
           "fichas@15": sum(count(textos_de[i]) for i in orden[:15]), "entra": entra, "brazos": {}}
    for brazo, o in (("esme", orden), ("vectores", orden_v)):
        m = {}
        for k in KS:
            if granularidad == "turn":
                m[f"turno_any@{k}"], m[f"turno_all@{k}"], m[f"turno_ndcg@{k}"] = medidas(o, correctos, ids, k)
                m[f"sesion_any@{k}"], m[f"sesion_all@{k}"], m[f"sesion_ndcg@{k}"] = medidas_sesion(o, correctos, ids, k)
            else:
                m[f"sesion_any@{k}"], m[f"sesion_all@{k}"], m[f"sesion_ndcg@{k}"] = medidas(o, correctos, ids, k)
        out["brazos"][brazo] = m
    return out


def resume(filas: list[dict]) -> dict:
    out: dict = {}
    grupos: dict[str, list[dict]] = defaultdict(list)
    for f in filas:
        grupos["todas"].append(f)
        grupos[f["tipo"]].append(f)
    for g, fs in grupos.items():
        out[g] = {"n": len(fs), "fichas@15": round(float(np.mean([f["fichas@15"] for f in fs])), 1),
                  "entra": {c: round(float(np.mean([f["entra"][c] for f in fs])), 4) for c in fs[0]["entra"]}}
        for brazo in fs[0]["brazos"]:
            claves = fs[0]["brazos"][brazo].keys()
            out[g][brazo] = {c: round(float(np.mean([f["brazos"][brazo][c] for f in fs])), 4) for c in claves}
    return out


def tabla(r: dict) -> str:
    res, granularidad = r["resumen"], r["granularidad"]
    nivel = "turno" if granularidad == "turn" else "sesion"
    lineas = [f"LongMemEval · {r['preguntas']} preguntas · lente {r['lente']} · por {granularidad} · mensajes de "
              f"{r['turnos']} · mente de {r.get('config', 'app')} · {r['segundos']:.0f} s · vectores nuevos {r['nuevos']}, reutilizados {r['reutilizados']}", "",
              "| Tipo | n | Esme @5 | Esme @10 | **Esme @15** | Solo vectores @15 | por sesión @15 | supermemory @15 | "
              "fichas en los 15 | entra en 720 | en 2.400 | en 4.000 |",
              "|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for g in ["todas"] + sorted(k for k in res if k != "todas"):
        x = res[g]
        e, v, en = x["esme"], x["vectores"], x["entra"]
        sm = SUPERMEMORY.get(g)
        lineas.append(f"| {g} | {x['n']} | {e[f'{nivel}_any@5']:.0%} | {e[f'{nivel}_any@10']:.0%} | "
                      f"**{e[f'{nivel}_any@15']:.0%}** | {v[f'{nivel}_any@15']:.0%} | {e['sesion_any@15']:.0%} | "
                      f"{f'{sm:.0%}' if sm else '—'} | {x['fichas@15']:.0f} | {en[f'{nivel}@720']:.0%} | "
                      f"{en[f'{nivel}@2400']:.0%} | {en[f'{nivel}@4000']:.0%} |")
    return "\n".join(lineas)


def corre(datos: list[dict], lente_: str = "hash", granularidad: str = "turn", cache: Path | None = None,
          progreso: bool = False, turnos: str = "usuario", config: str = "app") -> dict:
    enc = lente(lente_, cache)
    t0 = time.perf_counter()
    filas = []
    for i, e in enumerate(datos):
        filas.append(pregunta(e, enc, granularidad, turnos, config))
        if progreso and (i + 1) % 10 == 0:
            print(f"  {i + 1}/{len(datos)} · {time.perf_counter() - t0:.0f} s", file=sys.stderr, flush=True)
    return {"preguntas": len(filas), "lente": lente_, "granularidad": granularidad, "turnos": turnos, "config": config,
            "segundos": time.perf_counter() - t0, "nuevos": enc.nuevos, "reutilizados": enc.vistos,
            "resumen": resume(filas), "filas": filas}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--datos", type=Path, required=True)
    ap.add_argument("--lente", choices=["hash", "real"], default="real")
    ap.add_argument("--granularidad", choices=["turn", "session"], default="turn")
    ap.add_argument("--turnos", choices=["usuario", "todos"], default="usuario",
                    help="usuario: como el oficial; todos: también lo que dijo el asistente")
    ap.add_argument("--config", choices=["app", "init"], default="app",
                    help="app: como arranca una mente nueva de la app; init: como la crea «daimon init» (con los prefijos de la lente)")
    ap.add_argument("--muestra", type=int, default=None, help="cuántas preguntas, con las proporciones de cada tipo")
    ap.add_argument("--cache", type=Path, default=None, help="carpeta donde guardar los vectores ya calculados")
    ap.add_argument("--json", type=Path)
    a = ap.parse_args()
    datos = muestra(json.loads(a.datos.read_text(encoding="utf-8")), a.muestra, turnos=a.turnos)
    r = corre(datos, a.lente, a.granularidad, a.cache, progreso=True, turnos=a.turnos, config=a.config)
    print(tabla(r))
    if a.json:
        a.json.write_text(json.dumps(r, ensure_ascii=False, indent=1), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
