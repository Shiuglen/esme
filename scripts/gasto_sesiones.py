#!/usr/bin/env python3
"""Adónde se van las fichas de una sesión de agente, y cuánto ahorraría relevarla a tiempo.

Una sesión larga no gasta sobre todo en pensar: gasta en **releer**. Cada llamada al modelo vuelve a mandar toda la
conversación; la caché lo abarata (releer cuesta 0,1 de lo que cuesta leer de nuevas), pero se paga en cada llamada, y
una sesión de 150.000 fichas con 300 llamadas relee 45 millones. Este script lo mide con las transcripciones que
Claude Code guarda en `~/.claude/projects/` y simula qué habría pasado con un **relevo**: al pasar de un umbral, la
sesión escribe una nota corta y sigue en una sesión nueva que solo carga la base y esa nota.

    python3 scripts/gasto_sesiones.py ~/.claude/projects            # tabla
    python3 scripts/gasto_sesiones.py ~/.claude/projects --json     # lo mismo, para guardar

Lee **solo las cifras de uso** de cada respuesta; nunca el texto, y la salida no enseña nombres de carpetas ni de
ficheros. Cuesta 0 € y 0 fichas.

Cómo se cuenta:

- **Una llamada** es una respuesta del modelo. La transcripción la escribe varias veces mientras llega (mismo
  `message.id`): vale la última. Los avisos de la app (`<synthetic>`) no son llamadas.
- **El peso** pone todo en la misma unidad, fichas de entrada nuevas: leer de nuevas 1, escribir en la caché de 5
  minutos 1,25, en la de 1 hora 2, releer de la caché 0,1 y escribir la respuesta 5. Son los multiplicadores que
  publica Anthropic; con otro proveedor se cambian con `--pesos`. Con una suscripción no hay factura por ficha, pero
  el límite se gasta en la misma proporción.
- **Los subagentes** (`isSidechain`) se cuentan aparte y no se relevan.
- **Al reanudar**, Claude Code copia la conversación anterior al fichero nuevo: cada respuesta cuenta una sola vez.

Qué supone la simulación, y por qué es un techo y no una promesa:

- El relevo ocurre cuando lo que la llamada **relee** pasa del umbral. Cuesta escribir la nota (`--nota` fichas de
  salida) y volver a cachear la base (lo que carga una sesión recién abierta: instrucciones, herramientas y plugins; se mide
  con la llamada más ligera de cada sesión, o se fija con `--base`) más la nota.
- Desde ahí cada llamada relee lo mismo que releyó de verdad menos lo recortado. Lo que cada llamada trae de nuevo
  (ficheros leídos, respuestas de herramientas) se paga igual: el relevo no ahorra trabajo, ahorra relectura.
- Da por hecho que la sesión nueva trabaja igual de bien con la nota. Eso **no** lo mide este script: se mide con
  tareas de verdad y su recibo.

**El relevo entre turnos** es la regla que Esme aplica de verdad (`app/src/main/taller/relevo-contexto.ts`, con las mismas
constantes): solo releva cuando la persona vuelve a pedir algo, nunca a mitad de un turno, y decide por lo que costaría el
turno siguiente por cada camino. Para saber dónde acaba un turno se mira el **tipo** de los bloques de cada mensaje de la
persona (si es la respuesta de una herramienta o no) y su hora; el texto no se lee. Supone además que la conversación nueva
vuelve a leer el 15 % de lo soltado.
"""
from __future__ import annotations

import argparse
import json
import sys
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from statistics import median


@dataclass(frozen=True)
class Pesos:
    fresca: float = 1.0
    escrita_5m: float = 1.25
    escrita_1h: float = 2.0
    releida: float = 0.1
    salida: float = 5.0


PESOS = Pesos()
CLASES = ("fresca", "escrita_5m", "escrita_1h", "releida", "salida")


@dataclass
class Llamada:
    ts: str
    fresca: int
    escrita_5m: int
    escrita_1h: int
    releida: int
    salida: int
    lateral: bool
    id: str = ""
    turno: int = 0   # cuántas veces había pedido algo la persona cuando salió esta llamada

    @property
    def contexto(self) -> int:
        return self.fresca + self.escrita_5m + self.escrita_1h + self.releida


@dataclass
class Sesion:
    llamadas: list[Llamada] = field(default_factory=list)
    rotas: int = 0


def peso(c: Llamada, p: Pesos, releida: int | None = None) -> float:
    r = c.releida if releida is None else releida
    return c.fresca * p.fresca + c.escrita_5m * p.escrita_5m + c.escrita_1h * p.escrita_1h + r * p.releida + c.salida * p.salida


