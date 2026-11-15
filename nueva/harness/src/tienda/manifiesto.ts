// De una fila del catálogo a un MANIFIESTO con las capacidades que pide. Regla de oro: no se inventa nada. Lo que la fuente no dice
// sale como «no se sabe» (y en `noSeSabe`), y lo no sabido NO se concede por defecto.
// Capacidades (con una clave estable cada permiso, que es lo que la persona concede):
//   procesos            lanzar el programa de la cosa (node, python…)
//   ficheros            ver su propia carpeta en solo lectura y un /tmp privado (nunca el HOME ni la carpeta de trabajo)
//   red-instalacion     bajar el paquete de su registro (solo mientras se instala)
//   red                 usar la red al funcionar (un servidor remoto siempre; uno local, solo si hace falta y la persona lo concede)
//   variable:NOMBRE     recibir esa variable de entorno (ninguna otra le llega)
import type { Cosa, TipoCosa } from "./catalogo.js";

export type Permiso = {
  readonly clave: string;
  readonly capacidad: "procesos" | "ficheros" | "red" | "variables";
  readonly detalle: string;
  /** Sin él la cosa no se instala. Los opcionales (p. ej. red de un servidor local) solo se conceden si la persona lo dice. */
  readonly obligatorio: boolean;
  /** ¿Lo dice la fuente (true) o es lo que se sabe que se concedería / no se sabe (false)? */
  readonly conocido: boolean;
};

export type Instalacion =
  | { readonly metodo: "npm"; readonly paquete: string; readonly version?: string; readonly registro?: string }
  | { readonly metodo: "pypi"; readonly paquete: string; readonly version?: string }
  | { readonly metodo: "http-remoto"; readonly url: string; readonly tipoTransporte: string }
  | { readonly metodo: "ninguno"; readonly motivo: string };

export type ManifiestoTienda = {
  readonly id: string;
  readonly nombre: string;
  readonly tipo: TipoCosa;
  readonly descripcion: string;
  readonly version: string;
  readonly origen: { readonly fuente: string; readonly repo: string; readonly web: string; readonly fuenteUrl: string; readonly fecha: string; readonly licencia: string };
  readonly firma: { readonly firmada: boolean; readonly por: string | null; readonly nota: string };
  readonly instalable: boolean;
  readonly motivoNoInstalable?: string;
  readonly instalacion: Instalacion;
  readonly transporte: "stdio" | "http" | "no se sabe";
  readonly permisos: readonly Permiso[];
  readonly noSeSabe: readonly string[];
};

export const NO_SE_SABE = "no se sabe";
type Var = { name?: string; isRequired?: boolean; isSecret?: boolean; description?: string };
type Paquete = { identifier?: string; registryType?: string; version?: string; registryBaseUrl?: string; transport?: { type?: string }; environmentVariables?: Var[]; runtimeHint?: string };
type Remoto = { type?: string; url?: string; headers?: Var[] };

export const slugDe = (id: string): string => id.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+/, "").slice(0, 100) || "cosa";

