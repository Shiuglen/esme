"""Lo poco del sistema operativo que el cerebro necesita, escrito para Linux, macOS y Windows.

El cerebro usaba `fcntl` (el cerrojo de la mente) y `os.kill(pid, 0)` (¿sigue vivo quien me lanzó?).
Los dos son de Unix: en Windows, `import fcntl` no existe y el cerebro no arrancaba nunca; y
`os.kill(pid, 0)` no pregunta nada, porque allí la señal 0 es CTRL_C_EVENT. Aquí está la versión
que vale en los tres.
"""
from __future__ import annotations

import contextlib
import os
import threading
import time
from pathlib import Path

WINDOWS = os.name == "nt"
LOCK_NOMBRE = ".cerebro.lock"


class CerrojoOcupado(RuntimeError):
    """Otro proceso ya tiene el cerrojo exclusivo de esta mente."""


_ACTIVOS_LOCK = threading.Lock()
_LOCKS_RUTA: dict[Path, threading.Lock] = {}
_ACTIVOS: dict[Path, list] = {}   # ruta resuelta del .cerebro.lock -> [fd, refcount, pid]


def _lock_de_ruta(ruta: Path) -> threading.Lock:
    with _ACTIVOS_LOCK:
        lk = _LOCKS_RUTA.get(ruta)
        if lk is None:
            lk = threading.Lock()
            _LOCKS_RUTA[ruta] = lk
        return lk


def toma(fd: int) -> bool:
    """Intenta el cerrojo exclusivo del fichero abierto `fd` sin esperar. True si ya es nuestro.

    Se suelta solo al cerrar el fichero o al morir el proceso: un cerebro que se cae no deja la
    mente cerrada para siempre.
    """
    if WINDOWS:
        import msvcrt
        try:
            os.lseek(fd, 0, os.SEEK_SET)          # msvcrt cierra bytes desde la posición actual
            msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
            return True
        except OSError:
            return False
    import fcntl
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except OSError:
        return False


def suelta(fd: int) -> None:
    """Suelta el cerrojo de `toma` (si no lo tenía, no pasa nada)."""
    try:
        if WINDOWS:
            import msvcrt
            os.lseek(fd, 0, os.SEEK_SET)
            msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            fcntl.flock(fd, fcntl.LOCK_UN)
    except OSError:
        pass


def vive(pid: int) -> bool:
    """¿Existe todavía el proceso `pid`? Ante la duda, sí (mejor no apagar el cerebro por error)."""
    if pid <= 0:
        return False
    if WINDOWS:
        import ctypes
        from ctypes import wintypes
        k32 = ctypes.WinDLL("kernel32", use_last_error=True)
        k32.OpenProcess.restype = wintypes.HANDLE
        k32.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
        k32.GetExitCodeProcess.argtypes = (wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD))
        k32.CloseHandle.argtypes = (wintypes.HANDLE,)
        consulta_limitada, sigue_activo, acceso_denegado = 0x1000, 259, 5
        h = k32.OpenProcess(consulta_limitada, False, pid)
        if not h:
            return ctypes.get_last_error() == acceso_denegado   # existe, pero no nos deja mirarlo
        try:
            codigo = wintypes.DWORD()
            if not k32.GetExitCodeProcess(h, ctypes.byref(codigo)):
                return True
            return codigo.value == sigue_activo
        finally:
            k32.CloseHandle(h)
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def _ruta_lock(home_path: Path) -> Path:
    return Path(home_path).expanduser().resolve() / LOCK_NOMBRE


@contextlib.contextmanager
def cerrojo_mente(home_path: Path, *, espera: float = 0.0):
    """Cerrojo exclusivo sobre `.cerebro.lock` de `home_path`, seguro entre procesos, seguro ante
    concurrencia de hilos dentro del mismo proceso y ante `fork()` (verifica `os.getpid()`)."""
    ruta = _ruta_lock(home_path)
    lk = _lock_de_ruta(ruta)
    pid = os.getpid()
    fin = time.monotonic() + max(0.0, float(espera))
    fd_obtenido: int | None = None

    while True:
        with lk:
            entrada = _ACTIVOS.get(ruta)
            if entrada is not None and entrada[2] != pid:
                # Heredado tras fork(): el hijo no posee el cerrojo del padre
                _ACTIVOS.pop(ruta, None)
                entrada = None
            if entrada is not None:
                entrada[1] += 1
                fd_obtenido = entrada[0]
                break

            ruta.parent.mkdir(parents=True, exist_ok=True)
            fd = os.open(ruta, os.O_RDWR | os.O_CREAT, 0o600)
            if toma(fd):
                try:
                    os.ftruncate(fd, 0)
                    os.write(fd, f"{pid}\n".encode())
                except OSError:
                    pass
                _ACTIVOS[ruta] = [fd, 1, pid]
                fd_obtenido = fd
                break
            os.close(fd)

        if time.monotonic() >= fin:
            raise CerrojoOcupado(f"ya hay un cerebro usando esta mente ({home_path})")
        time.sleep(0.05)

    try:
        yield fd_obtenido
    finally:
        with lk:
            ent = _ACTIVOS.get(ruta)
            if ent is not None and ent[2] == pid:
                ent[1] -= 1
                if ent[1] <= 0:
                    _ACTIVOS.pop(ruta, None)
                    suelta(ent[0])
                    os.close(ent[0])
