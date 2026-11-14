#!/usr/bin/env python3
"""La curva del Taller: cómo trabajan los motores, medido con las tareas de verdad.

Palanca 5-bis de la tesis de escala: *sin evaluación, «Esme es mejor que el rival» es una creencia*.
Aquí **no hay juez**: la etiqueta es del propio creador (aplicar los cambios de una tarea es un sí;
descartarlos, un no) y las medidas (tiempo, tokens, coste, herramientas, ficheros tocados) las dejó la
app al trabajar. Cuesta 0 € y 0 tokens: sólo lee lo que ya está en disco.

**Un solo formato.** Este script y la app (`app/src/main/taller/curva.ts`) aplican exactamente las
mismas reglas y escriben exactamente la misma forma: aquí no hay traducción, hay la misma cuenta.
No es una promesa, es una prueba: `tests/fixtures/taller-curva/` es un Taller de ejemplo y las dos
pruebas (la de Python y la de la app) lo comparan con el mismo `esperado.json`. Si las reglas se
separan, una de las dos se cae.

De cada tarea sale una fila y de las filas salen cuatro cosas:

1. **La curva**: aciertos por día — la línea que sube o baja cada noche.
2. **Por motor**: quién termina más, quién falla más, quién cuesta más. `fallos` son los errores que dicen algo
   del motor (no la red, la cuota, el ritmo ni la sesión): los que bajan su puntaje en el relevo y en Automático.
3. **El coste del acierto**: tokens y euros por tarea *aplicada* (no por tarea: una tarea que se
   descarta no acertó).
4. **Los fallos**: los mensajes de error más repetidos, que son el trabajo pendiente de verdad.

Uso:

    python scripts/curva_taller.py                       # el Taller de este equipo
    python scripts/curva_taller.py --taller ~/.config/daimon-app/taller --json
    python scripts/curva_taller.py --por-modelo          # además, el desglose por modelo
"""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
from collections import Counter
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


# El clasificador de fallos: el espejo de `app/src/main/taller/fallos.ts`, con las MISMAS regex (si cambias una allí,
# cópiala aquí tal cual). `tests/fixtures/fallos/casos.json` se comprueba en los dos lados: si se separan, cae una prueba.
def _js(patron: str) -> re.Pattern[str]:
    """Una regex de fallos.ts leída como la lee JavaScript (`/…/i`): allí `\\b` sólo mira ASCII y aquí miraría Unicode,
    así que «请求过多429» sería límite de ritmo en la app y fallo en la terminal. `re.ASCII` entero tampoco vale: dejaría
    de igualar «SESIÓN» con «sesión»."""
    return re.compile(patron.replace(r"\b", r"(?a:\b)"), re.IGNORECASE)


# esTemporal: la red o el proveedor saturado: vuelven solos
_TEMPORAL = _js(r"econnrefused|econnreset|epipe|eai_again|enotfound|eai_noname|etimedout|getaddrinfo|socket hang ?up|fetch failed|network|timeout|timed ?out|\b50[234]\b|bad gateway|gateway time-?out|overloaded|\b529\b")
# sesionMuerta: la sesión con la IA se cayó: se reabre
_SESION_MUERTA = _js(r"sesión con la IA está cerrada|sesión del motor está cerrada|sesion del motor esta cerrada|session (is )?closed|not connected|connection closed|sesion cerrada")
# limiteDeRitmo: demasiadas peticiones seguidas: se espera
_LIMITE_DE_RITMO = _js(r"rate limit|too many requests|\b429\b|quota exceeded")
# cuotaAgotada: se acabó lo gratis o el saldo: releva otro motor
_CUOTA_AGOTADA = _js(r"usage limit reached|free (usage|tier) limit|subscribe to|insufficient.{0,20}(credit|balance|fund|quota)|\b402\b|payment required|out of credits|exceeded your (current )?quota|no available quota|exhausted your (daily )?quota|credit balance|hit your ([a-z0-9-]+ )?limit|[0-9]+-hour limit|plan and billing|billing details|requires more credits|can only afford|free-models-per-day")
# necesitaSesion: hay que entrar en la cuenta: lo hace el creador
_NECESITA_SESION = _js(r"auth(entication|enticate)? required|authmethods|not authenticated|unauthori[sz]ed|sign in|log ?in required|run \/login|no authentication method selected|set an auth method|api key (is )?(missing|not (set|configured))|missing (an? )?api key|oauth token (has )?expired|token (has )?expired|re-?authenticate")
# claveRechazada: el proveedor rechaza la clave (mal pegada, caducada o revocada): la cambia el creador
_CLAVE_RECHAZADA = _js(r"no auth credentials|incorrect api key|api key not valid|invalid[ _-]?(x-)?api[ _-]?key|api key (is )?(invalid|expired|revoked|missing|not (set|configured|found))|missing api[ _-]?key|\b401\b|user not found")
# denegadoPorTi: el turno acabó tras decirle que no a un permiso: no terminó, pero no es culpa del motor
_DENEGADO_POR_TI = _js(r"^no terminó: le dijiste que no")


