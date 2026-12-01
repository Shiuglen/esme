"""Qué trabajos de `pruebas.yml` necesita una PR, por los ficheros que toca (uno por línea, en la entrada).

Escribe `app=true|false` y `cerebro=true|false` para `$GITHUB_OUTPUT`. La regla, por orden:
  · lo que no corre en ningún trabajo (documentos, marca) no enciende nada, ni el Faro, que tiene su propia CI (faro.yml);
  · `app/` enciende la app y su arranque; el cerebro (`daimon/`, `tests/`, `scripts/`, `mcp/`) enciende el cerebro;
  · lo que comparten los dos (el paquete del cerebro, que la app empaqueta) enciende los dos;
  · cualquier otra cosa, la propia CI incluida, lo enciende todo. Una lista vacía también.
Probado en `tests/test_ci_cambios.py`.
"""
import sys

NADA = (
    "docs/",
    "marca/",
    "README.md",
    "CLAUDE.md",
    "LICENSE",
    ".gitignore",
    ".gitleaksignore",
    ".gitleaks.toml",
    "faro/",
    "scripts/esme-versiones.mjs",
    ".github/workflows/faro.yml",
    "nueva/",
    ".github/workflows/nueva-esme.yml",
)
APP = ("app/",)
CEREBRO = ("daimon/", "tests/", "scripts/", "mcp/")
LOS_DOS = ("pyproject.toml", "cerebro-requisitos.txt")


def decide(ficheros: list[str]) -> dict[str, bool]:
    if not ficheros:
        return {"app": True, "cerebro": True}
    app = cerebro = False
    for f in ficheros:
        if f.startswith(NADA):
            continue
        if f.startswith(APP):
            app = True
        elif f.startswith(CEREBRO):
            cerebro = True
        elif f in LOS_DOS:
            app = cerebro = True
        else:
            return {"app": True, "cerebro": True}
    return {"app": app, "cerebro": cerebro}


if __name__ == "__main__":
    lista = [linea.strip() for linea in sys.stdin if linea.strip()]
    for clave, valor in decide(lista).items():
        print(f"{clave}={'true' if valor else 'false'}")
