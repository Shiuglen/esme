# El modelo local: medido, y por qué todavía no sirve (24 oct 2026)

Objetivo: evaluar **un proveedor local que nunca se agota** (inspirado en iniciativas locales como `runonweb`), corriendo directamente en el equipo.

## Lo que hay en este equipo
- **Tarjeta**: NVIDIA RTX 4050 Laptop, 6 GB de VRAM (libre: 13 MiB usados).
- **llama-server** (mise, build 11301) y un modelo descargado: `~/.local/share/llama-models/Qwen3.5-9B-abliterated-Q4_K_M.gguf` (5,63 GB).
- **OpenCode admite `OPENCODE_CONFIG_CONTENT`**: el proveedor local se le puede pasar por variable de entorno, sin tocar tu `~/.config/opencode/opencode.json` (en sus copias de seguridad ya hubo un `llamacpp` en `127.0.0.1:8080`, que se apagó).

## La medición (llama-server --fit on, contexto 8192, memoria acotada a 10 GB)
| | |
|---|---|
| Listo en | 25 s |
| VRAM usada | 13 MiB (**no usó la tarjeta**) |
| Escribe | **2,0 tokens/s** |
| Lee | 5 tokens/s |
| Calidad | la función correcta, pero ignoró «con vitest» |

**Causa**: el llama.cpp instalado es **solo CPU** (`llama-server --list-devices` → «(none)»; solo trae `libggml-cpu-*`).
**Conclusión**: así no sirve como motor del Taller (un agente lee miles de tokens por turno: a 5 tokens/s, minutos por
turno). **Siguiente paso**: un llama.cpp con GPU (Vulkan o CUDA) y volver a medir; con la tarjeta, el 9B en parte o un 4B
entero deberían ir del orden de diez veces más rápido — es una hipótesis hasta medirlo. Encendido bajo demanda y
apagado solo tras unos minutos sin uso, porque ocupa la tarjeta y la memoria (tu regla del consumo).

## runonweb, mirado por dentro
SDK MIT (★560, actualizado hoy) de módulos que corren en el navegador (WebGPU, o WASM si no hay): búsqueda por
significado (MiniLM), clasificación (Kev 0,8B/4B), voz (Kokoro, Supertonic, KittenTTS) e **imágenes** (Bonsai Image 4B,
~3,4 GB, solo WebGPU). **No es un proveedor de chat**: no le da cerebro a un agente. Lo que vale para Esme: las imágenes
en local («todos los medios»), sin servidor ni cuota.
