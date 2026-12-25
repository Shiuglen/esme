"""Qué trabajos de `pruebas.yml` necesita una PR, por los ficheros que toca (uno por línea, en la entrada).

Escribe `app=true|false` y `cerebro=true|false` para `$GITHUB_OUTPUT`. La regla, por orden:
  · lo que no corre en ningún trabajo (documentos, comunidad, marca) no enciende nada, ni el Faro (faro.yml) ni nueva-esme (nueva-esme.yml);
  · `app/` enciende la app y su arranque; el cerebro (`daimon/`, `tests/`, `scripts/`, `mcp/`) enciende el cerebro;
  · lo que comparten los dos (el paquete del cerebro, que la app empaqueta) enciende los dos;
  · cualquier otra cosa, la propia CI incluida, lo enciende todo. Una lista vacía también.
Probado en `tests/test_ci_cambios.py`.
"""
import sys

NADA = (
    "docs/",
    "marca/",
    "faro/",
    "nueva/",
    ".github/ISSUE_TEMPLATE/",
    "README.md",
    "README.es.md",
    "CLAUDE.md",
    "CONTRIBUTING.md",
    "CODE_OF_CONDUCT.md",
    "SECURITY.md",
    "SUPPORT.md",
    "CHANGELOG.md",
    "LICENSE",
    "NOTICE",
    "CITATION.cff",
    ".gitignore",
    ".gitleaksignore",
    ".gitleaks.toml",
    "scripts/esme-versiones.mjs",
    ".github/FUNDING.yml",
    ".github/CODEOWNERS",
    ".github/PULL_REQUEST_TEMPLATE.md",
    ".github/dependabot.yml",
    ".github/workflows/faro.yml",
    ".github/workflows/nueva-esme.yml",
)
APP = ("app/",)
CEREBRO = ("daimon/", "tests/", "scripts/", "mcp/")
LOS_DOS = ("pyproject.toml", "cerebro-requisitos.txt")


def _es_nada(fichero: str) -> bool:
    return any(fichero.startswith(p) if p.endswith("/") else fichero == p for p in NADA)


def decide(ficheros: list[str]) -> dict[str, bool]:
    if not ficheros:
        return {"app": True, "cerebro": True}
    app = cerebro = False
    for f in ficheros:
        if _es_nada(f):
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