def _n(x: object) -> int:
    return int(x) if isinstance(x, (int, float)) and x > 0 else 0


def leer_sesion(ruta: Path) -> Sesion:
    """Las llamadas de una transcripción, en su orden y una vez cada una. Solo toca las cifras de uso y, de los mensajes
    de la persona, si son la respuesta de una herramienta o un pedido nuevo (para saber dónde acaba cada turno)."""
    s = Sesion()
    por_id: dict[str, Llamada] = {}
    turno = 0
    with open(ruta, encoding="utf-8", errors="replace") as f:
        for i, linea in enumerate(f):
            if not linea.strip():
                continue
            try:
                x = json.loads(linea)
            except ValueError:
                s.rotas += 1
                continue
            m = x.get("message") if isinstance(x, dict) else None
            if isinstance(m, dict) and x.get("type") == "user" and not x.get("isSidechain") and not x.get("isMeta"):
                bloques = m.get("content")
                de_herramienta = isinstance(bloques, list) and any(isinstance(b, dict) and b.get("type") == "tool_result" for b in bloques)
                turno += 0 if de_herramienta else 1
                continue
            if not isinstance(m, dict) or x.get("type") != "assistant" or m.get("model") == "<synthetic>":
                continue
            u = m.get("usage")
            if not isinstance(u, dict):
                continue
            escrita = _n(u.get("cache_creation_input_tokens"))
            partes = u.get("cache_creation") if isinstance(u.get("cache_creation"), dict) else {}
            una_hora = min(escrita, _n(partes.get("ephemeral_1h_input_tokens")))
            c = Llamada(ts=str(x.get("timestamp") or ""), fresca=_n(u.get("input_tokens")), escrita_5m=escrita - una_hora,
                        escrita_1h=una_hora, releida=_n(u.get("cache_read_input_tokens")), salida=_n(u.get("output_tokens")),
                        lateral=bool(x.get("isSidechain")), id=str(m.get("id") or ""), turno=turno)
            clave = c.id or f"sin-id-{i}"
            if clave in por_id:
                c.turno = por_id[clave].turno   # la respuesta es del turno en que empezó
            por_id[clave] = c   # la última escritura de una respuesta manda; el orden es el de la primera
    s.llamadas = list(por_id.values())
    return s


def sin_repetidas(sesiones: list[Sesion]) -> int:
    """Al reanudar una sesión, Claude Code copia la conversación anterior al fichero nuevo. Cada respuesta se cuenta
    una vez, en la sesión donde salió primero; devuelve cuántas copias quitó."""
    vistas: set[str] = set()
    repetidas = 0
    for s in sorted(sesiones, key=lambda s: s.llamadas[0].ts if s.llamadas else ""):
        unicas = []
        for c in s.llamadas:
            if c.id and c.id in vistas:
                repetidas += 1
                continue
            vistas.add(c.id)
            unicas.append(c)
        s.llamadas = unicas
    return repetidas


def base_de(principales: list[list[Llamada]], por_defecto: int = 20_000) -> int:
    """Lo que carga una sesión recién abierta en esta máquina: instrucciones, herramientas, plugins y ficheros de
    proyecto. Es el suelo de cada sesión (su llamada más ligera, al abrir o tras compactar); se toma el cuartil bajo
    porque las reanudadas llegan cargadas y nunca bajan a su base."""
    suelos = sorted(min(c.contexto for c in p) for p in principales if p)
    return suelos[int((len(suelos) - 1) * 0.25)] if suelos else por_defecto


def simular_relevo(llamadas: list[Llamada], umbral: int, nota: int, pesos: Pesos, base: int) -> tuple[float, int]:
    """El peso que habría tenido la cadena principal relevándola al pasar de `umbral` fichas releídas, y cuántos relevos."""
    if not llamadas:
        return 0.0, 0
    suelo = base + nota   # lo mínimo que carga una sesión nueva: la base y la nota
    if umbral <= suelo:
        return sum(peso(c, pesos) for c in llamadas), 0
    total, relevos, recorte = 0.0, 0, 0
    for c in llamadas:
        if c.releida - recorte < min(c.releida, suelo):   # la sesión de verdad ya se compactó o se reinició: no hay tanto que recortar
            recorte = max(0, c.releida - suelo)
        if c.releida - recorte > umbral:
            relevos += 1
            total += nota * pesos.salida + suelo * pesos.escrita_5m   # escribir la nota y cachear base + nota en la sesión nueva
            recorte = c.releida - suelo
            total += peso(c, pesos, releida=0)   # en esta llamada lo que queda del pasado se acaba de escribir, no se relee
        else:
            total += peso(c, pesos, releida=c.releida - recorte)
    return total, relevos


