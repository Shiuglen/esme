#!/usr/bin/env python3
"""La puerta de la v1, leída con los registros de los probadores.

La puerta de la v1 exige: **3 de 5 personas aplican y conservan al menos un resultado en 3 días distintos de la
primera semana, sin ayuda del equipo.** Cada probador enciende en su Esme el registro local de la prueba (en la bienvenida
o en Ajustes › Sistema); la app apunta en `<datos de Esme>/registro/prueba.jsonl` cuándo abre Esme y cuándo lanza,
aplica o deshace una tarea, cuándo salta el relevo y cuándo algo falla, sin texto: ni encargos, ni rutas, ni mensajes.
El fichero no sale de su ordenador; si quiere, se lo manda al mantenedor. Este script lee esos ficheros y dice si la puerta
pasa. Cuesta 0 € y 0 tokens.

Las reglas, una a una:

- **La primera semana** de cada persona empieza el primer día de su registro (el día que lo encendió) y dura 7 días
  de su calendario.
- **El día** es el de su reloj (`dia` en cada línea), no la hora universal: lo que aplica a las 00:30 de su miércoles
  cuenta para el miércoles.
- **Conservar** es aplicar y no deshacer: si la misma tarea se deshace después (ese día u otro), ese resultado no cuenta.
- **Sin ayuda del equipo**: después de instalar, el mantenedor no ayuda; si ayuda, lo apunta en un fichero de ayudas (`persona día
  nota`, una por línea, `#` para comentarios) y ese día no cuenta para esa persona.
- Cada fichero es una persona; su nombre es el del fichero (`ana.jsonl` → ana). Un `prueba.jsonl` toma el nombre de
  su carpeta.
- Una línea rota o de una versión que este lector no conoce se salta y se cuenta: nunca tumba la lectura.

También cuenta lo que ayuda a entender el número: si volvió al día siguiente, si ese día logró un resultado, y cuántas
tareas lanzó, aplicó y deshizo, cuántos relevos y qué fallos (por clase).

Uso:
    python scripts/puerta_v1.py registros/                  # todos los .jsonl de la carpeta
    python scripts/puerta_v1.py ana.jsonl bea.jsonl --ayudas ayudas.txt
    python scripts/puerta_v1.py registros/ --json           # lo mismo, para otra máquina
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timedelta
from pathlib import Path

VERSION_REGISTRO = 1
DIAS_SEMANA = 7
DIAS_PARA_PASAR = 3
PERSONAS_PARA_PASAR = 3
PERSONAS_DE_LA_PRUEBA = 5
TIPOS = {"activar", "desactivar", "abrir", "lanzar", "aplicar", "deshacer", "relevo", "fallo"}
_DIA = re.compile(r"^\d{4}-\d{2}-\d{2}$")


@dataclass
class Persona:
    nombre: str
    primer_dia: str | None = None
    dias_con_resultado: list[str] = field(default_factory=list)   # dentro de la semana, sin los días con ayuda
    dias_con_ayuda: list[str] = field(default_factory=list)       # los que se quitaron por ayuda del equipo
    fuera_de_la_semana: list[str] = field(default_factory=list)   # resultados conservados después del día 7
    pasa: bool = False
    volvio_al_dia_siguiente: bool = False
    resultado_al_dia_siguiente: bool = False
    lanzadas: int = 0
    aplicadas: int = 0
    deshechas: int = 0
    relevos: int = 0
    fallos: dict[str, int] = field(default_factory=dict)
    lineas_saltadas: int = 0


def _linea_valida(x: object) -> dict | None:
    if not isinstance(x, dict) or x.get("v") != VERSION_REGISTRO or x.get("tipo") not in TIPOS:
        return None
    if not isinstance(x.get("dia"), str) or not _DIA.match(x["dia"]) or not isinstance(x.get("t"), str):
        return None
    try:
        date.fromisoformat(x["dia"])
        datetime.fromisoformat(x["t"].replace("Z", "+00:00"))
    except ValueError:
        return None
    if x["tipo"] in {"aplicar", "deshacer", "lanzar", "relevo"} and not isinstance(x.get("tarea"), str):
        return None
    return x


def leer_registro(ruta: Path) -> tuple[list[dict], int]:
    """Las líneas válidas, en orden de hora, y cuántas se saltaron."""
    validas: list[dict] = []
    saltadas = 0
    for linea in ruta.read_text(encoding="utf-8").splitlines():
        if not linea.strip():
            continue
        try:
            x = _linea_valida(json.loads(linea))
        except json.JSONDecodeError:
            x = None
        if x is None:
            saltadas += 1
        else:
            validas.append(x)
    validas.sort(key=lambda x: datetime.fromisoformat(x["t"].replace("Z", "+00:00")))
    return validas, saltadas


def leer_ayudas(ruta: Path | None) -> dict[str, set[str]]:
    """`persona día nota` por línea; `#` empieza un comentario."""
    ayudas: dict[str, set[str]] = {}
    if ruta is None:
        return ayudas
    for linea in ruta.read_text(encoding="utf-8").splitlines():
        partes = linea.split("#", 1)[0].split()
        if len(partes) >= 2 and _DIA.match(partes[1]):
            ayudas.setdefault(partes[0].lower(), set()).add(partes[1])
    return ayudas


def nombre_de(ruta: Path) -> str:
    return (ruta.parent.name if ruta.stem == "prueba" else ruta.stem).lower()


def medir_persona(nombre: str, lineas: list[dict], saltadas: int = 0, ayudas: set[str] | None = None) -> Persona:
    p = Persona(nombre=nombre, lineas_saltadas=saltadas)
    if not lineas:
        return p
    ayudas = ayudas or set()
    inicio = min(date.fromisoformat(x["dia"]) for x in lineas)
    fin = inicio + timedelta(days=DIAS_SEMANA - 1)
    manana = (inicio + timedelta(days=1)).isoformat()
    p.primer_dia = inicio.isoformat()

    aplicada_el: dict[str, str] = {}   # tarea → día en que se aplicó y sigue aplicada
    fallos: Counter[str] = Counter()
    for x in lineas:
        tipo = x["tipo"]
        if tipo == "lanzar":
            p.lanzadas += 1
        elif tipo == "aplicar":
            p.aplicadas += 1
            aplicada_el[x["tarea"]] = x["dia"]
        elif tipo == "deshacer":
            p.deshechas += 1
            aplicada_el.pop(x["tarea"], None)
        elif tipo == "relevo":
            p.relevos += 1
        elif tipo == "fallo":
            fallos[str(x.get("clase", "otro"))] += 1
        if x["dia"] == manana and tipo in {"abrir", "lanzar", "aplicar", "activar"}:
            p.volvio_al_dia_siguiente = True
    p.fallos = dict(sorted(fallos.items()))

    conservados = sorted(set(aplicada_el.values()))
    p.resultado_al_dia_siguiente = manana in conservados
    dentro = [d for d in conservados if date.fromisoformat(d) <= fin]
    p.fuera_de_la_semana = [d for d in conservados if date.fromisoformat(d) > fin]
    p.dias_con_ayuda = [d for d in dentro if d in ayudas]
    p.dias_con_resultado = [d for d in dentro if d not in ayudas]
    p.pasa = len(p.dias_con_resultado) >= DIAS_PARA_PASAR
    return p


@dataclass
class Puerta:
    personas: list[Persona]
    pasan: int
    pasa: bool
    faltan_registros: int


def medir_puerta(rutas: list[Path], ayudas: dict[str, set[str]] | None = None) -> Puerta:
    ayudas = ayudas or {}
    personas = []
    for ruta in rutas:
        nombre = nombre_de(ruta)
        lineas, saltadas = leer_registro(ruta)
        personas.append(medir_persona(nombre, lineas, saltadas, ayudas.get(nombre)))
    personas.sort(key=lambda p: p.nombre)
    pasan = sum(p.pasa for p in personas)
    return Puerta(personas=personas, pasan=pasan, pasa=pasan >= PERSONAS_PARA_PASAR,
                  faltan_registros=max(0, PERSONAS_DE_LA_PRUEBA - len(personas)))


def _dias(ds: list[str]) -> str:
    return ", ".join(datetime.fromisoformat(d).strftime("%d/%m") for d in ds) or "ninguno"


def _n(n: int, palabra: str) -> str:
    return f"{n} {palabra}" if n == 1 else f"{n} {palabra}s"


def informe(puerta: Puerta) -> str:
    filas = []
    for p in puerta.personas:
        if p.primer_dia is None:
            filas.append(f"· {p.nombre}: registro vacío.")
            continue
        marca = "✓ pasa" if p.pasa else "✗ no pasa"
        filas.append(f"· {p.nombre} — {marca}: {len(p.dias_con_resultado)} de {DIAS_PARA_PASAR} días con un resultado que conserva "
                     f"({_dias(p.dias_con_resultado)}), empezó el {_dias([p.primer_dia])}.")
        detalle = [f"volvió al día siguiente: {'sí' if p.volvio_al_dia_siguiente else 'no'}"
                   + (" y logró un resultado" if p.resultado_al_dia_siguiente else ""),
                   f"{_n(p.lanzadas, 'lanzada')}, {_n(p.aplicadas, 'aplicada')}, {_n(p.deshechas, 'deshecha')}, {_n(p.relevos, 'relevo')}"]
        if p.fallos:
            detalle.append("fallos: " + ", ".join(f"{n} de {c}" for c, n in p.fallos.items()))
        if p.dias_con_ayuda:
            detalle.append(f"no cuentan por ayuda del equipo: {_dias(p.dias_con_ayuda)}")
        if p.fuera_de_la_semana:
            detalle.append(f"después de la primera semana: {_dias(p.fuera_de_la_semana)}")
        if p.lineas_saltadas:
            detalle.append(f"{_n(p.lineas_saltadas, 'línea')} que no se pudo leer" if p.lineas_saltadas == 1 else f"{p.lineas_saltadas} líneas que no se pudieron leer")
        filas.append("    " + "; ".join(detalle) + ".")
    veredicto = "PASA" if puerta.pasa else "NO PASA"
    cabeza = f"La puerta de la v1: {puerta.pasan} de {len(puerta.personas)} personas (hacen falta {PERSONAS_PARA_PASAR}). {veredicto}."
    if puerta.faltan_registros:
        cabeza += f" Faltan {puerta.faltan_registros} registros de los {PERSONAS_DE_LA_PRUEBA}."
    return "\n".join([cabeza, "", *filas])


def _rutas(entradas: list[str]) -> list[Path]:
    rutas: list[Path] = []
    for e in entradas:
        r = Path(e)
        rutas.extend(sorted(r.glob("*.jsonl")) if r.is_dir() else [r])
    return rutas


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="La puerta de la v1, leída con los registros de los probadores.")
    ap.add_argument("registros", nargs="+", help="ficheros .jsonl o carpetas que los tienen")
    ap.add_argument("--ayudas", type=Path, help="las veces que el equipo ayudó: «persona día nota» por línea")
    ap.add_argument("--json", action="store_true", help="la salida en JSON")
    a = ap.parse_args(argv)
    rutas = _rutas(a.registros)
    if not rutas:
        print("No hay registros que leer.", file=sys.stderr)
        return 2
    puerta = medir_puerta(rutas, leer_ayudas(a.ayudas))
    if a.json:
        print(json.dumps(asdict(puerta), ensure_ascii=False, indent=2))
    else:
        print(informe(puerta))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
