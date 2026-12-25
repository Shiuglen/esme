#!/usr/bin/env python3
"""El banco de las tareas parecidas: lo que corregiste una vez, ¿le llega a la IA la siguiente vez?

La pregunta que mide: una persona encarga tareas a varias IAs en varios proyectos. A veces se queda el resultado, a
veces lo descarta y a veces lo corrige con sus palabras («el icono va en build/icons, no en assets»). Semanas después
pide algo parecido, con otras palabras y quizá a otra IA. Antes de empezar, ¿le llega a esa IA lo que pasó?

Tres mentes, mismas tareas, mismas preguntas, mismo presupuesto:

- `antes`: la mente de antes de los episodios. Lo que decidías y corregías se quedaba en la app (el libro de
  resultados); la mente no lo sabía.
- `como un recuerdo más`: cada tarea terminada es un recuerdo («Tarea «…»: la descartaste. Le dijiste: «…»») que
  compite por parecido con todo lo demás, sin bloque propio.
- `con bloque`: la mente de ahora (daimon/episodios.py). Las tareas parecidas van en su bloque, «[tareas parecidas]»,
  de este mismo presupuesto (nunca más de un quinto), comparando lo que se pide con lo que se pidió.

Por pregunta se mira el texto que recibiría la IA:

- `llega`: si hubo una tarea parecida que corregiste o descartaste, lo que le dijiste está en el contexto;
- `dice de dónde`: si esa tarea fue en otro proyecto, llega diciendo de cuál;
- `ajena`: llega una tarea de antes que no se parece (de otra familia): ruido que la IA podría tomar por lección;
- `bloque de más`: para un encargo que nunca se había pedido, aparece un bloque «[tareas parecidas]» igualmente.

Los datos son sintéticos y deterministas (semilla fija). Las peticiones se repiten con otras palabras, como las
repite una persona, y hay familias que se parecen a propósito («arregla el icono» frente a «arregla el login»). Con
`--lente hash` (por defecto) usa el codificador de las pruebas (bolsa de palabras): mide el mecanismo, no la lente.
Con `--lente real` usa la lente configurada (EmbeddingGemma), que hace falta tener descargada; es la que calibra el
umbral (la tabla del barrido dice qué pasa con cada uno).

    uv run python scripts/banco_episodios.py [--lente hash|real] [--config app|init] [--semilla 7] [--ruido 2000]
                                             [--json salida.json]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from daimon.home import Home  # noqa: E402
from daimon.immune import TRUST  # noqa: E402
from daimon.ingest import Event  # noqa: E402

PROYECTOS = ["tienda", "blog", "api", "movil", "panel", "datos"]
MOTORES = [("claude-code", "Claude"), ("codex", "Codex"), ("qwen", "Qwen Code"), ("esme", "Esme")]
# Cada familia: las formas en que una persona pide lo mismo y lo que le corrige a la IA cuando sale mal. Hay familias
# vecinas a propósito (el icono y el login del instalador; la guía de despliegue y la de instalación).
FAMILIAS: list[tuple[list[str], str]] = [
    (["Arregla el icono del instalador en Windows", "El icono del instalador sale pixelado en Windows, arréglalo",
      "Corrige el icono del instalador de Windows", "Haz que el icono del instalador se vea bien en Windows"],
     "el icono va en build/icons, no en assets"),
    (["Arregla el login del instalador en Windows", "El login falla al instalar en Windows, arréglalo",
      "Corrige el inicio de sesión del instalador de Windows", "Haz que el login funcione tras instalar en Windows"],
     "la sesión se guarda en el llavero, nunca en un fichero"),
    (["Escribe la guía de despliegue del servidor", "Redacta la guía para desplegar el servidor",
      "Prepara una guía de despliegue para el servidor", "Documenta cómo se despliega el servidor"],
     "sin capturas de pantalla, solo los comandos"),
    (["Escribe la guía de instalación para usuarios", "Redacta la guía para instalar la app los usuarios",
      "Prepara una guía de instalación sencilla para usuarios", "Documenta cómo instalan la app los usuarios"],
     "en segunda persona y sin palabras técnicas"),
    (["Añade pruebas al carrito de la compra", "Escribe tests para el carrito de la compra",
      "Cubre con pruebas el carrito de la compra", "Pon pruebas al cálculo del carrito de la compra"],
     "no toques los tests que ya existen"),
    (["Optimiza la consulta del informe mensual", "La consulta del informe mensual va lenta, acelérala",
      "Haz más rápida la consulta del informe mensual", "Mejora el rendimiento del informe mensual"],
     "no añadas índices sin preguntar"),
    (["Traduce los textos de la app al inglés", "Pasa al inglés los textos de la app",
      "Traduce la interfaz de la app al inglés", "Haz la versión en inglés de los textos de la app"],
     "los nombres de las pantallas no se traducen"),
    (["Revisa el correo de bienvenida a clientes", "Mejora el correo de bienvenida para los clientes nuevos",
      "Reescribe el correo de bienvenida a clientes", "Corrige el tono del correo de bienvenida a clientes"],
     "tutea al cliente y firma como el equipo"),
    (["Actualiza las dependencias del proyecto", "Sube de versión las dependencias del proyecto",
      "Pon al día las dependencias del proyecto", "Actualiza los paquetes del proyecto a su última versión"],
     "una dependencia por commit"),
    (["Analiza las ventas del último trimestre", "Haz un análisis de las ventas del trimestre pasado",
      "Saca conclusiones de las ventas del último trimestre", "Resume las ventas del trimestre anterior"],
     "las cifras en euros y sin decimales"),
    (["Refactoriza el módulo de pagos", "Limpia el código del módulo de pagos",
      "Reorganiza el módulo de pagos sin cambiar lo que hace", "Simplifica el módulo de pagos"],
     "no cambies la API pública del módulo"),
    (["Migra la base de datos a la versión nueva", "Pasa la base de datos a la versión nueva",
      "Haz la migración de la base de datos a la versión nueva", "Actualiza el esquema de la base de datos a la versión nueva"],
     "primero una copia de seguridad, siempre"),
]
# Lo que nunca se pidió: para ver si aparece un bloque que no toca. Comparten palabras con las familias.
NUNCA: list[str] = [
    "Diseña el logo de la tienda", "Escribe la política de privacidad", "Configura la copia de seguridad del portátil",
    "Prepara la presentación para el cliente", "Arregla la impresora de la oficina", "Haz el presupuesto del evento",
    "Traduce el contrato al alemán", "Revisa la factura del proveedor", "Analiza los comentarios de la encuesta",
    "Escribe un poema para el aniversario", "Organiza las fotos del viaje", "Planifica la semana del equipo",
]
# De qué trata cada familia: una mente de verdad tiene muchos recuerdos sobre lo mismo (conversaciones importadas,
# notas, otras tareas), y esos compiten con la lección. Sin ellos, cualquier mente la encuentra.
TEMAS = ["el icono del instalador de Windows", "el login del instalador de Windows", "la guía de despliegue del servidor",
         "la guía de instalación para usuarios", "el carrito de la compra", "la consulta del informe mensual",
         "los textos de la app en inglés", "el correo de bienvenida a clientes", "las dependencias del proyecto",
         "las ventas del último trimestre", "el módulo de pagos", "la base de datos y su versión nueva"]
RUIDO = ["la reunión", "el cliente", "la factura", "el diseño", "el instalador", "la documentación", "el servidor",
         "la migración", "el informe", "las pruebas", "el carrito", "los pagos", "las ventas", "el correo", "el icono",
         "el login", "la guía", "las dependencias", "la base de datos", "la app"]
VERBOS = ["tardó", "falló", "se revisó", "quedó pendiente", "se aplazó", "salió bien", "hubo que repetir", "se midió"]
DETALLES = ["lo comentamos en la reunión", "Marta lo vio en su portátil", "hay que mirarlo otra vez", "quedó en el tablero",
            "lo apunté para el lunes", "salió en la demo", "lo preguntó el cliente", "va en la próxima versión"]
PRESUPUESTOS = [300, 1200, 2400, 4000]   # 2400 es Rápido, 4000 lo de siempre (daimon serve), 6400 A fondo
# Con la lente real los parecidos se juntan arriba (0,6 a 0,9): ahí el barrido va más fino.
UMBRALES = [0.3, 0.4, 0.5, 0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9]
TEMATICO = 0.7   # la parte del ruido que habla de lo mismo que las tareas
AHORA = datetime(2026, 11, 13, 12, 0, tzinfo=timezone.utc)


def _id(texto: str) -> str:
    return hashlib.sha1(" ".join(texto.lower().split()).encode()).hexdigest()[:16]


def guion(semilla: int = 7, ruido: int = 2000) -> tuple[list[dict], list[dict], list[dict]]:
    """Las tareas de antes (con cómo acabaron), las notas de ruido y las preguntas (encargos nuevos)."""
    rng = random.Random(semilla)
    tareas, notas, preguntas = [], [], []
    n = 0
    for fi, (formas, leccion) in enumerate(FAMILIAS):
        orden = formas[:]
        rng.shuffle(orden)
        pasadas, nueva = orden[:-1], orden[-1]          # la última forma se reserva para preguntar: palabras nuevas
        # De 1 a 3 veces antes, en proyectos al azar: a veces te la quedaste, a veces la corregiste o la descartaste.
        veces = rng.randint(1, 3)
        con_leccion = None
        for k in range(veces):
            proyecto = rng.choice(PROYECTOS)
            motor = rng.choice(MOTORES)
            sale = rng.choice(["bien", "corregida", "descartada"]) if k < veces - 1 else rng.choice(["corregida", "descartada"])
            n += 1
            t = {"tarea": f"t{n:07d}", "titulo": pasadas[k % len(pasadas)], "carpeta": f"/p/{proyecto}", "motor": motor[0],
                 "motor_nombre": motor[1], "familia": fi, "dias": rng.uniform(5, 90),
                 "veredicto": "te-lo-quedaste" if sale != "descartada" else "descartada",
                 "recibo": "verificado" if sale == "bien" else rng.choice(["falla", "sin-pruebas", "verificado"]),
                 "correcciones": [leccion] if sale != "bien" else []}
            tareas.append(t)
            if sale != "bien":
                con_leccion = t
        # Se pregunta desde un proyecto: a veces el mismo de la lección, a veces otro.
        aqui = con_leccion["carpeta"] if rng.random() < 0.5 else f"/p/{rng.choice(PROYECTOS)}"
        preguntas.append({"consulta": nueva, "carpeta": aqui, "familia": fi, "leccion": leccion,
                          "otro_proyecto": aqui != con_leccion["carpeta"],
                          "de": con_leccion["carpeta"].rsplit("/", 1)[-1]})
    for i, encargo in enumerate(NUNCA):
        preguntas.append({"consulta": encargo, "carpeta": f"/p/{rng.choice(PROYECTOS)}", "familia": None})
    for i in range(ruido):
        if rng.random() < TEMATICO:     # sobre lo mismo que las tareas: compite de verdad con la lección
            texto = (f"Nota {i}: {rng.choice(TEMAS)} de {rng.choice(PROYECTOS)} {rng.choice(VERBOS)}; "
                     f"{rng.choice(DETALLES)} ({rng.randint(2, 90)} minutos)")
        else:
            texto = (f"Nota {i}: {rng.choice(RUIDO)} de {rng.choice(PROYECTOS)} {rng.choice(VERBOS)} y "
                     f"{rng.choice(RUIDO)} {rng.choice(VERBOS)} ({rng.randint(2, 90)} minutos)")
        notas.append({"dias": rng.uniform(1, 120), "texto": texto})
    return tareas, notas, preguntas


def _escribe(home: Home, tareas: list[dict], notas: list[dict], modo: str) -> None:
    for x in notas:
        ts = (AHORA - timedelta(days=x["dias"])).isoformat()
        home.add([Event(_id(x["texto"]), x["texto"], "mcp", "note", ts, TRUST["user"])])
    if modo == "antes":
        return
    for t in tareas:
        fin = (AHORA - timedelta(days=t["dias"])).isoformat()
        home.episodios.apunta({**t, "fin": fin}, t["carpeta"])


def _lecciones_ajenas(texto: str, p: dict) -> bool:
    """¿Llega lo que se le corrigió a una tarea de OTRA familia? (una lección que no toca)"""
    return any(leccion in texto for fi, (_f, leccion) in enumerate(FAMILIAS) if fi != p["familia"])


def mide(home: Home, modo: str, preguntas: list[dict], presupuesto: int) -> dict:
    con = [p for p in preguntas if p["familia"] is not None]
    sin = [p for p in preguntas if p["familia"] is None]
    llega = de_donde = otros = ajena = bloque_de_mas = fichas = fichas_bloque = 0
    for p in preguntas:
        if modo == "antes" or modo == "como un recuerdo más":
            # sin bloque: lo que vale hoy y el contexto de siempre (con la apostilla de otro proyecto)
            n, ctx, usados, _ = home.hechos.contexto(p["consulta"], presupuesto, p["carpeta"], con_nucleo=False)
            texto, bloque = ctx, 0
        else:
            n, ctx, usados, _ = home.hechos.contexto(p["consulta"], presupuesto, p["carpeta"])
            par = n.get("parecidas") or {"texto": "", "tokens": 0}
            texto, bloque = (par["texto"] + "\n\n" + ctx).strip(), par["tokens"]
        fichas += usados + bloque
        fichas_bloque += bloque
        if p["familia"] is None:
            bloque_de_mas += "[tareas parecidas]" in texto
            ajena += _lecciones_ajenas(texto, p)
            continue
        lineas = [l for l in texto.splitlines() if p["leccion"] in l]
        llega += bool(lineas)
        ajena += _lecciones_ajenas(texto, p)
        if p["otro_proyecto"]:
            otros += 1
            de_donde += any(f"de {p['de']}" in l for l in lineas)
    return {"llega": round(llega / len(con), 3), "dice_de_donde": round(de_donde / otros, 3) if otros else None,
            "ajena": round(ajena / len(preguntas), 3), "bloque_de_mas": round(bloque_de_mas / len(sin), 3),
            "fichas": round(fichas / len(preguntas), 1), "fichas_bloque": round(fichas_bloque / len(preguntas), 1),
            "con_leccion": len(con), "de_otro_proyecto": otros, "nunca_pedidas": len(sin)}


def barrido(home: Home, preguntas: list[dict]) -> list[dict]:
    """Con cada umbral, cuántas lecciones llegan por el bloque y cuántos bloques salen de más (sin presupuesto que corte)."""
    out = []
    viejo = home.episodios.sim
    try:
        for u in UMBRALES:
            home.episodios.sim = u
            llega = ajena = de_mas = 0
            for p in preguntas:
                b = home.episodios.bloque(p["consulta"], p["carpeta"], 10_000)
                if p["familia"] is None:
                    de_mas += bool(b["texto"])
                else:
                    llega += p["leccion"] in b["texto"]
                ajena += _lecciones_ajenas(b["texto"], p)
            con = sum(p["familia"] is not None for p in preguntas)
            out.append({"umbral": u, "llega": round(llega / con, 3), "ajena": round(ajena / len(preguntas), 3),
                        "bloque_de_mas": round(de_mas / (len(preguntas) - con), 3)})
    finally:
        home.episodios.sim = viejo
    return out


def config_de(nombre: str) -> dict:
    """La mente que se mide: la de la app de antes (`app`: sin config.json) o una nueva (`init`: la de `daimon init`
    sin la lente, que la pone el banco). El umbral depende de los prefijos de la lente: se calibra con los dos."""
    if nombre != "init":
        return {}
    from daimon.cli import CONFIG_INIT
    return {k: v for k, v in CONFIG_INIT.items() if k != "encoder"}


def corre(lente: str, semilla: int = 7, ruido: int = 2000, config: str = "app") -> dict:
    tareas, notas, preguntas = guion(semilla, ruido)
    encoder = None
    if lente == "hash":
        from tests.fakes import fake_encoder
        encoder = fake_encoder(256)
    out: dict = {"lente": lente, "semilla": semilla, "config": config, "tareas": len(tareas), "notas": len(notas),
                 "preguntas": len(preguntas), "mentes": {}}
    for modo in ("antes", "como un recuerdo más", "con bloque"):
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "mente").mkdir()
            (Path(d) / "mente" / "config.json").write_text(json.dumps(config_de(config)), encoding="utf-8")
            home = Home(Path(d) / "mente", encoder=encoder)
            t0 = time.perf_counter()
            _escribe(home, tareas, notas, modo)
            ms = (time.perf_counter() - t0) * 1000 / (len(tareas) + len(notas))
            fila = {"ms_por_escritura": round(ms, 2), "vivos": len(home.hippo), "por_presupuesto": {}}
            for b in PRESUPUESTOS:
                fila["por_presupuesto"][str(b)] = mide(home, modo, preguntas, b)
            if modo == "con bloque":
                fila["umbral"] = home.episodios.sim
                fila["barrido"] = barrido(home, preguntas)
            out["mentes"][modo] = fila
            home.hippo.db.close()
    return out


def _pc(x) -> str:
    return "—" if x is None else f"{x:.0%}"


def tabla(r: dict) -> str:
    m0 = r["mentes"]["con bloque"]["por_presupuesto"]["1200"]
    lineas = [f"Lente: {r['lente']} · mente de {r.get('config', 'app')} · {r['tareas']} tareas de antes y {r['notas']} notas de ruido · {r['preguntas']} encargos nuevos "
              f"({m0['con_leccion']} con una tarea parecida corregida o descartada, {m0['de_otro_proyecto']} de ellas en otro proyecto; "
              f"{m0['nunca_pedidas']} que nunca se pidieron)", "",
              "| Mente | Presupuesto | Llega lo que corregiste | Dice de qué proyecto | Llega una ajena | Bloque sin venir a cuento | Fichas | de ellas, el bloque |",
              "|---|---|---|---|---|---|---|---|"]
    for modo, fila in r["mentes"].items():
        for b, m in fila["por_presupuesto"].items():
            lineas.append(f"| {modo} | {b} | **{_pc(m['llega'])}** | {_pc(m['dice_de_donde'])} | {_pc(m['ajena'])} | "
                          f"{_pc(m['bloque_de_mas'])} | {m['fichas']:.0f} | {m['fichas_bloque']:.0f} |")
    cb = r["mentes"]["con bloque"]
    lineas += ["", f"Barrido del umbral del bloque (hoy {cb['umbral']}), sin presupuesto que corte:", "",
               "| Umbral | Llega lo que corregiste | Llega una ajena | Bloque sin venir a cuento |", "|---|---|---|---|"]
    for x in cb["barrido"]:
        lineas.append(f"| {x['umbral']} | {_pc(x['llega'])} | {_pc(x['ajena'])} | {_pc(x['bloque_de_mas'])} |")
    lineas.append("")
    for modo, fila in r["mentes"].items():
        lineas.append(f"- `{modo}`: {fila['vivos']} recuerdos en el recall · {fila['ms_por_escritura']} ms por escritura, sin llamar a ningún modelo")
    return "\n".join(lineas)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--lente", choices=["hash", "real"], default="hash")
    ap.add_argument("--semilla", type=int, default=7)
    ap.add_argument("--ruido", type=int, default=2000, help="cuántas notas compiten con las tareas")
    ap.add_argument("--config", choices=["app", "init"], default="app",
                    help="app: sin config.json, como la app de antes; init: la de una mente nueva (con los prefijos)")
    ap.add_argument("--json", type=Path)
    a = ap.parse_args()
    r = corre(a.lente, a.semilla, a.ruido, a.config)
    print(tabla(r))
    if a.json:
        a.json.write_text(json.dumps(r, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