def cuenta_como_fallo(motivo: str) -> bool:
    """¿Dice este error algo de la CALIDAD del motor? Como `cuentaComoFallo`: lo temporal, la sesión caída, el ritmo, la
    cuota y entrar en la cuenta tienen cada uno su arreglo; lo demás (se negó, «Internal error», murió) sí cuenta."""
    return not any(p.search(motivo) for p in (_TEMPORAL, _SESION_MUERTA, _LIMITE_DE_RITMO, _CUOTA_AGOTADA, _NECESITA_SESION, _CLAVE_RECHAZADA, _DENEGADO_POR_TI))


def redondea(n: float, d: int = 3) -> float:
    """Como `Math.round` de JavaScript: media hacia arriba, sin el «banco» de Python."""
    return math.floor(n * 10 ** d + 0.5) / 10 ** d


def dia_de(ts: float | int | None) -> str:
    """El día del creador, no el de UTC (igual que `diaDe` de la app)."""
    if ts is None or not isinstance(ts, (int, float)) or not math.isfinite(ts):
        return "1970-01-01"
    return datetime.fromtimestamp(float(ts) / 1000).strftime("%Y-%m-%d")


def _lee_jsonl(ruta: Path) -> list[dict]:
    if not ruta.exists():
        return []
    filas = []
    for linea in ruta.read_text(encoding="utf-8", errors="replace").splitlines():
        linea = linea.strip()
        if not linea:
            continue
        try:
            filas.append(json.loads(linea))
        except json.JSONDecodeError:
            continue          # una línea rota no tira el resto: el registro es append-only
    return filas


def carga(taller: Path) -> dict:
    """Todo lo que el Taller dejó en disco: tareas, veredictos del creador y fallos.

    Las mismas reglas que `leeCurva` de la app (`app/src/main/taller/curva-io.ts`).
    """
    tareas: list[dict] = []
    f = taller / "tareas.json"
    if f.exists():
        try:
            crudo = json.loads(f.read_text(encoding="utf-8"))
            tareas = crudo if isinstance(crudo, list) else []
        except json.JSONDecodeError:
            tareas = []
    veredictos = _lee_jsonl(taller / "veredictos.jsonl")

    # Los fallos: cada tarea guarda su último error, así que no hace falta leer los historiales
    # (algunos pesan megabytes). Sólo si falta, se mira el registro de esa tarea y de ninguna más.
    fallos: list[str] = []
    for t in tareas:
        if t.get("estado") != "error":
            continue
        if t.get("error"):
            fallos.append(str(t["error"]))
            continue
        for ev in _lee_jsonl(taller / f"{t.get('id') or ''}.jsonl"):
            if ev.get("tipo") == "fallo" and ev.get("mensaje"):
                fallos.append(str(ev["mensaje"]))
    return {"tareas": tareas, "veredictos": veredictos, "fallos": fallos}


def _del_consejo(arena) -> bool:
    """El consejo revisa el trabajo de otra tarea: su veredicto no dice nada del motor. Como `esDelConsejo`."""
    return isinstance(arena, str) and (arena.startswith("consejo:") or arena.startswith("consejo-p:"))


def _por_id(tareas: list[dict]) -> dict:
    por_id: dict = {}
    for t in tareas:
        por_id.setdefault(t.get("id"), t)
    return por_id


