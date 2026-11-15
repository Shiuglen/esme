"""Monta la portada: mete el inventario (compactado) dentro de la plantilla.

Uso: python3 construir.py <inventario.json> <carpeta_de_salida> [plantilla.src.html]
Escribe <nombre>.html (lo que se publica) y <nombre>.local.html (con esqueleto, para verla en local).
Sin plantilla usa portada.src.html.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

AQUI = Path(__file__).parent
UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-")
INTERNOS = {"ccd_turn", "ccd_session", "ccd_view", "ccd_directory", "ccd_host", "ccd_pr", "ccd_settings", "ccd_sidebar", "ccd_window", "ccd_session_mgmt", "ccd_connectors", "visualize", "mcp-registry", "scheduled-tasks"}


def corta(t: str, n: int) -> str:
    t = re.sub(r"\s+", " ", t or "").strip()
    return t if len(t) <= n else t[: n - 1].rstrip() + "…"


def main() -> None:
    inv = json.loads(Path(sys.argv[1]).read_text())
    salida = Path(sys.argv[2])
    salida.mkdir(parents=True, exist_ok=True)

    plugins = sorted(inv["plugins"], key=lambda p: (-p["usos"], -p["skills"], p["n"]))
    indice = {p["n"]: i for i, p in enumerate(plugins)}
    servidores: dict[str, int] = {}
    for m in inv["mcp_usados"]:
        if not UUID.match(m["n"]) and m["n"] not in INTERNOS:
            servidores[m["n"]] = m["u"]
    for m in inv["mcp"]:
        servidores.setdefault(m["n"], m["u"])

    def limpio(nombre: str) -> str:
        """«plugin_context7_context7» se lee «context7»."""
        if not nombre.startswith("plugin_"):
            return nombre
        partes = nombre[7:].split("_")
        return partes[0] if len(partes) == 2 and partes[0] == partes[1] else "_".join(partes)

    servidores = {limpio(k): v for k, v in servidores.items()}
    datos = {
        "g": inv["generado"],
        "t": inv["totales"],
        "pl": [[p["n"], corta(p["d"], 130), p["skills"], p["agentes"], p["usos"]] for p in plugins],
        "s": [[s["n"], indice[s["p"]], corta(s["d"], 120), s["u"], s["ult"]] for s in inv["skills"]],
        "m": sorted(servidores.items(), key=lambda kv: (-kv[1], kv[0]))[:22],
        "nat": [[x["n"], x["u"]] for x in inv["nativas"]],
        "dias": [[x["d"], x["f"]] for x in inv["dias"]],
    }
    crudo = json.dumps(datos, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    origen = Path(sys.argv[3]) if len(sys.argv) > 3 else AQUI / "portada.src.html"
    nombre = origen.name.removesuffix(".src.html")
    plantilla = origen.read_text()
    assert "<!--__DATOS__-->" in plantilla
    pagina = plantilla.replace("<!--__DATOS__-->", f'<script id="datos" type="application/json">{crudo}</script>')
    (salida / f"{nombre}.html").write_text(pagina)
    esqueleto = ('<!doctype html><html lang="es"><head><meta charset="utf-8">'
                 '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">'
                 "<style>:root{color-scheme:light;padding:env(safe-area-inset-top,0) 0 env(safe-area-inset-bottom,0)}"
                 "body{margin:0;font:14px system-ui}img{max-width:100%}[hidden]{display:none!important}</style>"
                 "</head><body>")
    (salida / f"{nombre}.local.html").write_text(esqueleto + pagina + "</body></html>")
    print(f"{nombre}.html: {len(pagina.encode()) / 1024:.0f} KB | capacidades: {len(datos['s'])} | paquetes: {len(datos['pl'])} | servidores: {len(datos['m'])}")
    print("servidores:", ", ".join(f"{k}×{v}" for k, v in datos["m"]))


if __name__ == "__main__":
    main()
