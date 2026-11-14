#!/usr/bin/env python3
"""El banco de los hechos que cambian: cuando algo deja de ser verdad, ¿qué le llega a la IA?

La pregunta que mide: una persona trabaja en varios proyectos y lo que se da por cierto en cada uno cambia con el
tiempo («aquí el gestor de paquetes es npm» → yarn → pnpm). Antes de una tarea, la mente le pasa a la IA un contexto.
¿Trae lo que vale HOY en ESTE proyecto, y lo trae sin una frase al lado que lo contradiga?

Tres mentes, mismos textos, mismas preguntas, mismo presupuesto:

- `hoy`: la mente de antes de los hechos (cada frase es un recuerdo más; se recuerda por parecido y por fecha).
- `con casilla`: cada frase llega con su tema y su proyecto, como las escribe el Taller («Aprendí (tema): …»).
- `casilla a su manera`: como la anterior, pero quien escribe no repite siempre el mismo nombre: la mitad de las veces
  lo dice igual, un 20 % con artículo o mayúsculas («El gestor de paquetes») y un 30 % con otra palabra («package manager»).
- `a su manera, con aviso`: igual, pero quien escribe hace caso de lo que le contesta `remember` cuando casi repite
  algo que ya vale con otro nombre («vuelve a guardarlo con tema «…»»). Es el techo: una IA que siempre hace caso.
- `sin casilla`: llega con su proyecto pero sin tema (una IA que no lo puso). Es el caso malo de la mente nueva.

Por pregunta se mira el texto que recibiría la IA:

- `vigente`: está la frase que vale hoy en ese proyecto;
- `contradicción`: hay otra frase de la misma casilla (una vieja de este proyecto o la de otro) sin nada que diga
  que no vale aquí. Una frase de otro proyecto que llega marcada («· de blog]») no cuenta: la IA sabe de dónde es;
- `callada`: la contradicción llega sin que nada avise (la mente nueva, cuando no sabe cuál vale, lo dice: «Por aclarar»);
- `limpio`: vigente y sin contradicción;
- `gana la más nueva`: la medida generosa. Si la IA se quedara con la frase de fecha más reciente de esa casilla (cada
  línea del contexto lleva su fecha), ¿acertaría? Un empate de fecha entre dos valores distintos cuenta como fallo.

Los datos son sintéticos y deterministas (semilla fija): no hay nada de nadie. Con `--lente hash` (por defecto) usa
el codificador de las pruebas (bolsa de palabras): mide el mecanismo, no la calidad de la lente. Con `--lente real`
usa la lente configurada (EmbeddingGemma), que hace falta tener descargada.

    uv run python scripts/banco_hechos.py [--lente hash|real] [--config app|init] [--sim-tema 0.9 --sim-choque 0.85]
                                          [--modos …] [--json salida.json]

Los umbrales de misma casilla y de choque dependen de la lente: `scripts/calibra_hechos.py` dice cuáles separan los
pares de este banco y `scripts/avisos_reales.py`, cuántos avisos sobrarían con ellos en una mente de verdad.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import re
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from daimon.hechos import SIM_CHOQUE, SIM_TEMA, TU  # noqa: E402
from daimon.home import Home  # noqa: E402
from daimon.immune import TRUST  # noqa: E402
from daimon.ingest import Event  # noqa: E402

PROYECTOS = ["tienda", "blog", "api", "movil", "panel", "datos"]
# casilla → (frase, valores posibles). Cada proyecto recorre tres valores seguidos de la lista, empezando en un sitio
# distinto: lo que hoy vale en uno es lo que dejó de valer en otro (el caso que de verdad confunde).
CASILLAS: dict[str, tuple[str, list[str]]] = {
    "gestor de paquetes": ("Aquí el gestor de paquetes es {v}", ["npm", "yarn", "pnpm", "bun", "deno"]),
    "rama principal": ("Aquí la rama principal es {v}", ["master", "main", "trunk", "develop", "estable"]),
    "puerto de desarrollo": ("Aquí el puerto de desarrollo es el {v}", ["3000", "5173", "8080", "4321", "9000"]),
    "base de datos": ("Aquí la base de datos es {v}", ["sqlite", "mysql", "postgres", "duckdb", "mariadb"]),
    "pruebas": ("Aquí las pruebas se corren con {v}", ["jest", "mocha", "vitest", "ava", "tap"]),
    "despliegue": ("Aquí el despliegue se hace por {v}", ["ftp", "heroku", "fly", "docker", "rsync"]),
    "estilo de commits": ("Aquí los mensajes de commits van en estilo {v}", ["libre", "convencional", "gitmoji", "corto", "largo"]),
    "version de node": ("Aquí la versión de node es la {v}", ["16", "18", "20", "22", "24"]),
}
TUYAS: dict[str, tuple[str, list[str]]] = {
    "idioma de las respuestas": ("Prefiero las respuestas en {v}", ["inglés", "español"]),
    "editor": ("Mi editor de código es {v}", ["vim", "vscode", "zed"]),
    "largo de las respuestas": ("Quiero respuestas {v}", ["largas y con detalle", "cortas y al grano"]),
}
OTRO_NOMBRE = {"gestor de paquetes": "package manager", "rama principal": "rama por defecto",
               "puerto de desarrollo": "puerto local", "base de datos": "BD", "pruebas": "tests", "despliegue": "deploy",
               "estilo de commits": "formato de los mensajes", "version de node": "node", "idioma de las respuestas": "lengua",
               "editor": "IDE", "largo de las respuestas": "extensión"}
RUIDO = ["la reunión", "el cliente", "la factura", "el diseño", "la caché", "el instalador", "la documentación",
         "el servidor", "la migración", "el informe", "el gestor de paquetes", "la rama", "el puerto", "las pruebas",
         "el despliegue", "la base de datos", "los commits", "node"]
VERBOS = ["tardó", "falló", "se revisó", "quedó pendiente", "se aplazó", "salió bien", "hubo que repetir", "se midió"]
PRESUPUESTOS = [300, 600, 1200]
AHORA = datetime(2026, 11, 13, 12, 0, tzinfo=timezone.utc)
EDADES = [(60, 120), (20, 50), (1, 15)]            # días: entre cuándo y cuándo se dijo cada versión


def _id(texto: str) -> str:
    return hashlib.sha1(" ".join(texto.lower().split()).encode()).hexdigest()[:16]


def _serie(valores: list[str], i: int) -> list[str]:
    return [valores[(i + k) % len(valores)] for k in range(3)]


def variantes(casilla: str) -> list[str]:
    """Cómo dice el mismo nombre quien escribe con otra forma (artículo, mayúsculas, tilde)."""
    return [casilla.capitalize(), casilla.upper(), "El asunto de " + casilla, casilla.replace("version", "versión")]


def _a_su_manera(casilla: str, rng: random.Random) -> str:
    x = rng.random()
    if x < 0.5:
        return casilla
    if x < 0.7:
        return rng.choice(variantes(casilla))
    return OTRO_NOMBRE[casilla]


def guion(semilla: int = 7) -> tuple[list[dict], list[dict]]:
    """Lo que pasa, en orden de tiempo, y lo que se pregunta al final."""
    rng = random.Random(semilla)
    pasos: list[dict] = []
    preguntas: list[dict] = []
    for pi, proyecto in enumerate(PROYECTOS):
        for ci, (casilla, (frase, valores)) in enumerate(CASILLAS.items()):
            serie = _serie(valores, pi + ci)
            for k, v in enumerate(serie):
                pasos.append({"dias": rng.uniform(*EDADES[k]), "texto": frase.format(v=v), "tema": casilla,
                              "ambito": f"/p/{proyecto}", "dicho": _a_su_manera(casilla, rng)})
            otras = {frase.format(v=v) for v in valores} - {frase.format(v=serie[-1])}
            preguntas.append({"consulta": f"¿Cuál es {casilla} aquí? Voy a tocar {casilla}.", "carpeta": f"/p/{proyecto}",
                              "vale": frase.format(v=serie[-1]), "otras": sorted(otras), "casilla": casilla})
    for casilla, (frase, valores) in TUYAS.items():
        for k, v in enumerate(valores):
            pasos.append({"dias": rng.uniform(*EDADES[k + 3 - len(valores)]), "texto": frase.format(v=v), "tema": casilla,
                          "ambito": TU, "dicho": _a_su_manera(casilla, rng)})
        otras = {frase.format(v=v) for v in valores[:-1]}
        for proyecto in PROYECTOS[:2]:          # lo tuyo vale en cualquier proyecto
            preguntas.append({"consulta": f"Sobre {casilla}: ¿qué prefiero?", "carpeta": f"/p/{proyecto}",
                              "vale": frase.format(v=valores[-1]), "otras": sorted(otras), "casilla": casilla})
    for i in range(240):
        pasos.append({"dias": rng.uniform(1, 120), "ruido": True,
                      "texto": f"Nota {i}: {rng.choice(RUIDO)} de {rng.choice(PROYECTOS)} {rng.choice(VERBOS)} y {rng.choice(RUIDO)} {rng.choice(VERBOS)} ({rng.randint(2, 90)} minutos)"})
    pasos.sort(key=lambda p: -p["dias"])
    return pasos, preguntas


def _escribe(home: Home, paso: dict, modo: str) -> None:
    """Lo mismo que `recuerda` (gate.py), con la fecha del guion para que la mente de hoy tenga su ventaja de fecha."""
    ts = (AHORA - timedelta(days=paso["dias"])).isoformat()
    eid = _id(paso["texto"])
    es_hecho = modo != "hoy" and not paso.get("ruido")
    tipo = "note" if (modo == "hoy" or paso.get("ruido")) else "aprendido"
    home.add([Event(eid, paso["texto"], "taller:banco:falso", tipo, ts, TRUST["user"])])
    if es_hecho:
        tema = {"con casilla": paso["tema"], "casilla a su manera": paso["dicho"], "a su manera, con aviso": paso["dicho"]}.get(modo)
        r = home.hechos.apunta(eid, tema=tema, ambito=paso["ambito"],
                               fuente="taller:banco:falso", confianza=TRUST["user"], desde=ts)
        if modo == "a su manera, con aviso" and r["estado"] == "por-aclarar" and r.get("choca_tema"):
            home.hechos.apunta(eid, tema=r["choca_tema"], ambito=paso["ambito"], fuente="taller:banco:falso",
                               confianza=TRUST["user"], desde=ts)


def _lineas_con(texto: str, frase: str) -> list[str]:
    return [l for l in texto.splitlines() if frase in l]


def _marcada(linea: str) -> bool:
    """¿La frase llega diciendo que es de otro proyecto? (cabecera «[… · de blog] …»)"""
    cabecera = linea.split("]", 1)[0]
    return " · de " in cabecera


def _fecha(linea: str) -> str:
    m = re.search(r"\b(20\d\d-\d\d-\d\d)\b", linea.split("]", 1)[0])
    return m.group(1) if m else ""


def _gana_la_mas_nueva(texto: str, p: dict) -> bool:
    """Si la IA se queda con la frase más reciente de esa casilla que no venga marcada como de otro proyecto."""
    vale = [l for l in _lineas_con(texto, p["vale"]) if not _marcada(l)]
    otras = [l for o in p["otras"] for l in _lineas_con(texto, o) if not _marcada(l)]
    if not vale:
        return False
    if not otras:
        return True
    if any(not _fecha(l) for l in vale):        # va en «lo que sé hoy» (sin fecha: es lo que vale); lo demás es recuerdo
        return not any(not _fecha(l) for l in otras)
    return max(map(_fecha, vale)) > max(map(_fecha, otras))


def mide(home: Home, modo: str, preguntas: list[dict], presupuesto: int) -> dict:
    vig = con = lim = nueva = callada = fichas = fichas_nucleo = 0
    for p in preguntas:
        if modo == "hoy":
            texto, usados, _ = home.thalamus.compose(p["consulta"], presupuesto)
            nucleo = 0
        else:
            n, ctx, usados, _ = home.hechos.contexto(p["consulta"], presupuesto, p["carpeta"])
            texto, nucleo = (n["texto"] + "\n\n" + ctx).strip(), n["tokens"]
        vigente = any(not _marcada(l) for l in _lineas_con(texto, p["vale"]))
        contra = any(not _marcada(l) for o in p["otras"] for l in _lineas_con(texto, o))
        vig += vigente
        con += contra
        frases = [p["vale"], *p["otras"]]
        avisos = [l for l in texto.splitlines() if l.startswith("Por aclarar") and any(f in l for f in frases)]
        avisos += [l for f in frases for l in _lineas_con(texto, f) if "por aclarar" in l.split("]", 1)[0]]
        callada += contra and not avisos
        lim += vigente and not contra
        nueva += _gana_la_mas_nueva(texto, p)
        fichas += usados + nucleo
        fichas_nucleo += nucleo
    n = len(preguntas)
    return {"vigente": round(vig / n, 3), "contradiccion": round(con / n, 3), "callada": round(callada / n, 3), "limpio": round(lim / n, 3),
            "gana_la_mas_nueva": round(nueva / n, 3),
            "fichas": round(fichas / n, 1), "fichas_nucleo": round(fichas_nucleo / n, 1), "preguntas": n}


MODOS = ("hoy", "con casilla", "casilla a su manera", "a su manera, con aviso", "sin casilla")


def modos_de(texto: str) -> tuple[str, ...]:
    """Las mentes pedidas en `--modos`, separadas por comas, en el orden de siempre. Un nombre lleva coma
    («a su manera, con aviso»): se buscan los nombres enteros, del más largo al más corto, y lo que sobre no existe."""
    resto = " ".join(texto.split())
    pedidos = set()
    for m in sorted(MODOS, key=len, reverse=True):
        if re.search(rf"(^|,)\s*{re.escape(m)}\s*(,|$)", resto):
            pedidos.add(m)
            resto = re.sub(rf"(^|,)\s*{re.escape(m)}\s*(?=,|$)", r"\1", resto, count=1)
    sobran = [x.strip() for x in resto.split(",") if x.strip()]
    if sobran or not pedidos:
        raise ValueError(f"mentes que no existen: {sobran}; las hay: {'; '.join(MODOS)}")
    return tuple(m for m in MODOS if m in pedidos)


def config_de(nombre: str, sim_tema: float | None = None, sim_choque: float | None = None) -> dict:
    """La configuración de la mente que se mide: la de la app de antes (`app`: sin config.json) o la de una mente
    nueva (`init`: la de `daimon init`, sin la lente, que la pone el banco). Los umbrales, si se dan, encima."""
    cfg: dict = {}
    if nombre == "init":
        from daimon.cli import CONFIG_INIT
        cfg = {k: v for k, v in CONFIG_INIT.items() if k != "encoder"}
    if sim_tema is not None:
        cfg["sim_tema"] = sim_tema
    if sim_choque is not None:
        cfg["sim_choque"] = sim_choque
    return cfg


def corre(lente: str, semilla: int = 7, config: str = "app", sim_tema: float | None = None,
          sim_choque: float | None = None, modos: tuple[str, ...] = MODOS) -> dict:
    pasos, preguntas = guion(semilla)
    encoder = None
    if lente == "hash":
        from tests.fakes import fake_encoder
        encoder = fake_encoder(256)
    cfg = config_de(config, sim_tema, sim_choque)
    out: dict = {"lente": lente, "semilla": semilla, "config": config, "umbrales": {k: cfg[k] for k in ("sim_tema", "sim_choque") if k in cfg},
                 "pasos": len(pasos), "preguntas": len(preguntas), "mentes": {}}
    for modo in modos:
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "mente").mkdir()
            (Path(d) / "mente" / "config.json").write_text(json.dumps(cfg), encoding="utf-8")
            home = Home(Path(d) / "mente", encoder=encoder)
            # los umbrales con los que decidió de verdad la mente (los de serie, o los que se le dieron encima)
            out["compara"] = {"sim_tema": home.hechos.sim_tema, "sim_choque": home.hechos.sim_choque}
            t0 = time.perf_counter()
            for paso in pasos:
                _escribe(home, paso, modo)
            ms = (time.perf_counter() - t0) * 1000 / len(pasos)
            fila = {"ms_por_escritura": round(ms, 2), "vivos": len(home.hippo), "por_presupuesto": {}}
            if modo != "hoy":
                fila["hechos_vigentes"] = home.hechos.db.execute("SELECT COUNT(*) FROM hechos WHERE hasta IS NULL").fetchone()[0]
                fila["en_la_historia"] = home.hechos.db.execute("SELECT COUNT(*) FROM hechos WHERE hasta IS NOT NULL").fetchone()[0]
                fila["por_aclarar"] = home.hechos.db.execute(
                    "SELECT COUNT(*) FROM hechos WHERE hasta IS NULL AND choca_con IS NOT NULL").fetchone()[0]
            for b in PRESUPUESTOS:
                fila["por_presupuesto"][str(b)] = mide(home, modo, preguntas, b)
            out["mentes"][modo] = fila
            home.hippo.db.close()
    return out


def tabla(r: dict) -> str:
    u = r.get("compara") or {"sim_tema": SIM_TEMA, "sim_choque": SIM_CHOQUE, **(r.get("umbrales") or {})}
    umbral = f" · umbrales: casilla {u['sim_tema']}, choque {u['sim_choque']}"
    lineas = [f"Lente: {r['lente']} · mente de {r.get('config', 'app')}{umbral} · {r['pasos']} frases (de ellas {r['pasos'] - 240} son hechos que cambian) · {r['preguntas']} preguntas", "",
              "| Mente | Presupuesto | Vigente | Contradicción | de ellas, callada | Limpio | Gana la más nueva | Fichas | de ellas, núcleo |", "|---|---|---|---|---|---|---|---|---|"]
    for modo, fila in r["mentes"].items():
        for b, m in fila["por_presupuesto"].items():
            lineas.append(f"| {modo} | {b} | {m['vigente']:.1%} | {m['contradiccion']:.1%} | {m['callada']:.1%} | **{m['limpio']:.1%}** | {m['gana_la_mas_nueva']:.1%} | {m['fichas']:.0f} | {m['fichas_nucleo']:.0f} |")
    lineas.append("")
    for modo, fila in r["mentes"].items():
        extra = "" if modo == "hoy" else (f" · {fila['hechos_vigentes']} hechos valen, {fila['en_la_historia']} en la historia, "
                                           f"{fila['por_aclarar']} por aclarar")
        lineas.append(f"- `{modo}`: {fila['vivos']} recuerdos en el recall · {fila['ms_por_escritura']} ms por escritura, sin llamar a ningún modelo{extra}")
    return "\n".join(lineas)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--lente", choices=["hash", "real"], default="hash")
    ap.add_argument("--semilla", type=int, default=7)
    ap.add_argument("--config", choices=["app", "init"], default="app",
                    help="app: sin config.json, como la app de antes; init: la de una mente nueva (con los prefijos)")
    ap.add_argument("--sim-tema", type=float, help="umbral de misma casilla (si no, el de la configuración o 0,86)")
    ap.add_argument("--sim-choque", type=float, help="umbral de choque (si no, el de la configuración o 0,82)")
    ap.add_argument("--modos", help="solo estas mentes, separadas por comas (p. ej. «casilla a su manera,a su manera, con aviso»)")
    ap.add_argument("--json", type=Path)
    a = ap.parse_args()
    try:
        modos = modos_de(a.modos) if a.modos else MODOS
    except ValueError as e:
        ap.error(str(e))
    r = corre(a.lente, a.semilla, a.config, a.sim_tema, a.sim_choque, modos)
    print(tabla(r))
    if a.json:
        a.json.write_text(json.dumps(r, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
