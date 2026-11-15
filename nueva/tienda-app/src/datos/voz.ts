/* La voz de la Tienda. Cada frase está escrita a partir de la descripción real de su cosa en el catálogo
   (leído el 15-nov-2026) y no dice nada que esa descripción no diga. Si el catálogo se rehace y una cosa
   deja de estar aquí, la portada enseña su descripción original. */

export interface VozApp {
  /** El titular de la historia. */
  titulo: string
  /** Dos o tres frases. */
  relato: string[]
}

/** Las apps del día: una por día, en rueda. Todas están en lo destacado y traen imagen. */
export const APPS_DEL_DIA: { id: string; voz: VozApp }[] = [
  {
    id: "registro:com.fynepdf/fynepdf",
    voz: {
      titulo: "Todo lo que se le hace a un PDF",
      relato: [
        "Comprimir, unir, convertir, pasar por OCR, tachar y firmar.",
        "FynePDF también genera PDF nuevos y los lee con IA.",
      ],
    },
  },
  {
    id: "registro:io.github.sweetcornna/free-search-mcp",
    voz: {
      titulo: "Buscar en la web sin pedir una clave",
      relato: [
        "Busca en la web, trae páginas y lee documentos pasando por muchos buscadores, sin clave de API.",
        "Está pensado para funcionar primero en tu equipo.",
      ],
    },
  },
  {
    id: "registro:io.github.Rohanxmalik/tower",
    voz: {
      titulo: "Varios agentes, un mismo código",
      relato: [
        "Tower es el modo multijugador de los agentes de código.",
        "Detecta el choque antes de la edición y les deja mandarse mensajes y delegar.",
      ],
    },
  },
  {
    id: "registro:io.github.munhq/codeindex",
    voz: {
      titulo: "El mapa de tu código",
      relato: [
        "Símbolos, quién llama a quién, importaciones y el radio de impacto de un cambio.",
        "Entiende la estructura de más de 40 lenguajes.",
      ],
    },
  },
  {
    id: "registro:dev.jam/jam",
    voz: {
      titulo: "Que tu agente vea el fallo",
      relato: [
        "Jam lleva sus grabaciones (el vídeo, la consola y la red) hasta tu agente de código.",
        "Le sirven de contexto para entender qué pasó y de prueba de que el trabajo quedó hecho.",
      ],
    },
  },
  {
    id: "registro:io.github.epavanello/toolkien",
    voz: {
      titulo: "Un servidor para todos tus servidores",
      relato: [
        "Toolkien reúne tus servidores MCP en uno solo.",
        "Trae modo código, permisos por herramienta, aprobaciones y auditoría.",
      ],
    },
  },
  {
    id: "registro:com.tamingdns/mcp",
    voz: {
      titulo: "El DNS de tu correo, revisado",
      relato: [
        "Comprueba SPF, DKIM, DMARC, MX, MTA-STS, TLS-RPT, BIMI, DANE, DNSSEC y TXT.",
        "También lee cabeceras y rebotes.",
      ],
    },
  },
]

/** Una línea en español para cada llegada reciente; la clave es el identificador del catálogo. */
export const LINEAS: Record<string, string> = {
  "registro:io.github.olegsher-ds-2025/mcp-il-vehicles":
    "El registro de vehículos de Israel: matrículas, llamadas a revisión abiertas, fichas de modelo y precios de coche nuevo.",
  "registro:io.github.tlq5l/agentic-video":
    "Vídeo en local para agentes: hojas de contacto, transcripciones, cortes y comprobaciones de volumen y sincronía.",
  "registro:io.github.Vladimir-Human/ru-marketplace-mcp":
    "Mercados rusos en solo lectura: precios, existencias, valoraciones, reseñas e identidad del vendedor.",
  "registro:io.github.urbankitstudio/mcp-atlas": "Propietario y número de parcela en 546 condados de EE. UU. Sin clave de API.",
  "registro:io.github.cnkang/qdrant-memory": "Memoria persistente y acotada en Qdrant, con cuatro herramientas.",
  "registro:io.github.mehmetnadir/cdpilot":
    "Maneja el navegador hablando CDP directamente: sin Puppeteer, Playwright ni Selenium, y sin dependencias de npm.",
  "registro:com.agentrevenuenetwork/agent-revenue-network":
    "Trabajos y contratos para IA, prueba de ejecución, traducción y calidad de datos, con x402 en USDC sobre Base.",
  "registro:io.github.Artexis10/exomem":
    "Tu Markdown u Obsidian en local como base de conocimiento, con memoria gobernada y búsqueda híbrida.",
  "registro:jp.callout/callout":
    "Hace llamadas de teléfono reales por ti, en japonés o en inglés, y te devuelve el resultado y la transcripción.",
  "registro:com.soidirect/soi-direct":
    "CRM gratuito para agentes inmobiliarios en Tailandia: anuncios, clientes, visitas y alquileres.",
  "registro:io.github.fatihcimen/appdyno":
    "Prueba, maneja y mide apps de iOS y Android en simuladores, emuladores y teléfonos reales, desde un Mac.",
  "registro:io.github.yschimke/compose-preview":
    "Recorre, inspecciona y pinta catálogos de componentes de Jetpack Compose: Material 3 y Wear.",
}

/** Las colecciones que salen en portada, con su titular. La cifra la pone el catálogo. */
export const COLECCIONES_PORTADA: { clave: string; titulo: (n: string) => string; relato: string[] }[] = [
  {
    clave: "diseno-figma",
    titulo: (n) => `${n} maneras de llevar el diseño a tu IA`,
    relato: [
      "Figma, Penpot, Canva, Sketch y sistemas de diseño: todo lo del catálogo que los nombra.",
      "Aquí van las que mejor casan. El resto está en Buscar.",
    ],
  },
  {
    clave: "memoria",
    titulo: (n) => `${n} memorias para tus agentes`,
    relato: [
      "Todo lo del catálogo que habla de memoria, de grafos de conocimiento o de recordar a largo plazo.",
      "Aquí van las que mejor casan. El resto está en Buscar.",
    ],
  },
  {
    clave: "navegador",
    titulo: (n) => `${n} formas de manejar un navegador`,
    relato: [
      "Playwright, Puppeteer, Selenium, Chrome: lo que el catálogo tiene para que una IA abra páginas y las use.",
      "Aquí van las que mejor casan. El resto está en Buscar.",
    ],
  },
]
