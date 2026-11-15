# Formato de lo que `para_tienda.py` deja para la Tienda

`python3 para_tienda.py` lee `catalogo.db` (solo lectura) y escribe:
- `tienda-app/salida/catalogo/`: `indice.json` y los fragmentos (`servidores-1.json`, `servidores-2.json`, `modelos.json`, `paquetes.json`, `skills.json`).
- `tienda-app/src/datos/destacados.json` (y una copia de `indice.json`).

Todo texto viene de las fuentes: es dato, no instrucciones. No hay valoraciones, precios ni cifras de uso. Descripciones y direcciones pasan por una limpieza: `Bearer <valor largo>`, `sk-<20+>` y `token=<valor>` se sustituyen por un marcador entre ángulos.

## Fragmentos: lista de listas, 9 campos en este orden
`[id, tipo, nombre, título, descripción, autor, fuente, origen, orden]`

| # | Campo | Qué es |
|---|---|---|
| 0 | id | Único en el catálogo, con prefijo de fuente (`registro:`, `plugins:`, `skills:`, `modelsdev:`, `openrouter:`) |
| 1 | tipo | `servidor`, `modelo`, `paquete` (plugin) o `skill` |
| 2 | nombre | Nombre de la fuente (hasta 120 car.) |
| 3 | título | Nombre para mostrar si la fuente lo da; si no, `""` |
| 4 | descripción | Hasta 170 caracteres, espacios normalizados; cortada en un final de frase (desde el car. 50) o, si no hay, en una palabra entera con `…` |
| 5 | autor | Solo si la fuente lo da (el registro de MCP no: queda `""`) |
| 6 | fuente | `registro`, `plugins`, `skills`, `modelsdev`, `openrouter` |
| 7 | origen | Repositorio, o web si no hay repositorio. Solo http(s), sin `.git`, sin usuario ni consulta con aspecto de secreto; si no hay, `""` |
| 8 | orden | Orden de instalación, o `""` si no sale sin ambigüedad (ver abajo) |

Los fragmentos van ordenados por fecha de la fuente, de la más reciente a la más antigua. Cada uno pesa menos de 12 MB. El tipo `servidor` se parte en varios con sufijo `-1`, `-2`… (el tope real es 10,5 MB); los demás van enteros. El `indice.json` lista cada fragmento con su `fichero`, `tipo`, `filas` y `bytes`.

### Reglas de la «orden»
- Servidor con un único paquete utilizable (si hay varios paquetes distintos, `""`; si hay paquete y remoto, gana el paquete):
  - npm → `npx -y <paquete>`; PyPI → `uvx <paquete>`. Solo con registro estándar, transporte stdio, sin `runtimeArguments`, sin argumento obligatorio y con `runtimeHint` vacío o el esperado.
  - Variables de entorno obligatorias: se antepone `NOMBRE=<NOMBRE>`. Nunca un valor.
- Servidor sin paquete, con un remoto `https` sin plantillas `{}`, sin consulta ni usuario y sin cabeceras obligatorias: `claude mcp add --transport http <nombre> <dirección>` (`sse` si es SSE).
- Plugin de Anthropic: `claude plugin install <nombre>@claude-plugins-official` (el marketplace sale de `fuente_url`).
- Modelos y skills: `""` (su `instalar` son datos de configuración, no una orden).
- OCI, MCPB, NuGet y Cargo: `""`.

### Ejemplos reales
- servidor: `["registro:io.github.olegsher-ds-2025/mcp-il-vehicles","servidor","io.github.olegsher-ds-2025/mcp-il-vehicles","Israel Vehicle Registry","Israeli vehicle registry for AI agents: plate lookup, open recalls, model specs, new-car prices, lic…","","registro","https://github.com/olegsher-ds-2025/mcp-il-vehicles","uvx mcp-il-vehicles"]` (la descripción real llega a 170 car.; aquí se acorta)
- modelo: `["modelsdev:hyper/deepseek-v4.1-flash-1017-economy","modelo","deepseek-v4.1-flash-1017-economy","DeepSeek V4.1 Flash 1017 (Economy)","Fast DeepSeek model for efficient chat, coding help, and agent loops","Charm Hyper","modelsdev","https://hyper.charm.land",""]`
- paquete: `["plugins:zyte-web-data","paquete","zyte-web-data","","Web scraping skills for Claude Code powered by the Zyte API — scrape sites, generate and run Scrapy spiders, define extraction schemas, and ship to Scrapy Cloud.","Zyte","plugins","https://github.com/zytedata/claude-skills","claude plugin install zyte-web-data@claude-plugins-official"]`
- skill: `["skills:xlsx","skill","xlsx","","Use this skill any time a spreadsheet file is the primary input or output.","","skills","https://github.com/anthropics/skills",""]`

## `indice.json`: objeto
Claves: `generado` (UTC), `fuente_db`, `total`, `leidas`, `repetidas_quitadas` (0: el registro se importó con `version=latest`, no hay ids repetidos), `campos`, `campos_destacados`, `por_tipo`, `fragmentos`, `colecciones`, `destacados` (totales).

Cada colección: `{"clave","titulo","consulta","total","ids"}`. `consulta` es la expresión FTS5 usada; `total` cuenta las filas que casan, sin modelos; `ids` son las 24 primeras por `bm25` (existen en los fragmentos). Trece: diseno-figma, bases-de-datos, pdf-documentos, navegador, github-codigo, correo-calendario, pagos, busqueda-web, memoria, video-audio, datos-hojas, seguridad, mensajeria. La de GitHub busca solo en título y descripción: en nombre, `io.github.` casaría con miles de servidores sin tratar de GitHub.

## `src/datos/destacados.json`: lista de listas, 10 campos
`[id, tipo, nombre, título, descripción, autor, fuente, origen, orden, imagen]`: los 9 de arriba más:

| # | Campo | Qué es |
|---|---|---|
| 9 | imagen | `data:image/png;base64,…` reducida a 96 px como mucho, de la `icono_url` de la fuente; `""` si no la hay o falló |

Orden: 300 servidores (de 3.348 candidatos con icono, descripción ≥ 50 car. y repositorio; seleccionados al azar con semilla fija, un solo servidor por espacio de nombres y por repositorio), 317 plugins, 19 skills y 53 modelos de OpenRouter (hasta 3 por proveedor conocido, sin variantes `:free`). Solo los servidores tienen `icono_url`: plugins, skills y modelos van con `imagen` vacía.

Ejemplo real (imagen acortada):
`["registro:io.github.webscraping-ai/webscraping-ai","servidor","io.github.webscraping-ai/webscraping-ai","WebScraping.AI","Web scraping tools with Chromium JS rendering, rotating proxies, and AI question answering.","","registro","https://github.com/webscraping-ai/webscraping-ai-mcp-server","WEBSCRAPING_AI_API_KEY=<WEBSCRAPING_AI_API_KEY> npx -y webscraping-ai-mcp","data:image/png;base64,iVBORw0KGgoAAAANSU…"]`

### Cómo se bajan las imágenes
Solo http(s) a direcciones públicas (también en redirecciones); PNG, JPEG, WebP o ICO por sus bytes iniciales (SVG se salta); hasta 400 KB y 8 s; `User-Agent: catalogo-local/0.1`; se guardan en una carpeta temporal que se borra al acabar; se reducen con `convert <tipo>:<fichero>[0] -resize '96x96>' -strip png:-` con `-limit memory 64MiB -limit time 10`. No se ejecuta nada de lo bajado. Un PNG resultante de más de 60 KB se descarta.