def _tarea_del_veredicto(v: dict, por_id: dict) -> dict | None:
    """La tarea que dice el veredicto, si sigue ahí. No se adivina por la hora: el veredicto llega al aplicar o
    descartar, siempre después de que la tarea acabe, y una ventana de tiempo sólo encontraba tareas ajenas."""
    return por_id.get(v["tarea"]) if v.get("tarea") else None


def veredictos_efectivos(tareas: list[dict], veredictos: list[dict]) -> list[dict]:
    """Los que cuentan, como `veredictosEfectivos` de la app: uno por tarea (el último), sin lo retirado al
    deshacer y sin el consejo (también el de antes, que aún no llevaba su arena)."""
    ultimo: dict = {}
    for i, v in enumerate(veredictos):
        if v.get("tarea"):
            ultimo[v["tarea"]] = i
    por_id = _por_id(tareas)
    salida = []
    for i, v in enumerate(veredictos):
        if v.get("retirado") or _del_consejo(v.get("arena")):
            continue
        if v.get("tarea") and ultimo.get(v["tarea"]) != i:
            continue
        t = _tarea_del_veredicto(v, por_id)
        if t and _del_consejo(t.get("arena")):
            continue
        salida.append(v)
    return salida


def _caja(nombre: str) -> dict:
    return {"motor": nombre, "tareas": 0, "terminadas": 0, "error": 0, "parada": 0, "trabajando": 0,
            "herramientas": 0, "tokens": 0, "coste": 0.0, "ficheros": 0, "veredictos": 0, "aciertos": 0, "fallos": 0,
            "aciertosPorTarea": 0, "herramientasPorTarea": 0, "tokensPorTarea": 0, "costePorTarea": 0}


def _por_campo(tareas: list[dict], veredictos: list[dict], campo: str) -> list[dict]:
    """Las tareas agrupadas por un campo (el motor o el modelo) con lo que rindieron."""
    grupos: dict[str, dict] = {}
    veredictos = veredictos_efectivos(tareas, veredictos)
    por_id = _por_id(tareas)

    def caja(nombre: str) -> dict:
        return grupos.setdefault(nombre, _caja(nombre))

    for t in tareas:
        nombre = t.get(campo) or "desconocido"
        b = caja(nombre)
        b["tareas"] += 1
        estado = t.get("estado") or "lista"
        if estado == "lista":
            b["terminadas"] += 1
        elif estado == "error":
            b["error"] += 1
        elif estado == "parada":
            b["parada"] += 1
        else:
            b["trabajando"] += 1
        b["herramientas"] += int(t.get("herramientas") or 0)
        uso = t.get("uso") or {}
        b["tokens"] += int(uso.get("entrada") or 0) + int(uso.get("salida") or 0)
        b["coste"] += float((uso.get("coste") or {}).get("cantidad") or 0)
        b["ficheros"] += int((t.get("cambios") or {}).get("ficheros") or 0)

    con_veredicto: set = set()
    # Si la tarea ya no está (descartar la borra), el veredicto sigue siendo del motor (o modelo) que lo apuntó.
    for v in veredictos:
        t = _tarea_del_veredicto(v, por_id)
        b = caja((t.get(campo) if t else v.get(campo)) or "desconocido")
        if t:
            con_veredicto.add(t.get("id"))
        b["veredictos"] += 1
        if v.get("exito"):
            b["aciertos"] += 1

    # Los fallos de calidad: tareas en error cuyo `error` dice algo del motor, y que no tienen ya su veredicto (esas
    # cuentan una vez, por él). Como la app (curva.ts) y Automático (fallosDe): el motivo es el `error` de la tarea.
    for t in tareas:
        error = t.get("error")
        if t.get("estado") != "error" or t.get("id") in con_veredicto or (error and not cuenta_como_fallo(str(error))):
            continue
        grupos[t.get(campo) or "desconocido"]["fallos"] += 1

    for b in grupos.values():
        n = b["tareas"]
        b["aciertosPorTarea"] = redondea(b["aciertos"] / n) if n else 0
        b["herramientasPorTarea"] = redondea(b["herramientas"] / n, 1) if n else 0
        b["tokensPorTarea"] = math.floor(b["tokens"] / n + 0.5) if n else 0
        b["costePorTarea"] = redondea(b["coste"] / n, 6) if n else 0
    return list(grupos.values())


