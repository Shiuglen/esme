// El esquema del Faro, por migraciones numeradas: cada una se aplica una vez y en orden. Nunca se edita una que ya
// salió: se añade otra. Tiempos en milisegundos desde 1970 (enteros).

export const MIGRACIONES: string[] = [
  // 1: cuentas, sesiones, passkeys, entrada por correo y dispositivos, invitaciones, registro
  `
  create table usuarios (
    id text primary key,
    correo text not null unique,
    correo_verificado integer not null default 0,
    nombre text not null default '',
    avatar text,
    idioma text not null default 'es',
    papel text not null default 'usuario' check (papel in ('creador','equipo','probador','usuario')),
    plan text not null default 'gratis' check (plan in ('gratis','colaborador','pro','equipo')),
    estado text not null default 'activa' check (estado in ('activa','suspendida')),
    avisos_producto integer not null default 0,
    creada_en integer not null,
    ultima_vez integer
  );
  create table identidades (
    proveedor text not null,
    sujeto text not null,
    usuario_id text not null references usuarios(id) on delete cascade,
    correo text,
    creada_en integer not null,
    primary key (proveedor, sujeto)
  );
  create index identidades_usuario on identidades(usuario_id);
  create table passkeys (
    id text primary key,
    usuario_id text not null references usuarios(id) on delete cascade,
    clave_publica blob not null,
    contador integer not null default 0,
    transportes text not null default '[]',
    tipo_dispositivo text,
    respaldada integer not null default 0,
    aaguid text,
    nombre text not null,
    creada_en integer not null,
    usada_en integer
  );
  create index passkeys_usuario on passkeys(usuario_id);
  create table entradas_correo (
    id text primary key,
    correo text not null,
    codigo_hash text not null,
    enlace_hash text not null unique,
    siguiente text,
    intentos integer not null default 0,
    ip text,
    creada_en integer not null,
    expira_en integer not null,
    usada_en integer
  );
  create index entradas_correo_fecha on entradas_correo(creada_en);
  create table sesiones (
    id text primary key,
    usuario_id text not null references usuarios(id) on delete cascade,
    tipo text not null check (tipo in ('web','dispositivo')),
    secreto_hash text not null unique,
    anterior_hash text,
    metodo text not null,
    creada_en integer not null,
    usada_en integer not null,
    autenticada_en integer not null,
    expira_en integer not null,
    ip text,
    agente text,
    nombre text,
    sistema text,
    edicion text,
    version text,
    instalacion text,
    revocada_en integer,
    motivo text
  );
  create index sesiones_usuario on sesiones(usuario_id);
  create index sesiones_anterior on sesiones(anterior_hash);
  create table dispositivos_pendientes (
    codigo_hash text primary key,
    usuario_codigo_hash text not null unique,
    cliente text not null,
    nombre text,
    sistema text,
    edicion text,
    version text,
    instalacion text,
    ip text,
    estado text not null default 'pendiente' check (estado in ('pendiente','aprobado','denegado','canjeado')),
    usuario_id text references usuarios(id) on delete cascade,
    intervalo integer not null,
    ultimo_sondeo integer,
    creado_en integer not null,
    expira_en integer not null
  );
  create table ceremonias (
    id text primary key,
    tipo text not null,
    reto text not null,
    usuario_id text,
    datos text not null default '{}',
    expira_en integer not null
  );
  create table invitaciones (
    id text primary key,
    correo text not null,
    papel text not null check (papel in ('equipo','probador','usuario')),
    nota text not null default '',
    token_hash text not null unique,
    invitado_por text references usuarios(id) on delete set null,
    creada_en integer not null,
    expira_en integer not null,
    usada_en integer,
    usada_por text
  );
  create table llaves_jwt (
    kid text primary key,
    privada text not null,
    publica text not null,
    creada_en integer not null,
    retirada_en integer
  );
  create table llaves_api (
    id text primary key,
    nombre text not null,
    hash text not null unique,
    alcance text not null check (alcance in ('publicar')),
    creada_por text references usuarios(id) on delete set null,
    creada_en integer not null,
    usada_en integer,
    revocada_en integer
  );
  create table registro (
    id integer primary key autoincrement,
    evento text not null,
    usuario_id text,
    actor_id text,
    datos text not null default '{}',
    ip text,
    creado_en integer not null
  );
  create index registro_usuario on registro(usuario_id, creado_en);
  `,
  // 2: versiones, ficheros, instalaciones y opiniones
  `
  create table versiones (
    id text primary key,
    producto text not null check (producto in ('esme','esme-dev')),
    canal text not null check (canal in ('estable','beta','dev')),
    version text not null,
    serie integer not null,
    manifiesto text not null,
    firma text not null,
    notas text not null default '',
    estado text not null check (estado in ('subiendo','lista','saliendo','completa','detenida','retirada')),
    porcentaje integer not null default 0 check (porcentaje between 0 and 100),
    autor text,
    creada_en integer not null,
    publicada_en integer,
    unique (producto, canal, version),
    unique (producto, canal, serie)
  );
  create table ficheros (
    version_id text not null references versiones(id) on delete cascade,
    nombre text not null,
    sistema text not null,
    sha512 text not null,
    tamano integer not null,
    recibido integer not null default 0,
    primary key (version_id, nombre)
  );
  create index ficheros_sha on ficheros(sha512);
  create table instalaciones (
    id text primary key,
    producto text not null,
    canal text not null,
    version text not null,
    sistema text not null,
    usuario_id text references usuarios(id) on delete set null,
    primera_vez integer not null,
    ultima_vez integer not null
  );
  create index instalaciones_vez on instalaciones(ultima_vez);
  create table opiniones (
    id text primary key,
    usuario_id text references usuarios(id) on delete cascade,
    tipo text not null check (tipo in ('fallo','idea','otro')),
    texto text not null,
    version text,
    edicion text,
    sistema text,
    estado text not null default 'nueva' check (estado in ('nueva','vista','resuelta')),
    creada_en integer not null
  );
  `,
  // 3: la gracia del refresco (una respuesta perdida no desconecta) sin perder la detección de robo
  `
  alter table sesiones add column rotado_en integer;
  alter table sesiones add column descartado_hash text;
  create index sesiones_descartado on sesiones(descartado_hash);
  `,
  // 4 (grupo de cuentas y entrada, revisión de seguridad del 31-oct): los códigos fallados se suman por correo y paran
  // la entrada con código un día; un código nuevo anula los anteriores; barrer las ceremonias caducadas va por índice.
  `
  create index ceremonias_expira on ceremonias(expira_en);
  alter table entradas_correo add column fallos integer not null default 0;
  alter table entradas_correo add column codigo_anulado_en integer;
  create index entradas_correo_correo on entradas_correo(correo, creada_en);
  create table codigos_parados (
    correo text primary key,
    desde integer not null,
    hasta integer not null
  );
  `,
  // 5 (grupo de cuentas y entrada, revisión de seguridad del 31-oct): cuántas entradas fallidas lleva cada hora, para
  // anotarlas una a una solo hasta un tope; pasado el tope, una sola fila del registro (resumen_id) cuenta las demás.
  `
  create table topes_registro (
    evento text not null,
    hora integer not null,
    cuenta integer not null,
    resumen_id integer,
    primary key (evento, hora)
  ) without rowid;
  `,
  // 6 (grupo de seguridad: sesiones, tokens y dispositivos): la familia entera de refrescos de cada sesión (con solo el
  // anterior, quien robaba uno y lo rotaba dos veces borraba su rastro; se siembra con lo que ya se sabía), y qué
  // sesión web escribió cada código de dispositivo (solo esa puede aprobarlo: un código que llega en un enlace no basta),
  // y la huella del navegador de cada sesión web (una cookie que pone el Faro), para saber si un navegador es nuevo sin
  // fiarse del User-Agent, que lo escribe quien entra.
  `
  alter table dispositivos_pendientes add column escrito_por text;
  alter table sesiones add column navegador text;
  create table refrescos_retirados (
    hash text primary key,
    sesion_id text not null references sesiones(id) on delete cascade,
    tipo text not null check (tipo in ('usado','descartado')),
    retirado_en integer not null
  );
  create index refrescos_retirados_sesion on refrescos_retirados(sesion_id);
  insert or ignore into refrescos_retirados (hash, sesion_id, tipo, retirado_en)
    select anterior_hash, id, 'usado', coalesce(rotado_en, usada_en) from sesiones where tipo = 'dispositivo' and anterior_hash is not null;
  insert or ignore into refrescos_retirados (hash, sesion_id, tipo, retirado_en)
    select descartado_hash, id, 'descartado', coalesce(rotado_en, usada_en) from sesiones where tipo = 'dispositivo' and descartado_hash is not null;
  `,
  // 7 (grupo del panel y el registro): el registro del panel filtra por evento y va por páginas de lo nuevo a lo
  // viejo. Sin este índice, ver lo delicado entre millones de entradas fallidas sería recorrerlas todas.
  // `de_creador`: si la cuenta era de un creador cuando pasó (no cuando se mira): quitar a un creador robado no puede
  // borrar de lo delicado lo que hizo mientras lo era. Lo de antes de esta migración se marca con los creadores de hoy.
  // `anulada_en`: una invitación sin usar que el creador (o la línea de órdenes, al sacar a un creador) anuló.
  `
  create index registro_evento on registro(evento, id);
  alter table registro add column de_creador integer not null default 0;
  update registro set de_creador = 1 where usuario_id in (select id from usuarios where papel = 'creador');
  alter table invitaciones add column anulada_en integer;
  `,
  // 8: entrar desde la app con un clic (código de autorización con PKCE y vuelta a 127.0.0.1; cuentas/autorizacion.ts).
  // `pedido_hash`: la referencia opaca que abre el navegador (PAR). `codigo_hash`: el código de un solo uso, tras aprobar.
  // `estado_app`: el estado que manda la app y vuelve tal cual. `aprobada_por`: la sesión web que lo aprobó (sin ella, no
  // hay canje). `sesion_id`: la sesión que dio el canje (se cierra si alguien usa el código otra vez).
  `
  create table autorizaciones (
    pedido_hash text primary key,
    codigo_hash text unique,
    cliente text not null,
    vuelta text not null,
    reto text not null,
    estado_app text not null,
    nombre text,
    sistema text,
    edicion text,
    version text,
    instalacion text,
    ip text,
    estado text not null default 'pedida' check (estado in ('pedida','aprobada','denegada','canjeada')),
    usuario_id text references usuarios(id) on delete cascade,
    aprobada_por text,
    sesion_id text,
    creada_en integer not null,
    expira_en integer not null
  );
  create index autorizaciones_usuario on autorizaciones(usuario_id);
  `,
  // 9: por qué no entró una Esme que se aprobó. 'sesion-cerrada': la sesión web que la aprobó se cerró antes de que la
  // Esme recogiera la suya. Sigue siendo un «no» para la app, pero no un «dijiste que no»: así lo puede contar.
  `
  alter table dispositivos_pendientes add column motivo text;
  `,
  // 10: el informe de fallos (fallos/fallos.ts). Una fila por fallo, versión e instalación: si se repite, se suman
  // `veces`. `usuario_id` solo si llegó con una sesión que valía (borrar la cuenta borra sus fallos). El estado va por
  // huella, no por fila: un fallo es el mismo en todas las instalaciones. `version_resuelta`: la versión más nueva en
  // la que se vio cuando se dio por resuelto; si vuelve en una más nueva, se reabre.
  // `ficheros.sha256`: la huella que se comprueba a mano (sha256sum, Get-FileHash); se calcula una vez y se guarda.
  `
  create table fallos (
    huella text not null,
    producto text not null check (producto in ('esme','esme-dev')),
    version text not null,
    instalacion text not null,
    usuario_id text references usuarios(id) on delete cascade,
    sistema text not null,
    proceso text not null check (proceso in ('principal','ventana','cerebro','nativo','gpu','otro')),
    tipo text not null check (tipo in ('excepcion','promesa','caida','cuelgue','salida','arranque')),
    mensaje text not null,
    pila text not null default '',
    veces integer not null check (veces >= 1),
    primera integer not null,
    ultima integer not null,
    tras_actualizar integer not null default 0,
    recibido_en integer not null,
    primary key (huella, producto, version, instalacion)
  );
  create index fallos_version on fallos(producto, version, recibido_en);
  create index fallos_usuario on fallos(usuario_id);
  create index fallos_recibido on fallos(recibido_en);
  create table fallos_estado (
    huella text primary key,
    estado text not null default 'nuevo' check (estado in ('nuevo','visto','resuelto')),
    version_resuelta text,
    cambiado_en integer not null
  ) without rowid;
  alter table ficheros add column sha256 text;
  `,
]