# La regla de Esme, con las constantes de app/src/main/taller/relevo-contexto.ts. Si cambian allí, cambian aquí.
NOTA = 2_500
LLAMADAS = 10
REHACER = 0.15
MARGEN = 0.3
GRANDE = 150_000
FRIA_VECES = 3
CACHE_MIN = 5


def _hora(ts: str) -> float:
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return 0.0


def _pausa_min(antes: Llamada, ahora: Llamada) -> float:
    a, b = _hora(antes.ts), _hora(ahora.ts)
    return max(0.0, (b - a) / 60) if a and b else 0.0


def decidir_relevo(contexto: int, pausa_min: float, base: int, llamadas_por_turno: float | None = None, cache_min: int = CACHE_MIN,
                   pesos: Pesos = PESOS) -> str | None:
    """La misma decisión que `decidirRelevo`: 'fria', 'grande' o None."""
    suelo = base + NOTA
    n = min(40, max(2, int((llamadas_por_turno or LLAMADAS) + 0.5)))
    escrita = pesos.escrita_1h if cache_min >= 60 else pesos.escrita_5m
    fria = pausa_min > cache_min
    seguir = (escrita if fria else pesos.releida) * contexto + pesos.releida * contexto * (n - 1)
    soltado = max(0, contexto - suelo)
    relevando = escrita * suelo + pesos.releida * suelo * (n - 1) + REHACER * soltado * (escrita + pesos.releida * (n - 1) / 2)
    cabe = contexto >= FRIA_VECES * suelo if fria else contexto >= GRANDE
    return ("fria" if fria else "grande") if cabe and seguir - relevando >= MARGEN * seguir else None


def simular_entre_turnos(llamadas: list[Llamada], base: int, pesos: Pesos = PESOS) -> tuple[float, dict[str, int]]:
    """El peso que habría tenido la cadena principal con la regla de Esme, y cuántos relevos por cada motivo."""
    suelo = base + NOTA
    total, relevos, recorte = 0.0, {"fria": 0, "grande": 0}, 0.0
    turnos, vistas, una_hora = 0, 0, False
    for i, c in enumerate(llamadas):
        antes = llamadas[i - 1] if i else None
        frontera = antes is not None and c.turno != antes.turno
        turnos += 1 if antes is None or frontera else 0
        una_hora = una_hora or (antes is not None and antes.escrita_1h > 0)
        escrita = pesos.escrita_1h if una_hora else pesos.escrita_5m
        if frontera and antes is not None:
            pesaba = max(suelo, antes.contexto - recorte)   # la conversación en el mundo simulado
            por = decidir_relevo(int(pesaba), _pausa_min(antes, c), base, vistas / max(1, turnos - 1), 60 if una_hora else CACHE_MIN, pesos)
            if por:
                relevos[por] += 1
                quitado = pesaba - suelo
                nuevo = max(0, c.contexto - antes.contexto)   # lo que esta llamada trae de nuevo: el pedido
                # la conversación nueva escribe el suelo y lo nuevo, no relee nada, y vuelve a leer parte de lo soltado
                total += c.fresca * pesos.fresca + (suelo + nuevo + REHACER * quitado) * escrita + c.salida * pesos.salida
                recorte = antes.contexto - suelo - REHACER * quitado
                vistas += 1
                continue
        recorte = min(recorte, max(0, c.contexto - suelo))   # la sesión de verdad ya se compactó: no hay tanto que recortar
        resto = recorte
        releida = max(0.0, c.releida - resto); resto -= c.releida - releida
        e5 = max(0.0, c.escrita_5m - resto); resto -= c.escrita_5m - e5
        e1 = max(0.0, c.escrita_1h - resto)
        total += c.fresca * pesos.fresca + e5 * pesos.escrita_5m + e1 * pesos.escrita_1h + releida * pesos.releida + c.salida * pesos.salida
        vistas += 1
    return total, relevos