export function aManifiesto(c: Cosa): ManifiestoTienda {
  const noSeSabe: string[] = [];
  const permisos: Permiso[] = [];
  const base = {
    id: c.id, nombre: c.titulo || c.nombre, tipo: c.tipo, descripcion: c.descripcion,
    version: c.version || NO_SE_SABE,
    origen: { fuente: c.fuente, repo: c.repo || NO_SE_SABE, web: c.web, fuenteUrl: c.fuenteUrl, fecha: c.fecha, licencia: c.licencia || NO_SE_SABE },
    firma: { firmada: false, por: null, nota: "el catálogo no trae firma: nadie firma esto" },
  } as const;
  if (!c.version) noSeSabe.push("qué versión es");
  if (!c.repo) noSeSabe.push("de qué repositorio sale");
  if (!c.licencia) noSeSabe.push("con qué licencia se publica");

  if (c.tipo !== "servidor") {
    const motivo = c.tipo === "paquete" ? "es un plugin de Claude Code: se instala en la configuración de otro programa, no en el harness" : c.tipo === "modelo" ? "es un modelo: son datos de configuración, no algo que se instale" : "instalar una skill desde el catálogo aún no está soportado (el catálogo no trae el contenido)";
    return { ...base, instalable: false, motivoNoInstalable: motivo, instalacion: { metodo: "ninguno", motivo }, transporte: NO_SE_SABE, permisos: [], noSeSabe };
  }

  const datos = (c.instalar ?? {}) as { packages?: Paquete[] | null; remotes?: Remoto[] | null };
  const paquetes = datos.packages ?? [];
  const remotos = datos.remotes ?? [];
  const p = paquetes.length === 1 ? paquetes[0]! : undefined;
  const r = !p && remotos.length === 1 && paquetes.length === 0 ? remotos[0]! : undefined;

  const variables = (vs: Var[] | undefined, donde: string) => {
    for (const v of vs ?? []) {
      if (!v.name) continue;
      permisos.push({ clave: `variable:${v.name}`, capacidad: "variables", detalle: `${v.name}${v.isSecret ? " (secreto)" : ""}${v.isRequired ? " (obligatoria)" : " (opcional)"} — ${donde}${v.description ? `: ${v.description.slice(0, 120)}` : ""}`, obligatorio: false, conocido: true });
    }
  };

  if (p && p.transport?.type === "stdio" && (p.registryType === "npm" || p.registryType === "pypi") && p.identifier) {
    permisos.push({ clave: "procesos", capacidad: "procesos", detalle: `lanzar ${p.registryType === "npm" ? "node (paquete npm)" : "python (paquete PyPI)"}: ${p.identifier}${p.version ? `@${p.version}` : ""}`, obligatorio: true, conocido: true });
    permisos.push({ clave: "ficheros", capacidad: "ficheros", detalle: "ver su propia carpeta en solo lectura y un /tmp privado; nada del HOME ni de tus carpetas", obligatorio: true, conocido: false });
    permisos.push({ clave: "red-instalacion", capacidad: "red", detalle: `bajar el paquete del registro (${p.registryBaseUrl ?? (p.registryType === "npm" ? "npm" : "PyPI")}) al instalar (sin ejecutar sus scripts de instalación)`, obligatorio: true, conocido: true });
    permisos.push({ clave: "red", capacidad: "red", detalle: "usar la red al funcionar: la fuente no dice si la necesita; se prueba sin red y solo se concede si la persona lo pide", obligatorio: false, conocido: false });
    variables(p.environmentVariables, "variable de entorno");
    noSeSabe.push("qué ficheros lee o escribe", "si necesita red al funcionar", "qué herramientas ofrece y qué efectos tienen (se ve al probarla)");
    if (!p.version) noSeSabe.push("qué versión del paquete");
    if (paquetes.length === 1 && remotos.length > 0) noSeSabe.push("hay también una dirección remota: no se usa");
    return { ...base, version: c.version || p.version || NO_SE_SABE, instalable: true, instalacion: p.registryType === "npm" ? { metodo: "npm", paquete: p.identifier, ...(p.version ? { version: p.version } : {}), ...(p.registryBaseUrl ? { registro: p.registryBaseUrl } : {}) } : { metodo: "pypi", paquete: p.identifier, ...(p.version ? { version: p.version } : {}) }, transporte: "stdio", permisos, noSeSabe };
  }
  if (r?.url && /^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/])/.test(r.url)) {
    permisos.push({ clave: "red", capacidad: "red", detalle: `hablar con ${new URL(r.url).host} (servidor remoto: tus peticiones salen de este ordenador)`, obligatorio: true, conocido: true });
    variables(r.headers?.map((h) => ({ ...h, name: h.name })), "cabecera HTTP");
    noSeSabe.push("qué hace el servidor remoto con lo que le envías", "qué herramientas ofrece (se ve al probarlo)");
    return { ...base, instalable: true, instalacion: { metodo: "http-remoto", url: r.url, tipoTransporte: r.type ?? NO_SE_SABE }, transporte: "http", permisos, noSeSabe };
  }
  const motivo = paquetes.length > 1 ? "tiene varios paquetes: no se sabe cuál usar" : paquetes.length === 1 ? `su paquete (${p?.registryType ?? "?"}) o transporte (${p?.transport?.type ?? "?"}) no está soportado` : remotos.length > 1 ? "tiene varias direcciones remotas: no se sabe cuál usar" : "no trae ni paquete ni dirección remota utilizable";
  return { ...base, instalable: false, motivoNoInstalable: motivo, instalacion: { metodo: "ninguno", motivo }, transporte: NO_SE_SABE, permisos: [], noSeSabe: [...noSeSabe, motivo] };
}

/** Los permisos que hay que conceder sí o sí para instalar. */
export const obligatorios = (m: ManifiestoTienda): string[] => m.permisos.filter((p) => p.obligatorio).map((p) => p.clave);
