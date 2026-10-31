// La hoja de estilos de los cuatro mundos. Solo lee roles (--m-*): los colores, las letras y la forma vienen de la piel
// (mundos.ts → vestirMundo). Lo que cambia por mundo es la composición y la materia, no el contenido.
export const ESTILO_MUNDOS = `
.mundo { position: relative; width: 100%; height: 100%; overflow: hidden; background: var(--m-fondo); color: var(--m-texto); font-family: var(--m-texto-f); -webkit-font-smoothing: antialiased; }
.mundo * { box-sizing: border-box; }
.mundo .m-escena { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.mundo b { font-weight: 600; }
.mundo .m-enviar { font-size: 13px; font-weight: 600; padding: 7px 14px; border-radius: 999px; background: var(--m-acento); color: var(--m-sobre-acento); white-space: nowrap; }
.mundo .m-no { font-size: 13px; padding: 7px 12px; border-radius: 999px; border: 1px solid var(--m-linea); white-space: nowrap; }

/* —— Ventanal: una ventana sobria sobre un mundo pintado —— */
[data-mundo=ventanal] .m-ventana { position: absolute; inset: 22% 15% 7%; display: grid; grid-template-rows: auto 1fr; background: var(--m-superficie); border-radius: var(--m-radio); border: 1px solid color-mix(in oklab, var(--m-texto) 9%, transparent); box-shadow: 0 50px 120px -30px rgb(0 0 0 / 0.55), 0 12px 30px -12px rgb(0 0 0 / 0.35); overflow: hidden; will-change: transform; }
[data-mundo=ventanal] .m-barra { display: flex; justify-content: space-between; align-items: center; padding: 12px 20px; border-bottom: 1px solid var(--m-linea); cursor: grab; user-select: none; touch-action: none; }
[data-mundo=ventanal] .m-barra:active { cursor: grabbing; }
[data-mundo=ventanal] .m-marca { font-family: var(--m-titulos); font-size: 19px; font-weight: 700; letter-spacing: -0.02em; }
[data-mundo=ventanal] .m-hora { font-family: var(--m-mono); font-size: 12.5px; color: var(--m-texto-2); }
[data-mundo=ventanal] .m-cuerpo { display: grid; grid-template-columns: minmax(0, 1fr) minmax(240px, 300px); min-height: 0; }
[data-mundo=ventanal] .m-charla { padding: 26px 30px; display: flex; flex-direction: column; gap: 14px; min-width: 0; overflow: hidden; }
[data-mundo=ventanal] .m-saludo { margin: 0 0 4px; font-family: var(--m-titulos); font-size: clamp(30px, 4vw, 46px); font-weight: 600; letter-spacing: -0.035em; line-height: 1; }
[data-mundo=ventanal] .m-tu { margin: 0; align-self: flex-end; max-width: 80%; padding: 10px 14px; border-radius: 16px 16px 4px 16px; background: color-mix(in oklab, var(--m-acento) 12%, var(--m-superficie)); font-size: 14.5px; }
[data-mundo=ventanal] .m-esme { margin: 0; font-size: 15px; line-height: 1.6; color: var(--m-texto); }
[data-mundo=ventanal] .m-caja { margin-top: auto; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 12px 12px 12px 16px; border-radius: 14px; border: 1px solid var(--m-linea); background: var(--m-fondo); color: var(--m-texto-2); font-size: 14px; }
[data-mundo=ventanal] .m-agentes { border-left: 1px solid var(--m-linea); padding: 22px 18px; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
[data-mundo=ventanal] .m-agente { display: grid; grid-template-columns: 10px minmax(0, 1fr); gap: 2px 10px; align-items: baseline; padding: 11px 12px; border-radius: 12px; background: var(--m-fondo); font-size: 13.5px; position: relative; overflow: hidden; }
[data-mundo=ventanal] .m-agente > span:not(.m-punto), [data-mundo=ventanal] .m-agente small { grid-column: 2; color: var(--m-texto-2); }
[data-mundo=ventanal] .m-agente small { font-family: var(--m-mono); font-size: 11.5px; }
[data-mundo=ventanal] .m-punto { width: 8px; height: 8px; border-radius: 9px; background: var(--m-texto-2); align-self: center; grid-row: 1; }
[data-mundo=ventanal] .m-agente[data-estado=trabajando] .m-punto { background: var(--m-vivo); box-shadow: 0 0 10px var(--m-vivo); }
[data-mundo=ventanal] .m-agente[data-estado=espera] .m-punto { background: #e0a030; }
[data-mundo=ventanal] .m-agente i { position: absolute; left: 0; bottom: 0; height: 2px; width: calc(var(--p) * 100%); background: var(--m-vivo); }
[data-mundo=ventanal] .m-permiso { margin-top: auto; display: grid; gap: 10px; padding: 12px; border-radius: 12px; border: 1px dashed var(--m-linea); font-size: 13px; color: var(--m-texto-2); }

/* —— Ultramar: todo impreso en una sola tinta —— */
[data-mundo=ultramar] { background: var(--m-fondo); }
[data-mundo=ultramar] .m-pliego { position: absolute; inset: 0; display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr); gap: 4%; padding: 5% 6%; }
[data-mundo=ultramar] .m-plancha { margin: 0; display: grid; grid-template-rows: 1fr auto; gap: 10px; min-height: 0; }
[data-mundo=ultramar] .m-plancha .m-escena { position: static; border: var(--m-borde) solid var(--m-texto); outline: 6px solid var(--m-superficie); outline-offset: -10px; }
[data-mundo=ultramar] figcaption { font-family: var(--m-titulos); font-style: italic; font-size: 16px; text-align: center; }
[data-mundo=ultramar] .m-columna { display: flex; flex-direction: column; gap: 14px; min-width: 0; overflow: hidden; }
[data-mundo=ultramar] .m-fecha { margin: 0; font-family: var(--m-mono); font-size: 11.5px; letter-spacing: 0.12em; text-transform: uppercase; border-bottom: var(--m-borde) solid var(--m-texto); padding-bottom: 8px; }
[data-mundo=ultramar] .m-saludo { margin: 0; font-family: var(--m-titulos); font-size: clamp(42px, 5.4vw, 76px); font-weight: 400; line-height: 0.95; letter-spacing: -0.01em; }
[data-mundo=ultramar] .m-tu, [data-mundo=ultramar] .m-esme { margin: 0; font-size: 16px; line-height: 1.55; }
[data-mundo=ultramar] .m-tu span, [data-mundo=ultramar] .m-esme span { display: block; font-family: var(--m-mono); font-size: 10.5px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--m-texto-2); margin-bottom: 2px; }
[data-mundo=ultramar] .m-esme { font-style: italic; }
[data-mundo=ultramar] .m-boletos { display: grid; gap: 8px; }
[data-mundo=ultramar] .m-boleto { display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: 2px 12px; align-items: center; padding: 8px 12px; border: var(--m-borde) dashed var(--m-texto); font-size: 13.5px; }
[data-mundo=ultramar] .m-boleto b { font-family: var(--m-titulos); font-size: 18px; font-weight: 400; grid-row: span 2; }
[data-mundo=ultramar] .m-boleto small { font-size: 12.5px; color: var(--m-texto-2); }
[data-mundo=ultramar] .m-boleto[data-estado=espera] { border-style: solid; border-color: var(--m-vivo); }
[data-mundo=ultramar] .m-boleto em { color: var(--m-vivo); font-style: normal; font-weight: 600; }
[data-mundo=ultramar] .m-semitono { width: 100%; height: 12px; fill: var(--m-texto); }
[data-mundo=ultramar] .m-caja { margin-top: auto; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 0 0; border-top: var(--m-borde) solid var(--m-texto); font-style: italic; font-family: var(--m-titulos); font-size: 18px; }
[data-mundo=ultramar] .m-enviar { border-radius: var(--m-radio); font-family: var(--m-mono); font-style: normal; letter-spacing: 0.06em; text-transform: uppercase; font-size: 12px; }

/* —— Fósforo: hecho de caracteres —— */
[data-mundo=fosforo] .m-terminal { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(640px, 82%); display: flex; flex-direction: column; gap: 14px; font-family: var(--m-mono); font-size: 13.5px; background: var(--m-fondo); padding: 22px 26px; outline: 1px solid var(--m-linea); }
[data-mundo=fosforo] .m-reloj { margin: 0; font-family: var(--m-titulos); font-size: clamp(56px, 8vw, 104px); font-weight: 600; line-height: 0.9; letter-spacing: 0.02em; }
[data-mundo=fosforo] .m-saludo { margin: 0; color: var(--m-texto-2); }
[data-mundo=fosforo] .m-log { display: grid; gap: 10px; }
[data-mundo=fosforo] .m-tu, [data-mundo=fosforo] .m-esme { margin: 0; line-height: 1.6; }
[data-mundo=fosforo] .m-tu span, [data-mundo=fosforo] .m-esme span { color: var(--m-acento); margin-right: 10px; }
[data-mundo=fosforo] .m-esme { color: var(--m-texto); }
[data-mundo=fosforo] .m-caja { display: flex; gap: 10px; align-items: center; padding: 10px 12px; border: 1px solid var(--m-texto); color: var(--m-texto-2); }
[data-mundo=fosforo] .m-prompt { color: var(--m-acento); }
[data-mundo=fosforo] .m-cursor { color: var(--m-acento); margin-left: -6px; }
[data-mundo=fosforo] .m-agentes { margin: 0; font-family: var(--m-mono); font-size: 12px; line-height: 1.7; color: var(--m-texto-2); white-space: pre; overflow-x: auto; }
[data-mundo=fosforo] .m-agentes [data-estado=trabajando] { color: var(--m-texto); }
[data-mundo=fosforo] .m-agentes [data-estado=espera] { color: var(--m-acento); }

/* —— Lámina: una mesa de ingeniería —— */
[data-mundo=lamina] { background-color: var(--m-fondo); background-image:
  linear-gradient(color-mix(in oklab, var(--m-linea) 55%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in oklab, var(--m-linea) 55%, transparent) 1px, transparent 1px),
  linear-gradient(color-mix(in oklab, var(--m-linea) 22%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in oklab, var(--m-linea) 22%, transparent) 1px, transparent 1px);
  background-size: 60px 60px, 60px 60px, 12px 12px, 12px 12px; }
[data-mundo=lamina] .m-hoja { position: absolute; inset: 4%; border: 1.5px solid var(--m-texto); display: grid; grid-template-rows: auto 1fr auto; padding: 18px 22px; gap: 12px; }
[data-mundo=lamina] .m-registro { position: absolute; width: 18px; height: 18px; }
[data-mundo=lamina] .m-registro::before, [data-mundo=lamina] .m-registro::after { content: ''; position: absolute; background: var(--m-texto); }
[data-mundo=lamina] .m-registro::before { left: 8px; top: 0; width: 1px; height: 18px; }
[data-mundo=lamina] .m-registro::after { top: 8px; left: 0; height: 1px; width: 18px; }
[data-mundo=lamina] .m-r1 { left: -10px; top: -10px; } [data-mundo=lamina] .m-r2 { right: -10px; top: -10px; } [data-mundo=lamina] .m-r3 { left: -10px; bottom: -10px; } [data-mundo=lamina] .m-r4 { right: -10px; bottom: -10px; }
[data-mundo=lamina] .m-rotulo { display: flex; justify-content: space-between; font-family: var(--m-titulos); font-size: 13px; font-weight: 600; letter-spacing: 0.14em; border-bottom: 1px solid var(--m-texto); padding-bottom: 8px; }
[data-mundo=lamina] .m-mesa { display: grid; grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.7fr); gap: 4%; min-height: 0; }
[data-mundo=lamina] .m-notas { display: flex; flex-direction: column; gap: 14px; min-width: 0; overflow: hidden; }
[data-mundo=lamina] .m-saludo { margin: 0; font-family: var(--m-titulos); font-size: clamp(30px, 3.6vw, 48px); font-weight: 600; letter-spacing: -0.01em; text-transform: uppercase; line-height: 0.95; }
[data-mundo=lamina] .m-tu, [data-mundo=lamina] .m-esme { margin: 0; font-size: 14.5px; line-height: 1.55; }
[data-mundo=lamina] .m-num { display: inline-grid; place-items: center; width: 20px; height: 20px; border-radius: 50%; border: 1px solid var(--m-texto); font-family: var(--m-mono); font-size: 11px; margin-right: 8px; vertical-align: 1px; }
[data-mundo=lamina] .m-caja { margin-top: auto; display: flex; align-items: center; gap: 10px; padding: 10px 12px; border: 1px solid var(--m-texto); background: var(--m-superficie); font-family: var(--m-mono); font-size: 13px; color: var(--m-texto-2); }
[data-mundo=lamina] .m-caja .m-enviar { margin-left: auto; border-radius: 0; font-family: var(--m-mono); text-transform: uppercase; letter-spacing: 0.08em; font-size: 11.5px; }
[data-mundo=lamina] .m-aparatos { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; align-items: center; align-content: center; min-width: 0; }
[data-mundo=lamina] .m-aparato { margin: 0; display: grid; gap: 6px; outline: none; }
[data-mundo=lamina] .m-aparato figcaption { display: grid; font-size: 12.5px; text-align: center; }
[data-mundo=lamina] .m-aparato figcaption span { font-family: var(--m-mono); font-size: 11px; color: var(--m-texto-2); text-transform: uppercase; letter-spacing: 0.06em; }
[data-mundo=lamina] .m-aparato[data-estado=espera] figcaption span { color: var(--m-vivo); }
[data-mundo=lamina] .aparato { width: 100%; height: auto; overflow: visible; }
[data-mundo=lamina] .aparato polygon, [data-mundo=lamina] .aparato polyline, [data-mundo=lamina] .aparato line, [data-mundo=lamina] .aparato circle { stroke: var(--m-texto); stroke-width: 1.1; vector-effect: non-scaling-stroke; }
[data-mundo=lamina] .aparato .cara-arriba { fill: var(--m-superficie); } [data-mundo=lamina] .aparato .cara-frente { fill: color-mix(in oklab, var(--m-superficie) 88%, var(--m-texto)); } [data-mundo=lamina] .aparato .cara-lado { fill: color-mix(in oklab, var(--m-superficie) 76%, var(--m-texto)); }
[data-mundo=lamina] .aparato .pantalla { fill: var(--m-texto); }
[data-mundo=lamina] .aparato .en-pantalla { fill: var(--m-fondo); font-family: var(--m-mono); font-size: 7.5px; }
[data-mundo=lamina] .aparato .piloto { fill: var(--m-superficie); }
[data-mundo=lamina] .aparato[data-estado=trabajando] .piloto { fill: var(--m-vivo); }
[data-mundo=lamina] .aparato[data-estado=espera] .piloto { fill: var(--m-vivo); }
[data-mundo=lamina] .aparato .placa { fill: none; stroke-dasharray: 3 3; }
[data-mundo=lamina] .aparato .cota line { stroke-width: 0.8; } [data-mundo=lamina] .aparato .cota text, [data-mundo=lamina] .aparato .llamada text { fill: var(--m-texto); font-family: var(--m-mono); font-size: 9px; stroke: none; }
[data-mundo=lamina] .aparato .llamada circle { fill: var(--m-superficie); } [data-mundo=lamina] .aparato .llamada polyline { fill: none; }
/* cerrado por defecto: la tapa baja; al pasar o enfocar, la pieza se abre (vista explosionada) con masa */
[data-mundo=lamina] .aparato .tapa { transform: translateY(26px); transition: transform 520ms cubic-bezier(0.22, 1.2, 0.36, 1); }
[data-mundo=lamina] .m-aparato:hover .tapa, [data-mundo=lamina] .m-aparato:focus-visible .tapa { transform: translateY(0); }
[data-mundo=lamina] .m-aparato:focus-visible { outline: 1.5px dashed var(--m-acento); outline-offset: 4px; }
[data-mundo=lamina] .m-cajetin { justify-self: end; border-collapse: collapse; font-family: var(--m-mono); font-size: 10.5px; }
[data-mundo=lamina] .m-cajetin th, [data-mundo=lamina] .m-cajetin td { border: 1px solid var(--m-texto); padding: 3px 8px; text-align: left; }
[data-mundo=lamina] .m-cajetin th { font-weight: 500; color: var(--m-texto-2); text-transform: uppercase; letter-spacing: 0.06em; }

@media (max-width: 760px) {
  [data-mundo=ventanal] .m-ventana { inset: 4% 4% 4%; }
  [data-mundo=ventanal] .m-cuerpo { grid-template-columns: minmax(0, 1fr); overflow: auto; }
  [data-mundo=ventanal] .m-agentes { border-left: 0; border-top: 1px solid var(--m-linea); }
  [data-mundo=ultramar] .m-pliego { grid-template-columns: minmax(0, 1fr); grid-template-rows: 34% 1fr; overflow: auto; }
  [data-mundo=fosforo] .m-terminal { width: 92%; }
  [data-mundo=lamina] .m-mesa { grid-template-columns: minmax(0, 1fr); overflow: auto; }
  [data-mundo=lamina] .m-aparatos { grid-template-columns: repeat(3, minmax(90px, 1fr)); }
}
@media (prefers-reduced-motion: reduce) { [data-mundo=lamina] .aparato .tapa { transition: none; } }
`
