"""Qué trabajos de la CI corre una PR, según los ficheros que toca (`.github/scripts/cambios.py`).

El 13-nov-2026 se acabaron los 2.000 minutos gratis de Actions del mes: cada PR corría los cuatro trabajos (unos 10
minutos facturados, Windows cuenta doble) aunque solo cambiara el diario. Ahora la app y su arranque corren si cambia la
app, y el cerebro (Linux y Windows) si cambia el cerebro. Lo que no se sabe clasificar lo corre todo: equivocarse por
exceso cuesta minutos, por defecto deja entrar un fallo.
"""
import subprocess
import sys
from pathlib import Path

GUION = Path(__file__).resolve().parents[1] / ".github" / "scripts" / "cambios.py"


def decide(*ficheros: str) -> dict[str, bool]:
    salida = subprocess.run(
        [sys.executable, str(GUION)], input="\n".join(ficheros) + "\n", capture_output=True, text=True, check=True
    ).stdout
    pares = dict(linea.split("=", 1) for linea in salida.split())
    assert set(pares) == {"app", "cerebro"}, salida
    return {k: v == "true" for k, v in pares.items()}


def test_solo_la_app():
    assert decide("app/src/renderer/App.tsx", "app/package.json") == {"app": True, "cerebro": False}


def test_solo_el_cerebro():
    assert decide("daimon/mente.py", "tests/test_mente.py") == {"app": False, "cerebro": True}
    assert decide("scripts/humo_cerebro.py") == {"app": False, "cerebro": True}


def test_solo_documentos_no_corre_nada():
    assert decide("docs/ESME.md", "docs/historial/diario.md", "README.md", "marca/logo.svg") == {"app": False, "cerebro": False}


def test_lo_que_comparten_corre_los_dos():
    assert decide("pyproject.toml") == {"app": True, "cerebro": True}
    assert decide("cerebro-requisitos.txt") == {"app": True, "cerebro": True}


def test_la_propia_ci_lo_corre_todo():
    assert decide(".github/workflows/pruebas.yml") == {"app": True, "cerebro": True}
    assert decide(".github/scripts/cambios.py") == {"app": True, "cerebro": True}


def test_el_faro_tiene_su_propia_ci():
    assert decide("faro/src/servidor.ts", "scripts/esme-versiones.mjs", ".github/workflows/faro.yml") == {"app": False, "cerebro": False}


def test_nueva_esme_tiene_su_propia_ci():
    assert decide(
        "nueva/harness/src/servidor/api-estudio-vivo.ts",
        "nueva/esme/src/v3/EsmeEstudioV3.tsx",
        ".github/workflows/nueva-esme.yml",
        ".gitleaksignore",
    ) == {"app": False, "cerebro": False}


def test_lo_desconocido_lo_corre_todo():
    assert decide("kit/paquete.ts") == {"app": True, "cerebro": True}
    assert decide("launch-esme.sh") == {"app": True, "cerebro": True}


def test_sin_lista_lo_corre_todo():
    """Si la lista de ficheros llega vacía (la API falló o algo raro), mejor gastar que dejar pasar."""
    assert decide() == {"app": True, "cerebro": True}


def test_un_docs_dentro_de_la_app_sigue_siendo_la_app():
    assert decide("app/docs/notas.md") == {"app": True, "cerebro": False}
