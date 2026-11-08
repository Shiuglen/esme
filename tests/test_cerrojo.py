"""El cerrojo de la mente y la vigilancia del padre, en el sistema en que corran las pruebas (la CI las pasa también en Windows)."""
import os
import subprocess
import sys

from daimon.cerrojo import suelta, toma, vive


def test_el_cerrojo_es_de_uno_solo(tmp_path):
    ruta = tmp_path / ".cerebro.lock"
    a = os.open(ruta, os.O_RDWR | os.O_CREAT)
    b = os.open(ruta, os.O_RDWR | os.O_CREAT)
    try:
        assert toma(a) is True
        # un segundo cerebro (otra apertura del mismo fichero) no puede tomarlo
        codigo = ("import os, sys; from daimon.cerrojo import toma; "
                  f"fd = os.open({str(ruta)!r}, os.O_RDWR); sys.exit(0 if toma(fd) else 3)")
        assert subprocess.run([sys.executable, "-c", codigo]).returncode == 3
        suelta(a)
        assert toma(b) is True       # suelto, ya es de otro
    finally:
        os.close(a); os.close(b)


def test_al_morir_el_que_lo_tenia_el_cerrojo_queda_libre(tmp_path):
    ruta = tmp_path / ".cerebro.lock"
    codigo = ("import os; from daimon.cerrojo import toma; "
              f"fd = os.open({str(ruta)!r}, os.O_RDWR | os.O_CREAT); assert toma(fd); os._exit(0)")
    assert subprocess.run([sys.executable, "-c", codigo]).returncode == 0
    fd = os.open(ruta, os.O_RDWR)
    try:
        assert toma(fd) is True
    finally:
        os.close(fd)


def test_vive_distingue_un_proceso_vivo_de_uno_muerto():
    assert vive(os.getpid()) is True
    p = subprocess.Popen([sys.executable, "-c", "pass"])
    p.wait()
    assert vive(p.pid) is False
    assert vive(0) is False
