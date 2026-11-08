"""La prueba de humo del cerebro: lo arranca como lo arranca la app y comprueba que se anuncia y responde.

    python scripts/humo_cerebro.py

Existe por Windows: hasta el 8-nov-2026 el cerebro no arrancaba nunca allí (importaba `fcntl`, que solo existe
en Unix) y nadie lo veía, porque todas las pruebas corrían en Linux. La CI la pasa en windows-latest.

Qué comprueba, con una mente nueva en una carpeta temporal y sin la Lente en el equipo:
  1. el cerebro arranca con el MISMO envoltorio que usa la app (se lee de app/src/main/brain-process.ts);
  2. la primera línea de su salida estándar es el anuncio {port, token} (nada se cuela antes);
  3. /health responde con ese token, y sin él no;
  4. un segundo cerebro sobre la misma mente sale con el código 3 (el cerrojo funciona);
  5. si muere quien lo lanzó (DAIMON_PARENT_PID), el cerebro se apaga solo;
  6. todo eso con la mente en una carpeta con acentos y caracteres fuera de cp1252, y el texto en UTF-8.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PLAZO = 120


def envoltorio() -> str:
    ts = (RAIZ / "app" / "src" / "main" / "brain-process.ts").read_text(encoding="utf-8")
    m = re.search(r"^const envoltorio = '(.+)'$", ts, re.M)
    if not m:
        raise SystemExit("no encuentro el envoltorio en brain-process.ts")
    return m.group(1)


def linea_con_plazo(p: subprocess.Popen, plazo: float) -> str:
    out: list[str] = []
    hilo = threading.Thread(target=lambda: out.append(p.stdout.readline()), daemon=True)
    hilo.start()
    hilo.join(plazo)
    return out[0] if out else ""


def health(port: int, token: str | None) -> int:
    req = urllib.request.Request(f"http://127.0.0.1:{port}/health",
                                 headers={"Authorization": f"Bearer {token}"} if token else {})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))   # 127.0.0.1 nunca por un proxy
    try:
        with opener.open(req, timeout=15) as r:
            return r.status if json.loads(r.read()).get("ok") is True else -1
    except urllib.error.HTTPError as e:
        return e.code


def lanzar(home: Path, padre: int | None = None) -> subprocess.Popen:
    # el mismo entorno de texto que le da la app (brain-process.ts)
    env = dict(os.environ, PYTHONPATH=str(RAIZ), ESME_MODELOS=str(home.parent / "sin-modelos"),
               PYTHONUTF8="1", PYTHONIOENCODING="utf-8")
    if padre:
        env["DAIMON_PARENT_PID"] = str(padre)
    return subprocess.Popen([sys.executable, "-c", envoltorio(), str(home)], cwd=str(home.parent),
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8",
                            errors="replace", env=env)


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")   # la consola de la CI de Windows es cp1252
    fallos: list[str] = []
    with tempfile.TemporaryDirectory(prefix="esme-humo-cerebro-") as tmp:
        # una carpeta con acentos y fuera de cp1252, como la de muchas personas (C:\Users\José…)
        home = Path(tmp) / "mente de José ✔"
        home.mkdir()
        (home / "config.json").write_text('{"encoder": "hash:32"}', encoding="utf-8")
        p = lanzar(home)
        try:
            linea = linea_con_plazo(p, PLAZO)
            try:
                anuncio = json.loads(linea)
                port, token = int(anuncio["port"]), str(anuncio["token"])
            except (ValueError, KeyError, TypeError):
                p.kill()
                err = p.communicate(timeout=10)[1]
                print(f"✘ la primera línea no es el anuncio: {linea!r}\n--- salida de errores ---\n{err}")
                return 1
            print(f"anuncio: puerto {port}")
            if health(port, token) != 200:
                fallos.append("/health no responde con el token")
            if health(port, None) != 401:
                fallos.append("/health responde sin token")
            segundo = lanzar(home)
            try:
                codigo = segundo.wait(PLAZO)
            except subprocess.TimeoutExpired:
                segundo.kill(); codigo = None
            if codigo != 3:
                fallos.append(f"un segundo cerebro sobre la misma mente salió con {codigo}, no con 3")
        finally:
            p.terminate()
            try:
                p.wait(15)
            except subprocess.TimeoutExpired:
                p.kill()

        # 5) un padre que muere: el cerebro se apaga solo
        padre = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(600)"])
        hijo = lanzar(home, padre=padre.pid)
        try:
            if not linea_con_plazo(hijo, PLAZO).strip().startswith("{"):
                fallos.append("con DAIMON_PARENT_PID el cerebro no se anunció")
            else:
                padre.kill(); padre.wait()
                try:
                    hijo.wait(30)
                except subprocess.TimeoutExpired:
                    fallos.append("el cerebro siguió vivo 30 s después de morir quien lo lanzó")
        finally:
            for x in (padre, hijo):
                if x.poll() is None:
                    x.kill()
            time.sleep(0.5)

    if fallos:
        print("✘ el cerebro no arranca bien:\n" + "\n".join(f"  · {f}" for f in fallos))
        return 1
    print("✔ el cerebro arranca con el envoltorio de la app, se anuncia en la primera línea, responde con su token,"
          " no deja entrar a un segundo cerebro y se apaga si muere quien lo lanzó.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
