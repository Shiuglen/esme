"""Lo poco del sistema operativo que el cerebro necesita, escrito para Linux, macOS y Windows.

El cerebro usaba `fcntl` (el cerrojo de la mente) y `os.kill(pid, 0)` (¿sigue vivo quien me lanzó?).
Los dos son de Unix: en Windows, `import fcntl` no existe y el cerebro no arrancaba nunca; y
`os.kill(pid, 0)` no pregunta nada, porque allí la señal 0 es CTRL_C_EVENT. Aquí está la versión
que vale en los tres.
"""
from __future__ import annotations

import os

WINDOWS = os.name == "nt"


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
