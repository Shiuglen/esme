"""La curva del Taller: la terminal y la app deben dar el mismo número.

El Taller de ejemplo (`tests/fixtures/taller-curva/`) lo leen las dos pruebas: la de Python (este
fichero) y la de la app (`app/src/main/taller/curva-io.test.ts`). Las dos comparan con el mismo
`esperado.json`. Si las reglas se separan —un redondeo, un día, un estado— una de las dos se cae.
"""
from __future__ import annotations

import importlib.util
import json
import re
from datetime import datetime
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
EJEMPLO = RAIZ / "tests" / "fixtures" / "taller-curva"


def _carga_script():
    spec = importlib.util.spec_from_file_location("curva_taller", RAIZ / "scripts" / "curva_taller.py")
    mod = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return mod


curva = _carga_script()


def test_la_terminal_y_la_app_dicen_lo_mismo():
    c = curva.curva_de(curva.carga(EJEMPLO))
    esperado = json.loads((EJEMPLO / "esperado.json").read_text(encoding="utf-8"))
    assert c == esperado


def test_el_dia_es_del_creador_y_no_de_utc():
    # Las 23:30 del día 10 son las 23:30 del creador: en UTC pueden ser otro día, y ahí se cae.
    ts = int(datetime(2026, 5, 10, 23, 30).timestamp() * 1000)
    assert curva.dia_de(ts) == "2026-05-10"


def test_los_fallos_son_solo_de_las_tareas_que_estan_en_error():
    c = curva.curva_de(curva.carga(EJEMPLO))
    mensajes = [f["mensaje"] for f in c["fallos"]]
    # t3 está «trabajando» y su registro tiene un fallo: ese no cuenta.
    assert "este fallo no cuenta: la tarea no está en error" not in mensajes
    assert mensajes == ["Internal error", "Authentication required"]
    assert c["fallos"][0]["veces"] == 2


def test_el_coste_del_accierto_solo_cuenta_las_tareas_del_veredicto():
    c = curva.curva_de(curva.carga(EJEMPLO))
    # Tres «sí» cuentan (t1 se deshizo y luego se descartó; a1 se exportó y aplicó, pero es uno), y uno llegó
    # sin tarea: el coste es de los otros dos.
    assert c["veredictos"]["positivos"] == 3
    assert c["costeDelAcierto"] == {"tareas": 2, "tokens": 1350, "coste": 0.003}


def test_los_grupos_dicen_si_dos_agentes_rindieron_mas():
    # El número que faltaba: las tareas que compartieron arena (dos agentes en el mismo encargo)
    # frente a las que fueron solas, con la etiqueta del creador en cada grupo.
    c = curva.curva_de(curva.carga(EJEMPLO))
    grupos = {g["grupo"]: g for g in c["porGrupo"]}
    assert grupos["arena"]["tareas"] == 2
    assert grupos["arena"]["veredictos"] == 1      # a2 se retiró al deshacer
    assert grupos["arena"]["aciertos"] == 1
    assert grupos["arena"]["aciertosPorVeredicto"] == 1.0
    assert grupos["solas"]["tareas"] == 7
    assert grupos["solas"]["veredictos"] == 4      # con b1, descartada y borrada: su arena viaja en el veredicto
    assert grupos["solas"]["aciertosPorVeredicto"] == 0.25


def test_descartar_borra_la_tarea_y_el_no_es_del_motor_que_lo_apunto():
    """El mismo caso que curva.test.ts: antes se buscaba la tarea por la hora y el «no» caía en otra que seguía abierta."""
    abierta = {"id": "viva", "motor": "qwen-code", "inicio": 1000, "fin": None, "estado": "trabajando"}
    veredictos = [{"ts": 5000, "motor": "opencode", "modelo": "m1", "exito": False, "tarea": "borrada", "arena": None},
                  {"ts": 6000, "motor": "claude-code", "modelo": None, "exito": False}]
    c = curva.curva_de({"tareas": [abierta], "veredictos": veredictos, "fallos": []})
    motor = {m["motor"]: m for m in c["porMotor"]}
    assert motor["qwen-code"]["veredictos"] == 0
    assert (motor["opencode"]["tareas"], motor["opencode"]["veredictos"]) == (0, 1)
    assert motor["claude-code"]["veredictos"] == 1
    grupos = {g["grupo"]: g for g in c["porGrupo"]}
    assert (grupos["solas"]["tareas"], grupos["solas"]["veredictos"]) == (1, 1)
    assert "arena" not in grupos


def test_sin_datos_no_hay_curva_pero_no_se_rompe(tmp_path: Path):
    c = curva.curva_de(curva.carga(tmp_path))
    assert c["tareas"] == 0
    assert c["porDia"] == []
    assert c["porMotor"] == []
    assert c["fallos"] == []
    assert c["costeDelAcierto"] is None


def test_el_clasificador_es_el_mismo_que_el_de_la_app():
    """Los mismos casos reales que app/src/main/taller/fallos.test.ts: si una regex se separa, una de las dos cae."""
    casos = json.loads((RAIZ / "tests" / "fixtures" / "fallos" / "casos.json").read_text(encoding="utf-8"))
    for c in casos:
        assert curva.cuenta_como_fallo(c["motivo"]) is c["cuenta"], c["motivo"]


def test_los_fallos_por_motor_son_solo_los_de_calidad_y_sin_veredicto():
    """El mismo caso que curva.test.ts: la cuota y la red tienen su arreglo; la tarea con veredicto ya cuenta por él."""
    dia = int(datetime(2026, 5, 10, 12).timestamp() * 1000)

    def e(id_: str, error: str) -> dict:
        return {"id": id_, "motor": "opencode", "inicio": dia - 1000, "fin": dia + 1000, "estado": "error", "error": error}

    tareas = [e("a", "Internal error"), e("b", "Internal error: Free usage limit reached. Subscribe to OpenCode Go"),
              e("c", "getaddrinfo ETIMEOUT opencode.ai"), e("d", "Falso se negó a hacer el encargo")]
    veredictos = [{"ts": dia, "motor": "opencode", "modelo": "m", "exito": False, "tarea": "d"}]
    oc = next(m for m in curva.curva_de({"tareas": tareas, "veredictos": veredictos, "fallos": []})["porMotor"]
              if m["motor"] == "opencode")
    assert oc["error"] == 4      # los errores, todos
    assert oc["fallos"] == 1     # de calidad y sin veredicto: solo «a»
    assert oc["veredictos"] == 1


def test_las_regex_son_las_de_la_app_tal_cual():
    """Los casos sólo prueban sus mensajes: si una regex cambia en fallos.ts y no aquí, esto cae aunque ningún caso la toque."""
    ts = (RAIZ / "app" / "src" / "main" / "taller" / "fallos.ts").read_text(encoding="utf-8")
    for var, fn in [("_TEMPORAL", "esTemporal"), ("_SESION_MUERTA", "sesionMuerta"), ("_LIMITE_DE_RITMO", "limiteDeRitmo"),
                    ("_CUOTA_AGOTADA", "cuotaAgotada"), ("_NECESITA_SESION", "necesitaSesion"),
                    ("_CLAVE_RECHAZADA", "claveRechazada"), ("_DENEGADO_POR_TI", "denegadoPorTi")]:
        m = re.search(r"export function " + fn + r"\(motivo: string\): boolean \{\n(?:\s*//.*\n)*\s*return /(.*)/i\.test\(motivo\)", ts)
        assert m, f"{fn} ya no está en fallos.ts con la forma de siempre"
        assert getattr(curva, var).pattern == m.group(1).replace(r"\b", r"(?a:\b)"), fn
