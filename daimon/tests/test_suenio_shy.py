"""Pruebas de Sueño Homeostático SHY v3 (`daimon/suenio.py::reescalar_homeostatico_shy`):
- Reescalado proporcional exacto de recuerdos `context` sin utilidad en recibos verificados
  para mantener la carga sináptica total dentro de `presupuesto_objetivo`.
- Inmunidad absoluta (100 % bit a bit) de `hold`, `constraint` y `baja_frecuencia_critica=True`
  (ej. cierres fiscales trimestrales/anuales).
- Protección de recuerdos `context` con utilidad demostrada en recibos sellados en verde y rechazo
  de recibos sin sello o fallidos.
- Integridad pure-stdlib (< 30 MB VmRSS, 0 numpy/onnx) y fail-closed ante NaN/negativos/bool.
"""
from __future__ import annotations

import copy
import math
import subprocess
import sys
from pathlib import Path

import pytest

from daimon.suenio import (
    VERSION_SUENIO_V3,
    reescalar_homeostatico_shy,
)


def test_shy_reescala_proporcionalmente_context_sin_utilidad_e_inmuniza_hold_constraint_y_baja_frecuencia():
    recuerdos = [
        {"id": "h-hold", "nivel": "hold", "peso": 3.0, "texto": "Jamás desplegar sin sandbox"},
        {"id": "h-constraint", "nivel": "constraint", "peso": 2.0, "texto": "Usar pnpm estricto"},
        {
            "id": "h-fiscal-q4",
            "nivel": "context",
            "peso": 1.5,
            "baja_frecuencia_critica": True,
            "texto": "Cierre fiscal trimestral modelo 303 antes del día 20",
        },
        {
            "id": "c-util-recibo",
            "nivel": "context",
            "peso": 1.5,
            "texto": "Patrón de pruebas validado en recibo verde",
        },
        {"id": "c-ruido-a", "nivel": "context", "peso": 6.0, "texto": "Nota vieja A sin uso"},
        {"id": "c-ruido-b", "nivel": "context", "peso": 3.0, "texto": "Nota vieja B sin uso"},
        {"id": "c-ruido-c", "nivel": "context", "peso": 3.0, "texto": "Nota vieja C sin uso"},
    ]
    copia_original = copy.deepcopy(recuerdos)

    # Carga total antes = 3 + 2 + 1.5 + 1.5 + 6 + 3 + 3 = 20.0
    # Fijos (inmunes + útil verificado) = 8.0; escalables = 12.0; objetivo = 12.0 -> cupo escalable = 4.0 (factor = 1/3)
    recibo_verde = {
        "recibo_id": "rec-001",
        "veredicto_ok": True,
        "sello_sha256": "a" * 64,
        "ids_memoria": ["c-util-recibo"],
    }
    res = reescalar_homeostatico_shy(
        recuerdos,
        presupuesto_objetivo=12.0,
        recibos_utiles=[recibo_verde],
    )

    # Nunca muta la entrada del llamador
    assert recuerdos == copia_original
    assert res["version_shy"] == VERSION_SUENIO_V3
    assert res["carga_antes"] == pytest.approx(20.0, abs=1e-6)
    assert res["carga_despues"] <= 12.0 + 1e-6
    assert res["presupuesto_cumplido"] is True
    assert res["presupuesto_saturado_por_inmunes"] is False

    por_id = {r["id"]: r for r in res["recuerdos"]}
    # Inmunes al 100 % exacto
    assert por_id["h-hold"]["peso"] == 3.0
    assert por_id["h-hold"]["shy_estado"] == "inmune"
    assert por_id["h-constraint"]["peso"] == 2.0
    assert por_id["h-constraint"]["shy_estado"] == "inmune"
    assert por_id["h-fiscal-q4"]["peso"] == 1.5
    assert por_id["h-fiscal-q4"]["shy_estado"] == "inmune"
    assert por_id["h-fiscal-q4"]["motivo_inmunidad"] == "baja_frecuencia_critica"

    # Recuerdo `context` respaldado por recibo verde -> protegido intacto
    assert por_id["c-util-recibo"]["peso"] == 1.5
    assert por_id["c-util-recibo"]["shy_estado"] == "util-verificado"

    # Recuerdos `context` sin utilidad -> reescalados proporcionalmente (ratio 6:3:3 -> 2:1:1)
    assert por_id["c-ruido-a"]["peso"] == pytest.approx(2.0, abs=1e-5)
    assert por_id["c-ruido-b"]["peso"] == pytest.approx(1.0, abs=1e-5)
    assert por_id["c-ruido-c"]["peso"] == pytest.approx(1.0, abs=1e-5)
    assert por_id["c-ruido-a"]["peso"] / por_id["c-ruido-b"]["peso"] == pytest.approx(2.0, abs=1e-5)
    assert set(res["inmunes_preservados"]) == {"h-hold", "h-constraint", "h-fiscal-q4"}
    assert res["utiles_preservados"] == ["c-util-recibo"]
    assert set(res["reescalados"]) == {"c-ruido-a", "c-ruido-b", "c-ruido-c"}


