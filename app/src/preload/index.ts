// Puente seguro entre la interfaz y el proceso main: solo estas funciones, nada de Node en el renderer.
import { contextBridge, ipcRenderer, webFrame } from 'electron'

const on = (channel: string, fn: (...a: unknown[]) => void) => {
  const h = (_e: unknown, ...a: unknown[]) => fn(...a)
  ipcRenderer.on(channel, h)
  return () => { ipcRenderer.removeListener(channel, h) }
}

// La edición llega en los argumentos de la ventana: así la ventana la sabe desde el primer fotograma (Esme Dev pinta su
// cielo de hora azul sin pintar antes el de tu Esme).
const EDICION_ACTUAL = process.argv.includes('--esme-edicion=esme-dev') ? 'esme-dev' : 'esme'

contextBridge.exposeInMainWorld('daimon', {
  brain: { info: () => ipcRenderer.invoke('brain:info'), onChange: (fn: (i: unknown) => void) => on('brain:changed', fn) },
  lanzador: {
    ocultar: () => ipcRenderer.send('lanzador:ocultar'), abrirEsme: (x: unknown) => ipcRenderer.send('lanzador:abrirEsme', x),
    encargar: (t: string, etiquetas?: string[], carpeta?: string | null) => ipcRenderer.invoke('lanzador:encargar', t, etiquetas, carpeta ?? null), onAbierto: (fn: () => void) => on('lanzador:abierto', () => fn()),
    // al suscribirse, la ventana avisa de que ya puede ir a un sitio: lo pedido mientras cargaba (pulsar un aviso con la ventana
    // cerrada la abre de cero) espera en el proceso principal hasta aquí
    onIr: (fn: (x: unknown) => void) => { const quitar = on('lanzador:ir', (x) => fn(x)); ipcRenderer.send('ventana:lista'); return quitar },
    alternar: () => ipcRenderer.send('lanzador:alternar'), estado: () => ipcRenderer.invoke('lanzador:estado'),
  },
  // La mente se habla por el proceso principal: la ventana nunca lleva el token ni abre un flujo del cerebro.
  mente: {
    agentes: () => ipcRenderer.invoke('mente:agentes'), conectar: (id: string, si: boolean) => ipcRenderer.invoke('mente:conectar', id, si),
    salud: () => ipcRenderer.invoke('mente:salud'),
    rumbo: () => ipcRenderer.invoke('mente:rumbo'),
    rumboMover: (accion: string, datos: unknown) => ipcRenderer.invoke('mente:rumbo:mover', accion, datos),
    recuerdos: (q: string, limit: number) => ipcRenderer.invoke('mente:recuerdos', q, limit),
    recordar: (query: string, o: unknown) => ipcRenderer.invoke('mente:recordar', query, o),
    escribir: (texto: string, kind: string, o?: unknown) => ipcRenderer.invoke('mente:escribir', texto, kind, o),
    // Los hechos (daimon/hechos.py): lo que vale hoy, su historia, lo que valía en una fecha y lo que decides.
    hechos: (o?: unknown) => ipcRenderer.invoke('mente:hechos', o),
    hechoHistoria: (n: number) => ipcRenderer.invoke('mente:hechos:historia', n),
    hechosEn: (cuando: string, o?: unknown) => ipcRenderer.invoke('mente:hechos:en', cuando, o),
    hechoMover: (n: number, accion: string) => ipcRenderer.invoke('mente:hechos:mover', n, accion),
    // Los episodios (daimon/episodios.py): cómo acabó cada tarea, y las parecidas a lo que vas a pedir.
    episodios: (o?: unknown) => ipcRenderer.invoke('mente:episodios', o),
    parecidas: (texto: string, o?: unknown) => ipcRenderer.invoke('mente:episodios:parecidas', texto, o),
    feedback: (ids: string[], useful: boolean, query: string) => ipcRenderer.invoke('mente:feedback', ids, useful, query),
    olvidar: (id: string) => ipcRenderer.invoke('mente:olvidar', id),
    ingerir: (paths: string[]) => ipcRenderer.invoke('mente:ingerir', paths),
    historialElegir: () => ipcRenderer.invoke('mente:historial:elegir'),
    historialTraer: (respuestas: boolean) => ipcRenderer.invoke('mente:historial:traer', respuestas),
    atlas: () => ipcRenderer.invoke('mente:atlas'),
    espejo: (ruta: string, motivo: string) => ipcRenderer.invoke('mente:espejo', ruta, motivo),
    espejoComparar: (ruta: string, contra: string) => ipcRenderer.invoke('mente:espejo:comparar', ruta, contra),
    repeticiones: () => ipcRenderer.invoke('mente:repeticiones'),
    necesidad: () => ipcRenderer.invoke('mente:necesidad'),
    tallerEncargos: () => ipcRenderer.invoke('mente:tallerEncargos'),
    tallerEncargoResponder: (id: string, decision: string) => ipcRenderer.invoke('mente:tallerEncargoResponder', id, decision),
    memoria: (id: string) => ipcRenderer.invoke('mente:memoria', id),
    oir: (pcm: ArrayBuffer, idioma: string) => ipcRenderer.invoke('mente:oir', pcm, idioma),
    decir: (texto: string) => ipcRenderer.invoke('mente:decir', texto),
    copiarEntrada: () => ipcRenderer.invoke('mente:copiarEntrada'),
    eventos: () => ipcRenderer.invoke('mente:eventos'),
    eventosParar: () => ipcRenderer.invoke('mente:eventos:parar'),
    onEvento: (fn: (e: unknown) => void) => on('mente:evento', fn),
  },
    salud: () => ipcRenderer.invoke('mente:salud'),
    rumbo: () => ipcRenderer.invoke('mente:rumbo'),
    rumboMover: (accion: string, datos: unknown) => ipcRenderer.invoke('mente:rumbo:mover', accion, datos),
  skills: {
    catalogo: () => ipcRenderer.invoke('skills:catalogo'), vistaPrevia: (id: string) => ipcRenderer.invoke('skills:vistaPrevia', id),
    instalar: (id: string, agentes: string[], conScripts: boolean) => ipcRenderer.invoke('skills:instalar', id, agentes, conScripts), desinstalar: (id: string) => ipcRenderer.invoke('skills:desinstalar', id),
    propuesta: (p: { nombre: string; descripcion: string; cuerpo: string; agentes: string[]; herramientas?: string }) => ipcRenderer.invoke('skills:propuesta', p),
  },
  forja: { de: (id: string) => ipcRenderer.invoke('forja:de', id), instalar: (id: string) => ipcRenderer.invoke('forja:instalar', id), probar: (id: string) => ipcRenderer.invoke('forja:probar', id), encargar: (n: string, nombre?: string, agente?: string) => ipcRenderer.invoke('forja:encargar', n, nombre, agente) },
  herramientas: {
    buscar: (q: string) => ipcRenderer.invoke('herramientas:buscar', q), conectadas: () => ipcRenderer.invoke('herramientas:conectadas'),
    conectar: (f: unknown, v: unknown) => ipcRenderer.invoke('herramientas:conectar', f, v),
    alternar: (slug: string, activa: boolean) => ipcRenderer.invoke('herramientas:alternar', slug, activa), quitar: (slug: string) => ipcRenderer.invoke('herramientas:quitar', slug),
    busqueda: () => ipcRenderer.invoke('herramientas:busqueda'), ponerBusqueda: (o: unknown) => ipcRenderer.invoke('herramientas:ponerBusqueda', o),
    // lo medido de cada servidor MCP, lo que cambió desde que lo aprobaste y sus interfaces (src/main/herramientas/mcp)
    ficha: (slug: string) => ipcRenderer.invoke('herramientas:ficha', slug), cambios: (slug: string) => ipcRenderer.invoke('herramientas:cambios', slug),
    aprobar: (slug: string) => ipcRenderer.invoke('herramientas:aprobar', slug), apps: (slug: string) => ipcRenderer.invoke('herramientas:apps', slug),
    recursoApp: (slug: string, uri: string) => ipcRenderer.invoke('herramientas:recursoApp', slug, uri),
  },
  ajustes: { alCerrar: () => ipcRenderer.invoke('ajustes:alCerrar'), ponerAlCerrar: (v: string) => ipcRenderer.invoke('ajustes:ponerAlCerrar', v) },
  // Esme sin ti (src/main/fondo): sigue con la ventana cerrada, arranca con el ordenador, retoma lo cortado y avisa
  fondo: {
    estado: () => ipcRenderer.invoke('fondo:estado'), ajustar: (c: unknown) => ipcRenderer.invoke('fondo:ajustar', c),
    onCambio: (fn: (e: unknown) => void) => on('fondo:estado', (e) => fn(e)),
  },
  // Mejorarse de noche (src/main/taller-nocturno): prueba un cambio en sí misma con una IA gratis o local y lo deshaces
  noche: {
    estado: () => ipcRenderer.invoke('noche:estado'), ajustar: (c: unknown) => ipcRenderer.invoke('noche:ajustar', c),
    deshacer: () => ipcRenderer.invoke('noche:deshacer'), ahora: () => ipcRenderer.invoke('noche:ahora'), parar: () => ipcRenderer.invoke('noche:parar'),
    onCambio: (fn: (e: unknown) => void) => on('noche:estado', (e) => fn(e)), onAviso: (fn: (a: unknown) => void) => on('noche:aviso', (a) => fn(a)),
  },
  // Investigar comprobado (src/main/investigar): cada cita, buscada letra a letra en su fuente; se puede volver a mirar
  investigar: {
    empezar: (p: unknown) => ipcRenderer.invoke('investigar:empezar', p), estado: (id: string) => ipcRenderer.invoke('investigar:estado', id),
    lista: () => ipcRenderer.invoke('investigar:lista'), parar: (id: string) => ipcRenderer.invoke('investigar:parar', id),
    recomprobar: (id: string) => ipcRenderer.invoke('investigar:recomprobar', id),
    preferencias: () => ipcRenderer.invoke('investigar:preferencias'), ajustar: (c: unknown) => ipcRenderer.invoke('investigar:ajustar', c),
    onProgreso: (fn: (p: unknown) => void) => on('investigar:progreso', (p) => fn(p)), onFin: (fn: (e: unknown) => void) => on('investigar:fin', (e) => fn(e)),
  },
  // Dónde trabaja cada tarea (src/main/donde): tu ordenador, un contenedor, tu servidor por ssh o una nube con tu clave
  donde: {
    lista: () => ipcRenderer.invoke('donde:lista'), anadir: (l: unknown) => ipcRenderer.invoke('donde:anadir', l),
    quitar: (id: string) => ipcRenderer.invoke('donde:quitar', id), probar: (id: string) => ipcRenderer.invoke('donde:probar', id),
    elegir: (id: string | null) => ipcRenderer.invoke('donde:elegir', id),
  },
  // Revisión con prueba (src/main/revision): pruebas en base y cabeza, una IA de otro laboratorio, líneas reales
  revision: {
    empezar: (e: unknown, o?: unknown) => ipcRenderer.invoke('revision:empezar', e, o), estado: (id: string) => ipcRenderer.invoke('revision:estado', id),
    lista: () => ipcRenderer.invoke('revision:lista'), publicar: (id: string) => ipcRenderer.invoke('revision:publicar', id),
    onProgreso: (fn: (p: unknown) => void) => on('revision:progreso', (p) => fn(p)),
  },
  // Imagen, voz y vídeo con su recibo (src/main/medios): sin «confirmado» solo da el precio
  medios: {
    proveedores: () => ipcRenderer.invoke('medios:proveedores'), crear: (p: unknown) => ipcRenderer.invoke('medios:crear', p),
    estado: (id: string) => ipcRenderer.invoke('medios:estado', id), comprobar: (ruta: string, pedido: string, o?: unknown) => ipcRenderer.invoke('medios:comprobar', ruta, pedido, o),
    preferencias: () => ipcRenderer.invoke('medios:preferencias'), ajustar: (c: unknown) => ipcRenderer.invoke('medios:ajustar', c),
    onProgreso: (fn: (e: unknown) => void) => on('medios:progreso', (e) => fn(e)),
  },
  // Hablar con Esme (src/main/voz): el micro lo captura la ventana y manda los trozos; lo que actúa espera tu «sí»
  voz: {
    disponible: () => ipcRenderer.invoke('voz:disponible'), preferencias: () => ipcRenderer.invoke('voz:preferencias'), ajustar: (c: unknown) => ipcRenderer.invoke('voz:ajustar', c),
    empezar: () => ipcRenderer.invoke('voz:empezar'), audio: (id: string, trozo: unknown, muestreo?: number) => ipcRenderer.send('voz:audio', id, trozo, muestreo),
    onEvento: (fn: (e: unknown) => void) => on('voz:evento', (e) => fn(e)), confirmar: (id: string, token: string, si: boolean) => ipcRenderer.invoke('voz:confirmar', id, token, si),
    parar: (id: string) => ipcRenderer.invoke('voz:parar', id), transcribir: (audio: Uint8Array, o?: unknown) => ipcRenderer.invoke('voz:transcribir', audio, o), medidas: () => ipcRenderer.invoke('voz:medidas'),
  },
  // Las reglas de tu organización, firmadas, y su registro encadenado (src/main/empresa)
  empresa: {
    estado: () => ipcRenderer.invoke('empresa:estado'), cargarPolitica: (texto: string, huella?: string) => ipcRenderer.invoke('empresa:cargarPolitica', texto, huella),
    quitar: () => ipcRenderer.invoke('empresa:quitar'), gasto: () => ipcRenderer.invoke('empresa:gasto'),
    auditoria: (o?: { desde?: number; hasta?: number }) => ipcRenderer.invoke('empresa:auditoria', o ?? {}),
    verificarAuditoria: () => ipcRenderer.invoke('empresa:verificarAuditoria'),
    exportar: (formato: 'jsonl' | 'csv', ruta?: string) => ipcRenderer.invoke('empresa:exportar', formato, ruta),
  },
  // Documentos, hojas y diapositivas (src/main/documentos): cada entrega vuelta a abrir y con su recibo
  documentos: {
    crear: (p: unknown) => ipcRenderer.invoke('documentos:crear', p), leer: (ruta: string) => ipcRenderer.invoke('documentos:leer', ruta),
    comprobar: (ruta: string, esperado?: unknown) => ipcRenderer.invoke('documentos:comprobar', ruta, esperado),
    libreoffice: () => ipcRenderer.invoke('documentos:libreoffice'),
    preferencias: () => ipcRenderer.invoke('documentos:preferencias'), ajustar: (c: unknown) => ipcRenderer.invoke('documentos:ajustar', c),
  },
  // El navegador de verdad (src/main/navegador): por referencias, aislado, con permiso y con rastro comprobable
  navegador: {
    abrir: (p: unknown) => ipcRenderer.invoke('navegador:abrir', p), foto: (p?: unknown) => ipcRenderer.invoke('navegador:foto', p),
    actuar: (p: unknown) => ipcRenderer.invoke('navegador:actuar', p), comprobar: (p: unknown) => ipcRenderer.invoke('navegador:comprobar', p),
    recibo: (s?: string) => ipcRenderer.invoke('navegador:recibo', s), rastro: (s?: string) => ipcRenderer.invoke('navegador:rastro', s),
    sesiones: () => ipcRenderer.invoke('navegador:sesiones'), cerrar: (s?: string) => ipcRenderer.invoke('navegador:cerrar', s),
    preferencias: () => ipcRenderer.invoke('navegador:preferencias'), ajustar: (c: unknown) => ipcRenderer.invoke('navegador:ajustar', c),
  },
  // El escritorio aislado (src/main/escritorio): otra pantalla que maneja una IA con visión, con permiso y rastro
  escritorio: {
    disponible: () => ipcRenderer.invoke('escritorio:disponible'), abrir: (p?: unknown) => ipcRenderer.invoke('escritorio:abrir', p),
    captura: (id: string) => ipcRenderer.invoke('escritorio:captura', id), accion: (id: string, a: unknown, o?: unknown) => ipcRenderer.invoke('escritorio:accion', id, a, o),
    usar: (p: unknown) => ipcRenderer.invoke('escritorio:usar', p), rastro: (id: string) => ipcRenderer.invoke('escritorio:rastro', id),
    cerrar: (id: string) => ipcRenderer.invoke('escritorio:cerrar', id), onPaso: (fn: (a: unknown) => void) => on('escritorio:paso', (a) => fn(a)),
    preferencias: () => ipcRenderer.invoke('escritorio:preferencias'), ajustar: (c: unknown) => ipcRenderer.invoke('escritorio:ajustar', c),
  },
  // La puerta de fuera (src/main/puerta): otras IAs piden «hazlo comprobado» por MCP o A2A; aquí se enciende y se dan llaves
  puerta: {
    estado: () => ipcRenderer.invoke('puerta:estado'), ajustar: (c: unknown) => ipcRenderer.invoke('puerta:ajustar', c),
    clientes: () => ipcRenderer.invoke('puerta:clientes'), nuevoCliente: (nombre: string) => ipcRenderer.invoke('puerta:nuevo-cliente', nombre),
    quitarCliente: (id: string) => ipcRenderer.invoke('puerta:quitar-cliente', id),
    instrucciones: (programa: string, token?: string) => ipcRenderer.invoke('puerta:instrucciones', programa, token),
    conectar: (programa: string) => ipcRenderer.invoke('puerta:conectar', programa),
    onCambio: (fn: (e: unknown) => void) => on('puerta:estado', (e) => fn(e)),
  },
  // Telegram y ntfy (src/main/mensajeria): tareas, permisos con botón y avisos en el móvil; el token, al llavero
  mensajeria: {
    estado: () => ipcRenderer.invoke('mensajeria:estado'), conectarTelegram: (token: string) => ipcRenderer.invoke('mensajeria:conectar', token),
    desconectarTelegram: () => ipcRenderer.invoke('mensajeria:desconectar'), codigo: () => ipcRenderer.invoke('mensajeria:codigo'),
    desvincular: (huella: string) => ipcRenderer.invoke('mensajeria:desvincular', huella), preferencias: () => ipcRenderer.invoke('mensajeria:preferencias'),
    ajustar: (c: unknown) => ipcRenderer.invoke('mensajeria:ajustar', c), probar: () => ipcRenderer.invoke('mensajeria:probar'),
    onCambio: (fn: (e: unknown) => void) => on('mensajeria:estado', (e) => fn(e)),
  },
  presion: { ahora: () => ipcRenderer.invoke('uso:presion'), parar: (pid: number) => ipcRenderer.invoke('uso:parar', pid) },
  ventana: { plataforma: process.platform, colores: (c: { fondo: string; simbolos: string }) => ipcRenderer.send('ventana:colores', c),
    // el tamaño de una piel: el zoom de verdad de la ventana (como Ctrl +), entre 85 % y 120 %
    zoom: (f: number) => webFrame.setZoomFactor(Math.min(1.2, Math.max(0.85, f))) },
  providers: { list: () => ipcRenderer.invoke('providers:list'), models: (id: string) => ipcRenderer.invoke('models:list', id) },
  keys: {
    status: () => ipcRenderer.invoke('keys:status'),
    set: (id: string, v: string) => ipcRenderer.invoke('keys:set', id, v),
    remove: (id: string) => ipcRenderer.invoke('keys:remove', id),
    probar: (id: string) => ipcRenderer.invoke('keys:probar', id),
  },
  chat: {
    juicio: (util: boolean) => ipcRenderer.invoke('chat:juicio', util),
    start: (req: unknown) => ipcRenderer.invoke('chat:start', req),
    stop: (id: string) => ipcRenderer.invoke('chat:stop', id),
    onChunk: (id: string, fn: (d: string) => void) => on(`chat:chunk:${id}`, (d) => fn(d as string)),
    onPensamiento: (id: string, fn: (d: string) => void) => on(`chat:pensamiento:${id}`, (d) => fn(d as string)),
    onDone: (id: string, fn: () => void) => on(`chat:done:${id}`, () => fn()),
    onError: (id: string, fn: (m: string) => void) => on(`chat:error:${id}`, (m) => fn(m as string)),
    onUsage: (id: string, fn: (u: unknown) => void) => on(`chat:usage:${id}`, (u) => fn(u)),
    onPaso: (id: string, fn: (p: unknown) => void) => on(`chat:paso:${id}`, (p) => fn(p)),
    onPermiso: (id: string, fn: (p: unknown) => void) => on(`chat:permiso:${id}`, (p) => fn(p)),
    responder: (chat: string, llamada: string, r: string) => ipcRenderer.invoke('chat:responder', chat, llamada, r),
  },
  // El enchufe universal (src/main/enchufe): todo models.dev con tu clave, tus direcciones (con su idioma averiguado) y los
  // servidores de modelos de este ordenador, encontrados solos. Las claves entran y nunca salen.
  enchufe: {
    lista: () => ipcRenderer.invoke('enchufe:lista'),
    conectar: (o: { id: string; clave?: string; campos?: Record<string, string> }) => ipcRenderer.invoke('enchufe:conectar', o),
    desconectar: (id: string) => ipcRenderer.invoke('enchufe:desconectar', id), probar: (id: string) => ipcRenderer.invoke('enchufe:probar', id),
    automatica: (id: string, si: boolean) => ipcRenderer.invoke('enchufe:automatica', id, si),
    detectar: (url: string, clave?: string) => ipcRenderer.invoke('enchufe:detectar', url, clave),
    anadir: (o: { url: string; nombre?: string; clave?: string; dialecto?: string }) => ipcRenderer.invoke('enchufe:anadir', o),
    quitar: (id: string) => ipcRenderer.invoke('enchufe:quitar', id),
    locales: (refrescar?: boolean) => ipcRenderer.invoke('enchufe:locales', refrescar),
    modelos: (id: string) => ipcRenderer.invoke('enchufe:modelos', id), dialectos: () => ipcRenderer.invoke('enchufe:dialectos'),
  },
  catalogo: { proveedores: () => ipcRenderer.invoke('catalogo:proveedores'), modelos: (id: string) => ipcRenderer.invoke('catalogo:modelos', id), origen: () => ipcRenderer.invoke('catalogo:origen') },
  uso: {
    estado: () => ipcRenderer.invoke('uso:estado'),
    resumen: (desde: number, hasta: number) => ipcRenderer.invoke('uso:resumen', desde, hasta),
    presupuesto: (p: unknown) => ipcRenderer.invoke('uso:presupuesto', p),
    externo: () => ipcRenderer.invoke('uso:externo'),
    onConsumo: (fn: (c: unknown) => void) => on('uso:consumo', (c) => fn(c)),
    onAlerta: (fn: (e: unknown) => void) => on('uso:alerta', (e) => fn(e)),
  },
  motores: { detectar: () => ipcRenderer.invoke('motores:detectar') },
  conexiones: {
    lista: () => ipcRenderer.invoke('conexiones:lista'),
    refrescar: () => ipcRenderer.invoke('conexiones:refrescar'),
    onCambio: (fn: () => void) => on('conexiones:cambio', () => fn()),
  },
  plantilla: {
    proponer: (prompt: string, modelo?: string) => ipcRenderer.invoke('plantilla:proponer', prompt, modelo),
    lista: () => ipcRenderer.invoke('plantilla:usuario:lista'),
    guardar: (id: string, pl: unknown) => ipcRenderer.invoke('plantilla:usuario:guardar', id, pl),
    quitar: (id: string) => ipcRenderer.invoke('plantilla:usuario:quitar', id),
  },
  lienzo: {
    leer: (p: string) => ipcRenderer.invoke('lienzo:leer', p),
    guardar: (p: string, canvas: string, rechazadas: string) => ipcRenderer.invoke('lienzo:guardar', p, canvas, rechazadas),
    apartar: (p: string) => ipcRenderer.invoke('lienzo:apartar', p),
  },
  pieles: {
    listar: () => ipcRenderer.invoke('pieles:listar'),
    guardar: (piel: unknown, o: unknown) => ipcRenderer.invoke('pieles:guardar', piel, o),
    borrar: (id: string) => ipcRenderer.invoke('pieles:borrar', id),
  },
  tienda: {
    deseos: () => ipcRenderer.invoke('tienda:deseos'),
    colores: (url: string) => ipcRenderer.invoke('tienda:colores', url),
    paletas: () => ipcRenderer.invoke('tienda:paletas'),
    mirar: (urls: string[]) => ipcRenderer.invoke('tienda:mirar', urls),
    onPaleta: (fn: (p: { url: string; colores: string[]; titulo: string }) => void) => on('tienda:paleta', (e) => fn(e as { url: string; colores: string[]; titulo: string })), catalogo: () => ipcRenderer.invoke('tienda:catalogo') },
  // La puerta de los módulos: instalar, consentir, activar. Nada actúa sin que la persona lo diga.
  modulos: {
    disponibles: () => ipcRenderer.invoke('modulos:disponibles'),
    lista: () => ipcRenderer.invoke('modulos:lista'),
    instala: (id: string) => ipcRenderer.invoke('modulos:instala', id),
    concede: (id: string, capacidades: string[]) => ipcRenderer.invoke('modulos:concede', id, capacidades),
    revoca: (id: string, capacidades: string[]) => ipcRenderer.invoke('modulos:revoca', id, capacidades),
    activa: (id: string) => ipcRenderer.invoke('modulos:activa', id),
    desactiva: (id: string) => ipcRenderer.invoke('modulos:desactiva', id),
  },
  hilos: { lista: () => ipcRenderer.invoke('hilos:lista'), leer: (id: string) => ipcRenderer.invoke('hilos:leer', id), guardar: (h: unknown) => ipcRenderer.invoke('hilos:guardar', h),
    borrar: (id: string) => ipcRenderer.invoke('hilos:borrar', id), buscar: (q: string) => ipcRenderer.invoke('hilos:buscar', q), nuevoId: () => ipcRenderer.invoke('hilos:nuevoId') },
  equipo: { estado: () => ipcRenderer.invoke('equipo:estado'), unirse: (c: string) => ipcRenderer.invoke('equipo:unirse', c), salir: () => ipcRenderer.invoke('equipo:salir'), compartir: (t: string, k?: string) => ipcRenderer.invoke('equipo:compartir', t, k), tablero: () => ipcRenderer.invoke('equipo:tablero'), recoger: (id: string) => ipcRenderer.invoke('equipo:recoger', id), encargar: (t: string, ti?: string) => ipcRenderer.invoke('equipo:encargar', t, ti) },
  licencia: { estado: () => ipcRenderer.invoke('licencia:estado'), activar: (c: string) => ipcRenderer.invoke('licencia:activar', c), quitar: () => ipcRenderer.invoke('licencia:quitar') },
  // Tu cuenta de Esme y las actualizaciones: los tokens se quedan en el proceso principal; aquí solo llegan estados.
  cuenta: {
    estado: () => ipcRenderer.invoke('cuenta:estado'), entrar: (con?: string, modo?: string) => ipcRenderer.invoke('cuenta:entrar', con, modo), cancelar: () => ipcRenderer.invoke('cuenta:cancelar'),
    infoFaro: () => ipcRenderer.invoke('cuenta:infoFaro'),
    salir: () => ipcRenderer.invoke('cuenta:salir'), faro: () => ipcRenderer.invoke('cuenta:faro'), ponerFaro: (url: string) => ipcRenderer.invoke('cuenta:ponerFaro', url),
    abrir: (pagina: string) => ipcRenderer.invoke('cuenta:abrir', pagina),
    onCambio: (fn: (v: unknown) => void) => on('cuenta:cambio', (v) => fn(v)),
  },
  actualizar: {
    estado: () => ipcRenderer.invoke('actualizar:estado'), buscar: () => ipcRenderer.invoke('actualizar:buscar'), descargar: () => ipcRenderer.invoke('actualizar:descargar'),
    instalar: () => ipcRenderer.invoke('actualizar:instalar'), canal: () => ipcRenderer.invoke('actualizar:canal'), ponerCanal: (c: string) => ipcRenderer.invoke('actualizar:ponerCanal', c),
    ponerModo: (m: string) => ipcRenderer.invoke('actualizar:ponerModo', m), hecha: () => ipcRenderer.invoke('actualizar:hecha'),
    onCambio: (fn: (e: unknown) => void) => on('actualizar:cambio', (e) => fn(e)),
  },
  opiniones: { enviar: (o: { tipo: string; texto: string }) => ipcRenderer.invoke('opiniones:enviar', o) },
  // El informe de fallos (main/fallos): la lista, el JSON exacto que saldría, el modo y enviar. Nada sale sin tu sí.
  fallos: {
    vista: () => ipcRenderer.invoke('fallos:vista'), enviar: () => ipcRenderer.invoke('fallos:enviar'),
    modo: (m: string) => ipcRenderer.invoke('fallos:modo', m), avisoVisto: () => ipcRenderer.invoke('fallos:avisoVisto'),
    borrar: () => ipcRenderer.invoke('fallos:borrar'), carpeta: () => ipcRenderer.invoke('fallos:carpeta'),
    anotar: (x: unknown) => ipcRenderer.send('fallos:anotar', x),
    onCambio: (fn: (v: unknown) => void) => on('fallos:cambio', (v) => fn(v)),
  },
  edicion: () => ipcRenderer.invoke('app:edicion'),
  edicionActual: EDICION_ACTUAL,
  // Proyectos: un objetivo, su coordinadora y sus hilos, cada uno una tarea del Taller (main/ipc-proyectos.ts).
  proyectos: {
    lista: () => ipcRenderer.invoke('proyectos:lista'), ver: (id: string) => ipcRenderer.invoke('proyectos:ver', id),
    plantillas: () => ipcRenderer.invoke('proyectos:plantillas'), crear: (p: unknown) => ipcRenderer.invoke('proyectos:crear', p),
    pedir: (id: string, pedido: unknown) => ipcRenderer.invoke('proyectos:pedir', id, pedido),
    decir: (id: string, hilo: string, texto: string) => ipcRenderer.invoke('proyectos:decir', id, hilo, texto),
    parar: (id: string, hilo: string) => ipcRenderer.invoke('proyectos:parar', id, hilo),
    reintentar: (id: string, hilo: string) => ipcRenderer.invoke('proyectos:reintentar', id, hilo),
    traer: (id: string, hilo: string) => ipcRenderer.invoke('proyectos:traer', id, hilo),
    onCambio: (fn: (x: unknown) => void) => on('proyectos:cambio', fn),
    onPensando: (fn: (x: unknown) => void) => on('proyectos:pensando', fn),
  },
  taller: {
    motores: () => ipcRenderer.invoke('taller:motores'), lista: () => ipcRenderer.invoke('taller:lista'),
    faltan: (nombres: string[]) => ipcRenderer.invoke('taller:faltan', nombres),
    plantillas: () => ipcRenderer.invoke('taller:plantillas'),
    probarCuenta: (id: string) => ipcRenderer.invoke('agentes:probar', id),
    guardarPlantilla: (p: unknown) => ipcRenderer.invoke('taller:guardarPlantilla', p), borrarPlantilla: (id: string) => ipcRenderer.invoke('taller:borrarPlantilla', id),
    versiones: () => ipcRenderer.invoke('agentes:versiones'), actualizar: (id: string) => ipcRenderer.invoke('agentes:actualizar', id),
    metodosEntrada: (id: string) => ipcRenderer.invoke('agentes:metodos', id), entrar: (id: string, metodo: string | null) => ipcRenderer.invoke('agentes:entrar', id, metodo),
    instalarMotor: (id: string) => ipcRenderer.invoke('taller:instalarMotor', id),
    claudeEstado: () => ipcRenderer.invoke('claude:estado'),
    claudeInstalar: () => ipcRenderer.invoke('claude:instalar'),
    claudeEntrar: () => ipcRenderer.invoke('claude:entrar'),
    onClaude: (fn: (p: unknown) => void) => on('claude:progreso', (p) => fn(p)),
    onInstalacion: (fn: (p: unknown) => void) => on('taller:instalar-progreso', (p) => fn(p)),
    eventos: (id: string) => ipcRenderer.invoke('taller:eventos', id), crear: (p: unknown) => ipcRenderer.invoke('taller:crear', p),
    etiquetar: (id: string, etiquetas: string[]) => ipcRenderer.invoke('taller:etiquetar', id, etiquetas),
    olvidarAprendido: (id: string, memoria: string) => ipcRenderer.invoke('taller:olvidarAprendido', id, memoria),
    seguir: (id: string, texto: string) => ipcRenderer.invoke('taller:seguir', id, texto), retomar: (id: string) => ipcRenderer.invoke('taller:retomar', id), dejarCorte: (id: string) => ipcRenderer.invoke('taller:dejar-corte', id), corregir: (id: string, texto: string) => ipcRenderer.invoke('taller:corregir', id, texto),
    relevarA: (id: string, motor: string, modelo?: string | null) => ipcRenderer.invoke('taller:relevarA', id, motor, modelo ?? null), responder: (id: string, opcion: string) => ipcRenderer.invoke('taller:responder', id, opcion),
    parlamentar: (p: unknown) => ipcRenderer.invoke('taller:parlamentar', p),
    configurar: (id: string, opcion: string, valor: string) => ipcRenderer.invoke('taller:configurar', id, opcion, valor),
    vistaPrevia: (id: string) => ipcRenderer.invoke('taller:vistaPrevia', id),
    cerrarVista: (id: string) => ipcRenderer.invoke('taller:cerrarVista', id),
    opcionesMotor: (motor: string) => ipcRenderer.invoke('taller:opcionesMotor', motor),
    aplicar: (id: string, forzar = false) => ipcRenderer.invoke('taller:aplicar', id, forzar), consejo: (id: string) => ipcRenderer.invoke('taller:consejo', id), sintesisConsejo: (prompt: string) => ipcRenderer.invoke('taller:sintesisConsejo', prompt), consejoPregunta: (pregunta: string, carpeta: string | null, cuantos?: number) => ipcRenderer.invoke('taller:consejoPregunta', pregunta, carpeta, cuantos), traza: (id: string) => ipcRenderer.invoke('taller:traza', id), pelicula: (id: string) => ipcRenderer.invoke('taller:pelicula', id), deshacer: (id: string) => ipcRenderer.invoke('taller:deshacer', id),
    puntos: (id: string) => ipcRenderer.invoke('taller:puntos', id),
    deshacerTurno: (id: string, sha: string) => ipcRenderer.invoke('taller:deshacerTurno', id, sha),
    deshacerUltimoTurno: (id: string) => ipcRenderer.invoke('taller:deshacerUltimoTurno', id),
    guardarRama: (id: string, mensaje?: string) => ipcRenderer.invoke('taller:guardarRama', id, mensaje),
    exportar: (id: string) => ipcRenderer.invoke('taller:exportar', id), veredictos: () => ipcRenderer.invoke('taller:veredictos'),
    curva: () => ipcRenderer.invoke('taller:curva'), roles: () => ipcRenderer.invoke('taller:roles'),
    resultados: () => ipcRenderer.invoke('taller:resultados'), curvaCoste: () => ipcRenderer.invoke('taller:curvaCoste'),
    porProveedor: () => ipcRenderer.invoke('taller:porProveedor'),
    tuJuez: () => ipcRenderer.invoke('taller:tuJuez'),
    planDeVuelo: (p: unknown) => ipcRenderer.invoke('taller:planDeVuelo', p),
    planFuturos: (p: unknown) => ipcRenderer.invoke('taller:planFuturos', p), futuros: (p: unknown) => ipcRenderer.invoke('taller:futuros', p),
    futurosEstado: (arena: string) => ipcRenderer.invoke('taller:futurosEstado', arena), quedarseCon: (arena: string, id: string) => ipcRenderer.invoke('taller:quedarseCon', arena, id),
    parar: (id: string) => ipcRenderer.invoke('taller:parar', id), descartar: (id: string) => ipcRenderer.invoke('taller:descartar', id),
    diff: (id: string) => ipcRenderer.invoke('taller:diff', id), carpeta: () => ipcRenderer.invoke('taller:carpeta'), encargar: (t: string, etiquetas: string[] | undefined, carpeta: string | null, motor?: string, o?: { esfuerzo?: string; plan?: string }) => ipcRenderer.invoke('taller:encargar', t, etiquetas, carpeta, motor, o), abrir: (id: string) => ipcRenderer.invoke('taller:abrir', id),
    onCambio: (fn: (t: unknown) => void) => on('taller:cambio', (t) => fn(t)),
    onEvento: (fn: (e: unknown) => void) => on('taller:evento', (e) => fn(e)),
    onQuitada: (fn: (id: string) => void) => on('taller:quitada', (id) => fn(id as string)),
    agenda: () => ipcRenderer.invoke('taller:agenda'), programar: (p: unknown) => ipcRenderer.invoke('taller:programar', p),
    pausarProgramado: (id: string, activo: boolean) => ipcRenderer.invoke('taller:pausarProgramado', id, activo),
    quitarProgramado: (id: string) => ipcRenderer.invoke('taller:quitarProgramado', id),
    onAgenda: (fn: (l: unknown) => void) => on('taller:agenda', (l) => fn(l)),
  },
  // El esfuerzo total (src/main/esfuerzo): niveles, preferencias, el nivel que toca, su configuración y su precio.
  esfuerzo: {
    niveles: () => ipcRenderer.invoke('esfuerzo:niveles'), preferencias: () => ipcRenderer.invoke('esfuerzo:preferencias'),
    fijar: (c: unknown) => ipcRenderer.invoke('esfuerzo:fijar', c), preparar: (p: unknown) => ipcRenderer.invoke('esfuerzo:preparar', p),
    planes: (p: unknown) => ipcRenderer.invoke('esfuerzo:planes', p),
  },
  // Las capacidades (src/main/capacidades): APIs con OpenAPI, programas, agentes A2A y MCP, con su fiabilidad medida
  capacidades: {
    lista: () => ipcRenderer.invoke('capacidades:lista'), anadirOpenApi: (o: unknown) => ipcRenderer.invoke('capacidades:anadirOpenApi', o),
    anadirPrograma: (m: unknown) => ipcRenderer.invoke('capacidades:anadirPrograma', m), anadirAgente: (url: string, o?: unknown) => ipcRenderer.invoke('capacidades:anadirAgente', url, o),
    encender: (id: string, si: boolean) => ipcRenderer.invoke('capacidades:encender', id, si), quitar: (id: string) => ipcRenderer.invoke('capacidades:quitar', id),
    probar: (id: string, entrada?: unknown) => ipcRenderer.invoke('capacidades:probar', id, entrada), fiabilidad: (id?: string) => ipcRenderer.invoke('capacidades:fiabilidad', id),
  },
  // El instinto con examen (src/main/instinto): lo que cada decisor ha demostrado saber de tus decisiones, y a qué
  // servidores locales de modelos de decisión se les pregunta
  instinto: {
    cuentas: () => ipcRenderer.invoke('instinto:cuentas'), ajustes: () => ipcRenderer.invoke('instinto:ajustes'),
    ajustar: (a: unknown) => ipcRenderer.invoke('instinto:ajustar', a), modelos: (url: string) => ipcRenderer.invoke('instinto:modelos', url),
  },
  agents: { list: () => ipcRenderer.invoke('agents:list') },
  prueba: {
    estado: () => ipcRenderer.invoke('prueba:estado'), activar: () => ipcRenderer.invoke('prueba:activar'),
    desactivar: () => ipcRenderer.invoke('prueba:desactivar'), mostrar: () => ipcRenderer.invoke('prueba:mostrar'),
  },
  pty: {
    spawn: (p: unknown) => ipcRenderer.invoke('pty:spawn', p),
    write: (id: string, d: string) => ipcRenderer.send('pty:write', id, d),
    resize: (id: string, c: number, r: number) => ipcRenderer.send('pty:resize', id, c, r),
    kill: (id: string) => ipcRenderer.send('pty:kill', id),
    onData: (id: string, fn: (d: string) => void) => on(`pty:data:${id}`, (d) => fn(d as string)),
    onExit: (id: string, fn: (c: number) => void) => on(`pty:exit:${id}`, (c) => fn(c as number)),
  },
})
