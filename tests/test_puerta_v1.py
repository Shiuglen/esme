"""La puerta de la v1 leída con los registros: el ejemplo de cinco personas y los casos que deciden un día.

El ejemplo (`tests/fixtures/registro-prueba/`) es el mismo que la app comprueba contra su formato
(`app/src/main/registro-prueba.test.ts`): si el formato se separa, una de las dos pruebas se cae.
"""
from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
EJEMPLO = RAIZ / "tests" / "fixtures" / "registro-prueba"


def _carga():
    spec = importlib.util.spec_from_file_location("puerta_v1", RAIZ / "scripts" / "puerta_v1.py")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod   # las dataclasses lo buscan ahí
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return mod


pv = _carga()


def _l(dia: str, tipo: str, hora: str = "10:00", **k) -> dict:
    return {"v": 1, "t": f"{dia}T{hora}:00.000Z", "dia": dia, "tipo": tipo, **k}


def test_el_ejemplo_con_las_ayudas_no_pasa_y_sin_ellas_si():
    rutas = sorted(EJEMPLO.glob("*.jsonl"))
    con = pv.medir_puerta(rutas, pv.leer_ayudas(EJEMPLO / "ayudas.txt"))
    por = {p.nombre: p for p in con.personas}
    assert {n for n, p in por.items() if p.pasa} == {"ana", "dani"}
    assert (con.pasan, con.pasa, con.faltan_registros) == (2, False, 0)
    # bea tenía 3 días, pero el 13 la ayudó el equipo: ese día no cuenta
    assert por["bea"].dias_con_resultado == ["2026-11-09", "2026-11-11"]
    assert por["bea"].dias_con_ayuda == ["2026-11-13"]
    sin = pv.medir_puerta(rutas)
    assert (sin.pasan, sin.pasa) == (3, True)


def test_ana_cuenta_su_dia_no_la_hora_universal_y_lo_deshecho_no_cuenta():
    p = {p.nombre: p for p in pv.medir_puerta(sorted(EJEMPLO.glob("*.jsonl"))).personas}["ana"]
    # aplicó a las 00:30 de su día 11 (23:30 UTC del 10): cuenta para el 11; lo del 12 lo deshizo
    assert p.dias_con_resultado == ["2026-11-09", "2026-11-10", "2026-11-11"]
    assert (p.aplicadas, p.deshechas, p.lanzadas) == (4, 1, 4)
    assert p.volvio_al_dia_siguiente and p.resultado_al_dia_siguiente


def test_carlos_lo_de_despues_de_la_semana_no_cuenta_y_se_ven_relevo_y_fallos():
    p = {p.nombre: p for p in pv.medir_puerta(sorted(EJEMPLO.glob("*.jsonl"))).personas}["carlos"]
    assert p.dias_con_resultado == ["2026-11-09", "2026-11-10"]
    assert p.fuera_de_la_semana == ["2026-11-17"]
    assert not p.pasa
    assert p.relevos == 1
    assert p.fallos == {"app": 1, "cuota": 1}


def test_dani_las_lineas_rotas_o_de_otra_version_se_saltan_y_se_cuentan():
    p = {p.nombre: p for p in pv.medir_puerta(sorted(EJEMPLO.glob("*.jsonl"))).personas}["dani"]
    assert p.lineas_saltadas == 2
    assert p.pasa


def test_eva_volvio_pero_sin_resultado():
    p = {p.nombre: p for p in pv.medir_puerta(sorted(EJEMPLO.glob("*.jsonl"))).personas}["eva"]
    assert p.volvio_al_dia_siguiente and not p.resultado_al_dia_siguiente
    assert p.dias_con_resultado == [] and p.fallos == {"cuenta": 1}


def test_deshacer_otro_dia_retira_el_resultado_y_volver_a_aplicar_lo_devuelve():
    lineas = [
        _l("2026-11-09", "activar"),
        _l("2026-11-09", "aplicar", "11:00", tarea="t1", motor="claude", ficheros=1),
        _l("2026-11-10", "aplicar", tarea="t2", motor="claude", ficheros=1),
        _l("2026-11-11", "aplicar", tarea="t3", motor="claude", ficheros=1),
        _l("2026-11-12", "deshacer", tarea="t1", motor="claude"),   # lo del 9 ya no se conserva
        _l("2026-11-13", "aplicar", tarea="t1", motor="claude", ficheros=1),   # vuelve a aplicarlo: cuenta el 13
    ]
    p = pv.medir_persona("x", lineas)
    assert p.dias_con_resultado == ["2026-11-10", "2026-11-11", "2026-11-13"]
    assert p.pasa


def test_varios_resultados_el_mismo_dia_son_un_dia():
    lineas = [_l("2026-11-09", "aplicar", f"1{i}:00", tarea=f"t{i}", motor="claude", ficheros=1) for i in range(5)]
    p = pv.medir_persona("x", lineas)
    assert p.dias_con_resultado == ["2026-11-09"] and not p.pasa


def test_la_semana_son_siete_dias_desde_el_primero():
    lineas = [_l("2026-11-09", "activar")] + [_l(d, "aplicar", tarea=d, motor="claude", ficheros=1) for d in ("2026-11-14", "2026-11-15", "2026-11-16")]
    p = pv.medir_persona("x", lineas)
    assert p.dias_con_resultado == ["2026-11-14", "2026-11-15"]   # el 15 es el séptimo día; el 16, ya no
    assert p.fuera_de_la_semana == ["2026-11-16"]


def test_la_terminal_dice_el_veredicto_y_lo_que_falta(tmp_path, capsys):
    for n in ("ana", "dani"):
        (tmp_path / f"{n}.jsonl").write_text((EJEMPLO / f"{n}.jsonl").read_text(encoding="utf-8"), encoding="utf-8")
    assert pv.main([str(tmp_path)]) == 0
    salida = capsys.readouterr().out
    assert "2 de 2 personas (hacen falta 3). NO PASA." in salida
    assert "Faltan 3 registros de los 5." in salida
    assert "ana — ✓ pasa: 3 de 3 días" in salida
    assert pv.main([str(tmp_path), "--json"]) == 0
    datos = json.loads(capsys.readouterr().out)
    assert datos["pasan"] == 2 and datos["faltan_registros"] == 3


def test_un_prueba_jsonl_toma_el_nombre_de_su_carpeta(tmp_path):
    carpeta = tmp_path / "Bea"
    carpeta.mkdir()
    (carpeta / "prueba.jsonl").write_text(json.dumps(_l("2026-11-09", "activar")) + "\n", encoding="utf-8")
    assert [p.nombre for p in pv.medir_puerta([carpeta / "prueba.jsonl"]).personas] == ["bea"]