def curva_de(datos: dict) -> dict:
    """La curva, calculada de lo que ya está en disco. La misma forma que la app."""
    tareas = datos.get("tareas") or []
    veredictos = veredictos_efectivos(tareas, datos.get("veredictos") or [])
    fallos = datos.get("fallos") or []
    por_id = _por_id(tareas)

    # 1. La curva: aciertos por día. La etiqueta es del creador (aplicar = sí, descartar = no).
    por_dia: dict[str, dict] = {}
    for v in veredictos:
        d = por_dia.setdefault(dia_de(v.get("ts")), {"positivos": 0, "negativos": 0})
        d["positivos" if v.get("exito") else "negativos"] += 1
    dias = []
    for dia in sorted(por_dia):
        d = por_dia[dia]
        total = d["positivos"] + d["negativos"]
        dias.append({"dia": dia, "positivos": d["positivos"], "negativos": d["negativos"],
                     "aciertos": redondea(d["positivos"] / total) if total else 0})

    # 2. Por motor: quién termina más, quién falla más, quién cuesta más.
    motores = sorted(_por_campo(tareas, veredictos, "motor"), key=lambda m: -m["tareas"])

    # 3. El coste del acierto: lo que costó cada tarea que el creador se quedó.
    aplicadas = [v for v in veredictos if v.get("exito")]
    coste_del_acierto = None
    if aplicadas:
        tokens = 0
        coste = 0.0
        tareas_aplicadas = 0
        for v in aplicadas:
            t = _tarea_del_veredicto(v, por_id)
            if not t:
                continue
            tareas_aplicadas += 1
            uso = t.get("uso") or {}
            tokens += int(uso.get("entrada") or 0) + int(uso.get("salida") or 0)
            coste += float((uso.get("coste") or {}).get("cantidad") or 0)
        coste_del_acierto = {"tareas": tareas_aplicadas, "tokens": tokens, "coste": redondea(coste, 6)}

    # 4. Los fallos: los mensajes repetidos, que son el trabajo pendiente de verdad.
    cuenta: Counter[str] = Counter()
    for m in fallos:
        limpio = (m or "").strip()
        if limpio:
            cuenta[limpio] += 1
    fallos_lista = [{"mensaje": k, "veces": v} for k, v in sorted(cuenta.items(), key=lambda kv: -kv[1])]

    # 2b. Los grupos: las tareas que compartieron arena (dos agentes en el mismo encargo) y las
    # que fueron solas. Es el número que faltaba: «dos agentes juntos rinden más que dos solos».
    # Ojo con lo que este número NO dice: la arena se usa para los encargos difíciles, así que
    # una diferencia entre los grupos puede ser que el trabajo era más duro, no que los dos
    # agentes rinden más. Por eso se cuenta junto a los veredictos del creador y no sólo a los turnos.
    grupos: dict[str, dict] = {}
    tokens_por_grupo: dict[str, list[int]] = {}
    for t in tareas:
        nombre = "arena" if t.get("arena") else "solas"
        g = grupos.setdefault(nombre, {"grupo": nombre, "tareas": 0, "veredictos": 0, "aciertos": 0,
                                       "aciertosPorVeredicto": 0, "tokensPorTarea": 0})
        g["tareas"] += 1
        uso = t.get("uso") or {}
        tokens = tokens_por_grupo.setdefault(nombre, [0, 0])
        tokens[0] += int(uso.get("entrada") or 0) + int(uso.get("salida") or 0)
        tokens[1] += 1
    for v in veredictos:
        t = _tarea_del_veredicto(v, por_id)
        # Sin la tarea, lo dice el veredicto; uno de antes, sin la clave `arena`, no se sabe y no se cuenta.
        if not t and "arena" not in v:
            continue
        nombre = "arena" if (t.get("arena") if t else v.get("arena")) else "solas"
        g = grupos.setdefault(nombre, {"grupo": nombre, "tareas": 0, "veredictos": 0, "aciertos": 0,
                                       "aciertosPorVeredicto": 0, "tokensPorTarea": 0})
        g["veredictos"] += 1
        if v.get("exito"):
            g["aciertos"] += 1
    for g in grupos.values():
        total = g["veredictos"]
        g["aciertosPorVeredicto"] = redondea(g["aciertos"] / total) if total else 0
        tok = tokens_por_grupo.get(g["grupo"])
        g["tokensPorTarea"] = math.floor(tok[0] / tok[1] + 0.5) if tok and tok[1] else 0
    por_grupo = sorted(grupos.values(), key=lambda g: 0 if g["grupo"] == "arena" else 1)

    estados: Counter[str] = Counter()
    for t in tareas:
        estados[t.get("estado") or "lista"] += 1

    return {
        "tareas": len(tareas),
        "estados": dict(estados),
        "veredictos": {"total": len(veredictos),
                       "positivos": sum(1 for v in veredictos if v.get("exito")),
                       "negativos": sum(1 for v in veredictos if not v.get("exito"))},
        "porDia": dias,
        "porMotor": motores,
        "porGrupo": por_grupo,
        "fallos": fallos_lista,
        "costeDelAcierto": coste_del_acierto,
    }


