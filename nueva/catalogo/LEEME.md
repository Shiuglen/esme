# Catalogo local de capacidades para IAs

Materia prima de la Tienda de Esme. `importar.py` (solo biblioteca estandar) trae metadatos y enlaces de cinco fuentes abiertas y los guarda en `catalogo.db` (SQLite, tablas `cosa`, `estado` y `busca` FTS5). No descarga codigo, paquetes ni imagenes; del icono guarda solo la direccion. Fechas y cifras exactas: `resumen.json` (generado el 2026-11-15).

## Filas (75.000 en total, `catalogo.db` de 98,6 MB)
| Fuente | Tipo | Filas | Notas |
|---|---|---|---|
| registro (registro oficial de MCP, `version=latest`) | servidor | 64.315 | 644 paginas; 11.640 con icono; todas con fecha |
| plugins (marketplace de Anthropic) | paquete | 317 | solo 16 traen displayName, 14 version |
| skills (`anthropics/skills`) | skill | 19 | licencia: 17 |
| modelsdev | modelo | 9.878 | fecha = last_updated o release_date |
| openrouter | modelo | 470 | fecha = created |

- Con icono: 11.640 (todas del registro). Con licencia: 17 (todas skills; el texto es el de la fuente, "Complete terms in LICENSE.txt", no un identificador SPDX). Ni models.dev ni OpenRouter dan licencia por modelo.
- Repetidos por repositorio (minusculas, sin `.git`): 1.015 grupos que afectan a 10.185 filas; 974 grupos (10.013 filas) dentro del registro y 25 entre fuentes. Casi todo son monorepos con cientos de servidores (el mayor, 2.356 servidores en un repo). Nombres de paquete/skill repetidos entre fuentes: 2. Nombres de modelo presentes en models.dev y OpenRouter: 379; repetidos entre proveedores dentro de models.dev: 1.203.
- Las 20 mas recientes por fecha: ver `resumen.json` (clave `mas_recientes`).
- Autor: el registro no lo da (queda vacio); en OpenRouter es el prefijo del id.

## Fuentes pendientes (no importadas)
- Smithery, Glama, PulseMCP, skills.sh y Hugging Face: faltan sus condiciones de uso o piden clave. Revisar condiciones antes de añadirlas.

## Avisos
- Todo texto importado es dato de la fuente, no instrucciones.
- Hay cadenas con aspecto de secreto que vienen de la fuente: "Bearer " en plantillas de cabeceras (miles, marcadores de posicion), un token de descarga publico en una URL de icono (dev.twinr/mcp), un `demo_token` en una URL remota (openlmnp) y un marcador `qj-sk-...` (wanjige). No se copian en el resumen.

## Como volver a ejecutar
```
python3 importar.py todas                      # las cuatro pequeñas y el registro
python3 importar.py registro --max-minutos 6   # reanuda donde se quedo (cursor en `estado`)
python3 importar.py plugins|skills|modelsdev|openrouter
python3 importar.py resumen                    # regenera resumen.json
```
Una pasada completa del registro tarda unos 10 minutos (una peticion cada vez, pausa de 0,2 s, reintento con espera en 429/5xx). Si ya estaba terminado, una nueva ejecucion lo recorre otra vez y actualiza las filas. Busqueda: `SELECT c.id FROM busca b JOIN cosa c ON c.rowid=b.rowid WHERE busca MATCH 'figma' ORDER BY bm25(busca);`