def retomar_en_frio(llamadas: list[Llamada], pesos: Pesos = PESOS) -> tuple[int, int, float]:
    """Las fronteras entre turnos, en cuántas la llamada de retomar tuvo que volver a escribir la conversación (releyó menos
    de la mitad de lo que había) y lo que pesaron esas llamadas. Esto no es una simulación: es lo que pasó."""
    fronteras, frias, pesaron = 0, 0, 0.0
    for antes, c in zip(llamadas, llamadas[1:]):
        if c.turno == antes.turno:
            continue
        fronteras += 1
        if c.releida < 0.5 * antes.contexto and c.contexto >= 0.5 * antes.contexto:
            frias += 1
            pesaron += peso(c, pesos)
    return fronteras, frias, pesaron


def resumen(sesiones: list[Sesion], umbrales: list[int], nota: int, pesos: Pesos, base: int | None = None) -> dict:
    repetidas = sin_repetidas(sesiones)
    todas = [c for s in sesiones for c in s.llamadas]
    total = sum(peso(c, pesos) for c in todas)
    por_clase = {}
    for k in CLASES:
        fichas = sum(getattr(c, k) for c in todas)
        p = fichas * getattr(pesos, k)
        por_clase[k] = {"fichas": fichas, "peso": p, "parte_del_peso": p / total if total else 0.0}
    laterales = [c for c in todas if c.lateral]
    principales = [[c for c in s.llamadas if not c.lateral] for s in sesiones]
    peso_lateral = sum(peso(c, pesos) for c in laterales)
    base = base or base_de(principales)
    # releer la base en cada llamada: lo que se paga por tener instrucciones, herramientas y plugins cargados, se usen o no
    peso_base = sum(min(c.releida, base) for p in principales for c in p) * pesos.releida
    relevo = []
    for u in umbrales:
        sims = [simular_relevo(p, u, nota, pesos, base) for p in principales]
        con = sum(x for x, _ in sims) + peso_lateral
        relevo.append({"umbral": u, "peso": con, "ahorro": 1 - con / total if total else 0.0, "relevos": sum(n for _, n in sims)})
    entre = [simular_entre_turnos(p, base, pesos) for p in principales]
    con_regla = sum(x for x, _ in entre) + peso_lateral
    frio = [retomar_en_frio(p, pesos) for p in principales]
    entre_turnos = {"peso": con_regla, "ahorro": 1 - con_regla / total if total else 0.0,
                    "relevos": {k: sum(r[k] for _, r in entre) for k in ("fria", "grande")},
                    "fronteras": sum(f for f, _, _ in frio), "retomadas_en_frio": sum(n for _, n, _ in frio),
                    "parte_de_retomar_en_frio": sum(w for _, _, w in frio) / total if total else 0.0}
    contextos = sorted(c.contexto for p in principales for c in p)
    por_sesion = sorted(({"dia": (s.llamadas[0].ts or "")[:10], "llamadas": len(s.llamadas), "contexto_max": max(c.contexto for c in s.llamadas),
                          "peso": sum(peso(c, pesos) for c in s.llamadas),
                          "parte_releida": sum(c.releida for c in s.llamadas) * pesos.releida / max(1e-9, sum(peso(c, pesos) for c in s.llamadas))}
                         for s in sesiones if s.llamadas), key=lambda x: -x["peso"])
    return {"sesiones": len([s for s in sesiones if s.llamadas]), "llamadas": len(todas), "rotas": sum(s.rotas for s in sesiones), "repetidas": repetidas,
            "peso": total, "por_clase": por_clase, "laterales": {"llamadas": len(laterales), "peso": peso_lateral},
            "contexto": {"mediana": median(contextos) if contextos else 0, "p90": contextos[int(len(contextos) * 0.9)] if contextos else 0,
                         "max": contextos[-1] if contextos else 0,
                         "sobre_200k": sum(1 for x in contextos if x > 200_000) / len(contextos) if contextos else 0.0},
            "nota": nota, "base": base, "parte_de_releer_la_base": peso_base / total if total else 0.0, "relevo": relevo,
            "entre_turnos": entre_turnos, "por_sesion": por_sesion}


def _miles(x: float) -> str:
    return f"{x:,.0f}".replace(",", "\u202f")


def _m(x: float) -> str:
    return f"{x / 1e6:,.1f} M".replace(",", "\u202f").replace(".", ",")


def _pct(x: float) -> str:
    return f"{x * 100:.1f} %".replace(".", ",")


NOMBRES = {"fresca": "leer de nuevas", "escrita_5m": "escribir en caché (5 min)", "escrita_1h": "escribir en caché (1 h)",
           "releida": "relectura (caché)", "salida": "respuesta del modelo"}