def imprime(c: dict, por_modelo: list[dict] | None = None) -> None:
    print(f"tareas: {c['tareas']} · estados: {c['estados']}")
    v = c["veredictos"]
    print(f"veredictos del creador: {v['total']} ({v['positivos']} sí · {v['negativos']} no)")
    if c["porDia"]:
        print("\nla curva (día · aciertos):")
        for d in c["porDia"]:
            total = d["positivos"] + d["negativos"]
            print(f"  {d['dia']}  {d['aciertos']:.2f}  ({d['positivos']}/{total})")
    print("\npor motor:")
    for m in c["porMotor"]:
        print(f"  {m['motor']:12s} tareas {m['tareas']:3d} · error {m['error']:3d} ({m['fallos']} de calidad) · parada {m['parada']:3d} · "
              f"aciertos {m['aciertosPorTarea']:6.3f} · herramientas/tarea {m['herramientasPorTarea']:7.1f} · "
              f"tokens/tarea {m['tokensPorTarea']:9d} · coste {m['costePorTarea']:.6f} $")
    if por_modelo:
        print("\npor modelo:")
        for m in por_modelo:
            print(f"  {m['motor']:16s} tareas {m['tareas']:3d} · error {m['error']:3d} ({m['fallos']} de calidad) · "
                  f"tokens/tarea {m['tokensPorTarea']:9d} · coste {m['costePorTarea']:.6f} $")
    if c["costeDelAcierto"]:
        a = c["costeDelAcierto"]
        por_tarea = math.floor(a["tokens"] / a["tareas"] + 0.5) if a["tareas"] else 0
        print(f"\ncoste del acierto: {a['tareas']} tareas aplicadas · {por_tarea} tokens/tarea · "
              f"{a['coste']:.6f} $ en total")
    if c["fallos"]:
        print("\nfallos (lo que hay que arreglar):")
        for f in c["fallos"][:8]:
            print(f"  {f['veces']:3d}× {f['mensaje'][:90]}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--taller", default="~/.config/daimon-app/taller")
    ap.add_argument("--json", action="store_true", help="volcar el JSON y nada más")
    ap.add_argument("--out", default="runs/taller/curva.json")
    ap.add_argument("--por-modelo", action="store_true", help="desglosar también por modelo")
    args = ap.parse_args()

    taller = Path(args.taller).expanduser()
    if not taller.exists():
        print(f"No está el Taller en {taller}", file=sys.stderr)
        return 2
    datos = carga(taller)
    c = curva_de(datos)
    salida = ROOT / args.out
    salida.parent.mkdir(parents=True, exist_ok=True)
    salida.write_text(json.dumps(c, indent=1, ensure_ascii=False), encoding="utf-8")
    if args.json:
        print(json.dumps(c, indent=1, ensure_ascii=False))
    else:
        por_modelo = _por_campo(datos["tareas"], datos["veredictos"], "modelo") if args.por_modelo else None
        imprime(c, por_modelo)
        print(f"\nescrito: {salida}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