def test_shy_inmunidad_absoluta_incluso_bajo_presion_extrema_y_normalizacion_niveles():
    recuerdos = [
        {"id": "hold-mayus", "nivel": " HOLD ", "peso": 4.0},
        {"id": "const-mixto", "nivel": "Constraint", "peso": 3.0},
        {"id": "anual-iva", "nivel": "context", "peso": 2.0, "baja_frecuencia_critica": True},
        # Intento de colar string truthy `"false"` en baja_frecuencia_critica -> NO debe inmunizarse!
        {"id": "falso-critico", "nivel": "context", "peso": 5.0, "baja_frecuencia_critica": "false"},
        # Recibo fallido o sin sello NO debe proteger este recuerdo context
        {"id": "recibo-rojo", "nivel": "context", "peso": 5.0},
    ]
    recibos_invalidos = [
        {"recibo_id": "r-rojo", "veredicto_ok": False, "sello_sha256": "b" * 64, "ids_memoria": ["recibo-rojo"]},
        {"recibo_id": "r-sin-sello", "veredicto_ok": True, "sello_sha256": "", "ids_memoria": ["recibo-rojo"]},
    ]

    # Presupuesto menor que la suma de inmunes (5.0 < 9.0): los inmunes JAMÁS pierden peso
    res = reescalar_homeostatico_shy(
        recuerdos,
        presupuesto_objetivo=5.0,
        recibos_utiles=recibos_invalidos,
        peso_minimo=0.05,
    )
    por_id = {r["id"]: r for r in res["recuerdos"]}
    assert res["presupuesto_saturado_por_inmunes"] is True
    assert por_id["hold-mayus"]["peso"] == 4.0
    assert por_id["const-mixto"]["peso"] == 3.0
    assert por_id["anual-iva"]["peso"] == 2.0
    # Los dos context no verificados sí se comprimen al piso mínimo 0.05
    assert por_id["falso-critico"]["peso"] == pytest.approx(0.05, abs=1e-6)
    assert por_id["recibo-rojo"]["peso"] == pytest.approx(0.05, abs=1e-6)


def test_shy_sin_cambios_si_ya_cabe_en_presupuesto_y_fail_closed_entradas_invalidas():
    recuerdos = [
        {"id": "c1", "nivel": "context", "peso": 1.0},
        {"id": "c2", "nivel": "context", "peso": 2.0},
    ]
    res = reescalar_homeostatico_shy(recuerdos, presupuesto_objetivo=10.0)
    assert res["factor_escala"] == 1.0
    assert res["reescalados"] == []
    assert res["carga_despues"] == pytest.approx(3.0, abs=1e-6)

    # Entradas inválidas -> fail-closed ValueError
    with pytest.raises(ValueError):
        reescalar_homeostatico_shy(recuerdos, presupuesto_objetivo=math.nan)
    with pytest.raises(ValueError):
        reescalar_homeostatico_shy(recuerdos, presupuesto_objetivo=-1.0)
    with pytest.raises(ValueError):
        reescalar_homeostatico_shy(recuerdos, presupuesto_objetivo=True)  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        reescalar_homeostatico_shy([{"id": "malo", "peso": math.inf}], presupuesto_objetivo=5.0)
    with pytest.raises(ValueError):
        reescalar_homeostatico_shy([{"id": "neg", "peso": -0.5}], presupuesto_objetivo=5.0)