def pintar(r: dict, cuantas: int) -> str:
    L = [f"{r['sesiones']} sesiones, {_miles(r['llamadas'])} llamadas, peso total {_m(r['peso'])} de fichas de entrada equivalentes."
         + (f" Copias de sesiones reanudadas quitadas: {_miles(r['repetidas'])}." if r["repetidas"] else "")
         + (f" Líneas rotas saltadas: {r['rotas']}." if r["rotas"] else ""), "", "Adónde se va:"]
    for k in CLASES:
        c = r["por_clase"][k]
        if c["fichas"]:
            L.append(f"  {NOMBRES[k]:<28} {_m(c['fichas']):>12} fichas   {_pct(c['parte_del_peso']):>7} del peso")
    L.append(f"  de eso, subagentes: {_miles(r['laterales']['llamadas'])} llamadas, {_pct(r['laterales']['peso'] / r['peso'] if r['peso'] else 0)} del peso")
    c = r["contexto"]
    L += ["", f"Lo que carga cada llamada: mediana {_miles(c['mediana'])}, p90 {_miles(c['p90'])}, máximo {_miles(c['max'])} fichas; "
          f"el {_pct(c['sobre_200k'])} de las llamadas carga más de 200\u202f000.",
          f"Una sesión recién abierta ya carga {_miles(r['base'])} (instrucciones, herramientas, plugins): releer eso en cada llamada "
          f"es el {_pct(r['parte_de_releer_la_base'])} del peso.", "",
          f"Si la sesión se relevara con una nota de {_miles(r['nota'])} fichas sobre una base de {_miles(r['base'])} (techo: no mide si la nota basta):"]
    for x in r["relevo"]:
        L.append(f"  al pasar de {_miles(x['umbral']):>7} releídas: {_pct(x['ahorro']):>7} menos de peso, {_miles(x['relevos'])} relevos")
    e = r["entre_turnos"]
    L += ["", f"Entre turnos (cuando la persona vuelve a pedir algo): {_miles(e['fronteras'])} veces. En {_miles(e['retomadas_en_frio'])} la caché "
          f"había caducado y la llamada de retomar volvió a escribir la conversación: esas llamadas solas son el {_pct(e['parte_de_retomar_en_frio'])} del peso.",
          f"Con la regla de Esme (relevar solo entre turnos, nota de {_miles(NOTA)} fichas hecha sin gastar una llamada, base de {_miles(r['base'])}; "
          f"supone releer el {_pct(REHACER)} de lo soltado y no mide si la nota basta):",
          f"  {_pct(e['ahorro']):>7} menos de peso, {_miles(e['relevos']['fria'])} relevos al retomar en frío y {_miles(e['relevos']['grande'])} por conversación grande"]
    L += ["", f"Las {min(cuantas, len(r['por_sesion']))} sesiones que más pesan (sin nombres):"]
    for q in r["por_sesion"][:cuantas]:
        L.append(f"  {q['dia'] or '          '}  {_miles(q['llamadas']):>6} llamadas  contexto máx {_miles(q['contexto_max']):>9}  peso {_m(q['peso']):>10}  relectura {_pct(q['parte_releida']):>7}")
    return "\n".join(L)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Adónde se van las fichas de las sesiones de agente y qué ahorraría un relevo.")
    ap.add_argument("rutas", nargs="+", type=Path, help="transcripciones .jsonl o carpetas que las contienen")
    ap.add_argument("--umbral", type=int, action="append", help="fichas releídas a partir de las que se releva (se puede repetir)")
    ap.add_argument("--nota", type=int, default=2000, help="fichas de la nota de relevo (por defecto 2000)")
    ap.add_argument("--base", type=int, default=0, help="fichas que carga una sesión recién abierta (por defecto, la mediana medida)")
    ap.add_argument("--pesos", type=str, default="", help="fresca,escrita_5m,escrita_1h,releida,salida (por defecto 1,1.25,2,0.1,5)")
    ap.add_argument("--sesiones", type=int, default=8, help="cuántas sesiones enseñar")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    pesos = Pesos(*[float(x) for x in a.pesos.split(",")]) if a.pesos else PESOS
    ficheros: list[Path] = []
    for r in a.rutas:
        ficheros += sorted(r.rglob("*.jsonl")) if r.is_dir() else [r]
    res = resumen([leer_sesion(f) for f in ficheros], a.umbral or [50_000, 100_000, 150_000], a.nota, pesos, a.base or None)
    print(json.dumps(res, ensure_ascii=False, indent=1) if a.json else pintar(res, a.sesiones))
    return 0


if __name__ == "__main__":
    sys.exit(main())