def test_shy_stdlib_puro_sin_numpy_y_bajo_rss():
    import os

    raiz_wt = str(Path(__file__).resolve().parents[2])
    codigo = (
        "import os, sys; "
        "from daimon.suenio import reescalar_homeostatico_shy; "
        "assert 'numpy' not in sys.modules; "
        "assert 'onnxruntime' not in sys.modules; "
        "r = reescalar_homeostatico_shy([{'id':'a','nivel':'context','peso':10.0}], presupuesto_objetivo=2.0); "
        "assert r['carga_despues'] <= 2.0 + 1e-6; "
        "vm_kb = next(int(l.split()[1]) for l in open('/proc/self/status') if l.startswith('VmRSS:')); "
        "assert vm_kb / 1024.0 < 30.0, f'VmRSS={vm_kb/1024.0:.2f} MB'"
    )
    env = {**os.environ, "PYTHONPATH": raiz_wt}
    proc = subprocess.run(
        [sys.executable, "-c", codigo],
        cwd=raiz_wt,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"stderr={proc.stderr} stdout={proc.stdout}"


def test_regresiones_191_5_6_7_shy_sin_recibo_verificado_contradictorios_deepcopy_y_duplicados():
    # #5: `utilidad_recibos` sin `recibo_verificado=True` + sello 64-hex NO puede evadir SHY
    spam = [
        {"id": "spam-self-claimed", "nivel": "context", "peso": 10.0, "utilidad_recibos": 5},
        {"id": "spam-sin-sello", "nivel": "context", "peso": 10.0, "utilidad_recibos": 5, "recibo_verificado": True},
        {
            "id": "util-real-inline",
            "nivel": "context",
            "peso": 2.0,
            "utilidad_recibos": 2,
            "recibo_verificado": True,
            "sello_recibo_sha256": "c" * 64,
        },
    ]
    res5 = reescalar_homeostatico_shy(spam, presupuesto_objetivo=6.0)
    por_id5 = {r["id"]: r for r in res5["recuerdos"]}
    assert por_id5["spam-self-claimed"]["shy_estado"] == "reescalado"
    assert por_id5["spam-self-claimed"]["peso"] == pytest.approx(2.0, abs=1e-5)
    assert por_id5["spam-sin-sello"]["shy_estado"] == "reescalado"
    assert por_id5["util-real-inline"]["shy_estado"] == "util-verificado"
    assert por_id5["util-real-inline"]["peso"] == 2.0

    # #6: `recibos_utiles="ab"` (str) lanza ValueError y recibo contradictorio `{veredicto_ok: False, ok: True}` se ignora
    with pytest.raises(ValueError):
        reescalar_homeostatico_shy([{"id": "a", "peso": 5.0}], presupuesto_objetivo=1.0, recibos_utiles="ab")  # type: ignore[arg-type]

    recibo_contradictorio = [
        {"veredicto_ok": False, "ok": True, "sello_sha256": "a" * 64, "ids_memoria": ["m1"]},
    ]
    res6 = reescalar_homeostatico_shy(
        [{"id": "m1", "nivel": "context", "peso": 10.0}],
        presupuesto_objetivo=2.0,
        recibos_utiles=recibo_contradictorio,
    )
    assert res6["recuerdos"][0]["shy_estado"] == "reescalado"
    assert res6["recuerdos"][0]["peso"] == pytest.approx(2.0, abs=1e-5)

    # #7: deepcopy protege estructuras anidadas del llamador e IDs duplicados lanzan ValueError
    entrada_anidada = [{"id": "n1", "nivel": "hold", "peso": 2.0, "meta": {"tags": ["orig"]}}]
    res7 = reescalar_homeostatico_shy(entrada_anidada, presupuesto_objetivo=5.0)
    res7["recuerdos"][0]["meta"]["tags"].append("MUTADO")
    assert entrada_anidada[0]["meta"]["tags"] == ["orig"]

    with pytest.raises(ValueError, match="duplicado"):
        reescalar_homeostatico_shy(
            [
                {"id": "dup", "nivel": "hold", "peso": 2.0},
                {"id": "dup", "nivel": "context", "peso": 5.0},
            ],
            presupuesto_objetivo=3.0,
        )
