// ESME CRECE SOLA: cuando la persona pide algo que Esme todavía no sabe hacer, Esme lo BUSCA (catálogo de la Tienda y lo instalado),
// si existe lo PRUEBA con la tarea real y lo instala (o lo deshace), y si no existe lo CREA (una skill o un servidor MCP pequeño que
// escribe el modelo), lo prueba con la tarea real en una copia aislada, lo compara con hacer la tarea sin ello y SOLO SE QUEDA con lo
// que mejora, con su recibo y su fichero de bloqueo. Lo que sirve queda empaquetado para la Tienda (sin publicar nada).
// Todo pasa por UN flujo de eventos `crecer.*` (generador asíncrono) que la cara, la web y el móvil pueden enseñar en vivo.
// Garantiza:
//  - nada se guarda sin un recibo que diga que mejora; lo que no mejora se descarta sin dejar rastro en la raíz (se mide y se dice);
//  - lo creado y lo del catálogo se prueban SIEMPRE en una copia aislada, dentro del aislamiento, con la verificación leída de la carpeta REAL;
//  - lo del catálogo se instala con el flujo de la Tienda (permisos concedidos, prueba en caja, bloqueo) y, si no mejora, se DESHACE;
//  - publicar lo hace operador: aquí solo se deja el paquete en `para-tienda/`.
import { type Dirent, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, hostname, userInfo } from "node:os";
import path from "node:path";
import type { AislamientoBwrap } from "../aislamiento/index.js";
import type { Proveedor } from "../contratos/index.js";
import type { DefServidorMcp } from "../mcp/gestor.js";
import { AlmacenSkills, RegistroEfecto } from "../skills/index.js";
import type { Catalogo } from "../tienda/catalogo.js";
import { slugDe, type ManifiestoTienda } from "../tienda/manifiesto.js";
import type { Tienda } from "../tienda/tienda.js";
import { buscarParaPeticion } from "./buscar.js";
import { AlmacenCreadas, ErrorCreacion, defMcpCreada, escribirCreacion, revisarCodigo } from "./creadas.js";
import { empaquetarParaTienda, nombresPropios, type DatosPrivados } from "./compartir.js";
import { palabrasDe, type Creador, type Ordenador, type Palabras } from "./modelo.js";
import { correrTarea, decidir, type PiezasDePrueba, type ResultadoTarea } from "./prueba.js";
import type { Candidato, Creacion, EventoCrecer, ReciboCrecer, ResultadoCrecer } from "./tipos.js";

export type OpcionesCrecer = {
  readonly peticion: string;
  /** La carpeta REAL de la persona: de ella sale la copia y la verificación. */
  readonly carpeta: string;
  /** Raíz del harness (extensiones/, tienda/, creadas/…). */
  readonly raiz: string;
  readonly catalogo?: Catalogo;
  readonly tienda?: Tienda;
  /** Carpetas con skills ya instaladas, además de las creadas. */
  readonly carpetasSkills?: readonly string[];
  readonly roles: { readonly palabras?: Palabras; readonly ordenar?: Ordenador; readonly crear: Creador };
  /** Quien HACE la tarea en las pruebas (el modelo real, o el falso). */
  readonly tarea: { readonly proveedor: Proveedor; readonly modelo: string; readonly texto?: string; readonly maxVueltas?: number };
  /** Qué permisos concede la persona al instalar algo del catálogo. `null` = no concede. Por defecto no concede nada (falla cerrado). */
  readonly conceder?: (m: ManifiestoTienda) => Promise<readonly string[] | null>;
  /** Licencia que ELIGE la persona para compartir lo creado; sin ella no se empaqueta. */
  readonly licencia?: string;
  readonly privados?: Partial<DatosPrivados>;
  readonly aislamiento?: AislamientoBwrap;
  readonly home?: string;
  readonly secretos?: readonly string[];
  readonly margenFichas?: number;
  readonly minimoEncaje?: number;
  readonly intentosCreacion?: number;
  readonly ahora?: () => number;
  readonly senal?: AbortSignal;
};

function ficherosDe(raiz: string): Set<string> {
  const r = new Set<string>();
  const rec = (rel: string) => {
    let es: Dirent<string>[] = [];
    try { es = readdirSync(path.join(raiz, rel), { withFileTypes: true }); } catch { return; }
    for (const e of es) { const x = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) rec(x); else r.add(x); }
  };
  rec("");
  return r;
}

/** Nombres de fichero de la carpeta de la persona (hasta dos niveles; sin ocultos ni dependencias). Solo nombres. */
function nombresDeFichero(carpeta: string): string[] {
  const r: string[] = [];
  const rec = (rel: string, prof: number) => {
    let es: Dirent<string>[] = [];
    try { es = readdirSync(path.join(carpeta, rel), { withFileTypes: true }); } catch { return; }
    for (const e of es.sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name.startsWith(".") || e.name === "node_modules") continue;
      const x = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (prof < 2) rec(x, prof + 1); } else r.push(x);
      if (r.length >= 60) return;
    }
  };
  rec("", 1);
  return r;
}

export async function* crecer(o: OpcionesCrecer): AsyncGenerator<EventoCrecer, ResultadoCrecer> {
  const ahora = o.ahora ?? Date.now;
  let n = 0;
  const ev = <T extends { tipo: string }>(e: T) => ({ sesion: "crecer" as const, n: ++n, en: ahora(), ...e });
  const almacen = new AlmacenCreadas(o.raiz);
  const antes = ficherosDe(o.raiz);
  const rastro = () => { let k = 0; for (const f of ficherosDe(o.raiz)) if (!antes.has(f)) k++; return k; };
  const efecto = new RegistroEfecto(almacen.carpetaEfecto());
  const tareaTexto = o.tarea.texto ?? o.peticion;
  const comun = { carpetaReal: o.carpeta, tarea: tareaTexto, proveedor: o.tarea.proveedor, modelo: o.tarea.modelo, ...(o.aislamiento ? { aislamiento: o.aislamiento } : {}), ...(o.home ? { home: o.home } : {}), ...(o.secretos ? { secretos: o.secretos } : {}), ...(o.tarea.maxVueltas ? { maxVueltas: o.tarea.maxVueltas } : {}), ...(o.senal ? { senal: o.senal } : {}) };
  const scratch = mkdtempSync(path.join("/var/tmp", "esme-crece-"));
  // Lo que salió de la petición (nombres propios: personas, clientes, empresas) tampoco puede salir en un paquete para compartir.
  const privados: DatosPrivados = { carpetaReal: o.carpeta, home: o.home ?? homedir(), usuario: (() => { try { return userInfo().username; } catch { return undefined; } })(), equipo: hostname(), dePeticion: nombresPropios(`${o.peticion}\n${tareaTexto}`), ...o.privados } as DatosPrivados;
  // En `creadas/skills/` solo entra lo que tiene recibo y hash intacto en el bloqueo: una carpeta puesta ahí a mano no se carga.
  const skillsSanas = () => new AlmacenSkills([almacen.carpetaSkills(), ...(o.carpetasSkills ?? [])], new Set(), almacen.admiteSkill());
  const soloSkill = (alm: AlmacenSkills, nombre: string) => new AlmacenSkills([almacen.carpetaSkills(), ...(o.carpetasSkills ?? [])], new Set(alm.lista().map((s) => s.nombre).filter((x) => x !== nombre)), almacen.admiteSkill());

  // La medida «sin nada» se hace UNA vez por petición y se reutiliza con cada candidato.
  let sinMedido: ResultadoTarea | undefined;
  async function* medirSin(): AsyncGenerator<EventoCrecer, ResultadoTarea> {
    if (!sinMedido) {
      yield ev({ tipo: "crecer.probando" as const, que: "sin" as const, detalle: "haciendo tu tarea SIN nada nuevo, en una copia aislada de tu carpeta (es con lo que se compara)" });
      sinMedido = await correrTarea({ ...comun, scratch });
    }
    return sinMedido;
  }
  const armarRecibo = (id: string, nombre: string, origen: ReciboCrecer["origen"], clase: ReciboCrecer["clase"], con: ResultadoTarea, sin: ResultadoTarea, d: Awaited<ReturnType<typeof decidir>>, avisos: readonly string[]): ReciboCrecer => ({
    version: 1, id, nombre, origen, clase, verificacion: { hay: con.hayVerificacion, origen: con.origenVerificacion }, con: con.medida, sin: sin.medida,
    veredicto: d.veredicto, motivo: d.motivo, comparacion: d.comparacion, avisos: [...new Set([...avisos, ...con.avisos.map((a) => a.slice(0, 300))])], en: ahora(),
  });

  try {
    // ---- 1. BUSCAR -------------------------------------------------------------------------------------------------------------
    const palabras = [...(await (o.roles.palabras?.(o.peticion) ?? palabrasDe(o.peticion)))];
    yield ev({ tipo: "crecer.buscando" as const, peticion: o.peticion, palabras, fuentes: [o.catalogo ? "catálogo de la Tienda" : "", "lo ya instalado"].filter(Boolean) });
    const skills = skillsSanas();
    const res = await buscarParaPeticion(o.peticion, palabras, { ...(o.catalogo ? { catalogo: o.catalogo } : {}), ...(o.tienda ? { tienda: o.tienda } : {}), skills, creadas: almacen }, o.roles.ordenar);
    const minimo = o.minimoEncaje ?? 0.4;
    const probables = res.candidatos.filter((c) => c.encaje >= minimo && ((c.origen === "catalogo" && c.tipo === "servidor" && c.instalable && o.tienda) || c.origen === "instalado"));
    const decision = probables.length > 0 ? `lo que mejor encaja es «${probables[0]!.nombre}»: lo pruebo con tu tarea` : res.candidatos.length > 0 ? "lo que encaja no se puede instalar o no encaja lo bastante: lo creo" : "no hay nada que encaje: lo creo";
    yield ev({ tipo: "crecer.encontrado" as const, candidatos: res.candidatos, total: res.total, ordenadoPor: res.ordenadoPor, decision });

    // ---- 2. SI EXISTE: probar con la tarea real; instalar o deshacer ----------------------------------------------------------------
    const motivos: string[] = [];
    for (const c of probables) {
      const pieza = await prepararExistente(c);
      if (pieza.tipo === "no") { motivos.push(pieza.motivo); yield ev({ tipo: "crecer.descartado" as const, nombre: c.nombre, motivo: pieza.motivo, rastro: rastro() }); continue; }
      const sin = yield* medirSin();
      yield ev({ tipo: "crecer.probando" as const, que: "con" as const, nombre: c.nombre, detalle: "haciendo tu tarea CON ella, en una copia aislada; la pieza corre en su caja" });
      let con: ResultadoTarea;
      try { con = await correrTarea({ ...comun, scratch, piezas: pieza.piezas }); } catch (e) {
        const m = `no se pudo hacer tu tarea con «${c.nombre}»: ${(e as Error).message}`;
        pieza.deshacer?.(); motivos.push(m);
        yield ev({ tipo: "crecer.descartado" as const, nombre: c.nombre, motivo: m, rastro: rastro(), ...(pieza.deshacer ? { deshecho: true } : {}) });
        continue;
      }
      const d = await decidir(c.nombre, tareaTexto, con, sin, { ...(o.margenFichas ? { margenFichas: o.margenFichas } : {}), ahora });
      const recibo = armarRecibo(c.id, c.nombre, c.origen === "catalogo" ? "catalogo" : "instalado", "servidor", con, sin, d, []);
      yield ev({ tipo: "crecer.recibo" as const, recibo });
      if (d.veredicto === "mejora") {
        const g = pieza.guardar(recibo);
        motivos.push(`${c.nombre}: ${d.motivo}`);
        yield ev({ tipo: "crecer.guardado" as const, id: c.id, nombre: c.nombre, ...g });
        return { estado: c.origen === "catalogo" ? "del-catalogo" : "ya-instalada", nombre: c.nombre, recibo, motivos };
      }
      pieza.deshacer?.(); motivos.push(`${c.nombre}: ${d.motivo}`);
      yield ev({ tipo: "crecer.descartado" as const, nombre: c.nombre, motivo: `${d.motivo}${pieza.deshacer ? " (se deshizo: la raíz quedó como estaba)" : " (se conserva instalada: sirve para otras cosas)"}`, rastro: rastro(), ...(pieza.deshacer ? { deshecho: true } : {}) });
    }

    // ---- 3. SI NO EXISTE (o no sirvió): CREARLO -------------------------------------------------------------------------------------
    const motivoCrear = probables.length > 0 ? "lo que existía no mejoró tu tarea" : "no existe nada que encaje";
    const usados = [...new Set([...skills.lista().map((s) => s.nombre), ...almacen.lista().map((e) => e.nombre), ...(o.tienda?.instalado().map((i) => i.nombre) ?? [])])];
    const ficheros = nombresDeFichero(o.carpeta);
    const maxIntentos = o.intentosCreacion ?? 2;
    let errorAnterior: string | undefined;
    for (let intento = 1; intento <= maxIntentos; intento++) {
      yield ev({ tipo: "crecer.creando" as const, fase: "pidiendo" as const, motivo: `${motivoCrear}: le pido al modelo que lo escriba${intento > 1 ? " (segundo intento, con lo que falló)" : ""}` });
      let creacion: Creacion;
      try { creacion = await o.roles.crear({ peticion: o.peticion, ficheros, motivo: motivoCrear, usados, ...(errorAnterior ? { errorAnterior } : {}) }); if (usados.includes(creacion.nombre)) throw new ErrorCreacion(`el nombre «${creacion.nombre}» ya existe`); }
      catch (e) { errorAnterior = (e as Error).message; motivos.push(`creación rechazada: ${errorAnterior}`); yield ev({ tipo: "crecer.creando" as const, fase: "rechazada" as const, motivo: errorAnterior }); continue; }
      const base = path.join(scratch, "creada", creacion.clase === "skill" ? "skills" : "mcp");
      const { carpeta, ficheros: escritos } = escribirCreacion(creacion, base);
      const avisosCodigo = revisarCodigo(creacion);
      yield ev({ tipo: "crecer.creando" as const, fase: "escrita" as const, motivo: "escrita en una carpeta efímera; solo correrá dentro del aislamiento y se borra si no mejora", clase: creacion.clase, nombre: creacion.nombre, ficheros: escritos, avisos: avisosCodigo });
      const piezas: PiezasDePrueba = creacion.clase === "skill"
        ? { skills: new AlmacenSkills([base]) }
        : { mcp: [defMcpCreada(creacion.nombre, carpeta, { ocultar: [o.raiz] }) satisfies DefServidorMcp] };
      const sin = yield* medirSin();
      yield ev({ tipo: "crecer.probando" as const, que: "con" as const, nombre: creacion.nombre, detalle: "haciendo tu tarea CON lo creado, en una copia aislada" });
      let con: ResultadoTarea;
      try { con = await correrTarea({ ...comun, scratch, piezas }); } catch (e) {
        const m = `lo creado no pudo probarse: ${(e as Error).message}`;
        motivos.push(m);
        yield ev({ tipo: "crecer.descartado" as const, nombre: creacion.nombre, motivo: m, rastro: rastro() });
        return { estado: "nada", nombre: creacion.nombre, motivos };
      }
      const d = await decidir(creacion.nombre, tareaTexto, con, sin, { ...(o.margenFichas ? { margenFichas: o.margenFichas } : {}), ahora });
      const recibo = armarRecibo(`creada:${creacion.nombre}`, creacion.nombre, "creada", creacion.clase, con, sin, d, avisosCodigo);
      yield ev({ tipo: "crecer.recibo" as const, recibo });
      if (d.veredicto !== "mejora") {
        motivos.push(`${creacion.nombre}: ${d.motivo}`);
        yield ev({ tipo: "crecer.descartado" as const, nombre: creacion.nombre, motivo: d.motivo, rastro: rastro() });
        return { estado: "nada", nombre: creacion.nombre, recibo, motivos };
      }
      // ---- 4. QUEDARSE SOLO CON LO QUE SIRVE ----------------------------------------------------------------------------------------
      const entrada = almacen.guardar(creacion, carpeta, recibo, creacion.clase === "skill" ? ["ficheros"] : ["procesos", "ficheros"], ahora());
      efecto.anotar(d.comparacion);
      // ---- 5. COMPARTIR (sin publicar nada) ------------------------------------------------------------------------------------------
      const emp = o.licencia ? empaquetarParaTienda(almacen, creacion.nombre, { licencia: o.licencia, privados, ahora }) : undefined;
      const compartir = !o.licencia ? { estado: "falta-licencia" as const, motivos: ["elige una licencia (--licencia MIT, Apache-2.0…) para dejarlo listo para la Tienda"] }
        : emp && emp.ok ? { estado: "lista" as const, motivos: [] as string[] } : { estado: "bloqueada" as const, motivos: emp && !emp.ok ? [...emp.motivos] : [] };
      yield ev({ tipo: "crecer.guardado" as const, id: recibo.id, nombre: creacion.nombre, etiqueta: "creada por ti" as const, donde: entrada.carpeta, hash: entrada.hash, recibo: entrada.recibo, deshacer: `npm run esme -- --crecer-quitar ${creacion.nombre}`, compartir });
      if (emp && emp.ok) yield ev({ tipo: "crecer.lista-para-compartir" as const, nombre: creacion.nombre, paquete: emp.relativa, licencia: emp.licencia, ficheros: emp.ficheros, publicado: false as const });
      return { estado: "creada", nombre: creacion.nombre, recibo, ...(emp && emp.ok ? { paquete: emp.relativa } : {}), motivos: [d.motivo, ...compartir.motivos] };
    }
    return { estado: "nada", motivos: motivos.length ? motivos : ["no se pudo crear nada que valga"] };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  // ---- ayudas ------------------------------------------------------------------------------------------------------------------
  type Existente =
    | { tipo: "no"; motivo: string }
    | { tipo: "si"; piezas: PiezasDePrueba; deshacer?: () => void; guardar: (r: ReciboCrecer) => { etiqueta: "del catálogo" | "ya instalada"; donde: string; hash: string; recibo: string; deshacer: string } };

  async function prepararExistente(c: Candidato): Promise<Existente> {
    if (c.origen === "catalogo") {
      const tienda = o.tienda!;
      const m = tienda.manifiestoDe(c.id);
      const concedido = await (o.conceder?.(m) ?? Promise.resolve(null));
      if (!concedido) return { tipo: "no", motivo: `no se instaló «${c.nombre}»: nadie concedió sus permisos obligatorios (sin permiso no se instala nada)` };
      const r = await tienda.instalar(c.id, { concedido });
      if (r.estado !== "instalado") return { tipo: "no", motivo: `la Tienda no instaló «${c.nombre}»: ${r.motivos.join("; ") || r.estado}` };
      const slug = slugDe(c.id);
      const defs = tienda.paraArrancar().mcp.filter((d) => d.id === slug.slice(0, 40));
      const deshacer = () => { tienda.desinstalar(c.id); };
      if (defs.length === 0) { deshacer(); return { tipo: "no", motivo: `«${c.nombre}» quedó instalada pero no se pudo arrancar: se deshizo` }; }
      return {
        tipo: "si", piezas: { mcp: defs }, deshacer,
        guardar: (recibo) => {
          const dir = path.join(o.raiz, "crecer", "recibos");
          mkdirSync(dir, { recursive: true });
          writeFileSync(path.join(dir, `${slug}.json`), JSON.stringify(recibo, null, 2) + "\n", { mode: 0o644 });
          const e = tienda.instalado().find((i) => i.id === c.id);
          return { etiqueta: "del catálogo", donde: e?.carpeta ?? `extensiones/${slug}`, hash: e?.hash ?? "", recibo: path.posix.join("crecer", "recibos", `${slug}.json`), deshacer: `npm run esme -- --tienda desinstalar ${c.id}` };
        },
      };
    }
    // Ya instalada: una skill (creada antes o puesta por la persona) o un servidor creado.
    if (c.id.startsWith("skill-instalada:")) {
      const alm = soloSkill(skills_(), c.nombre);
      if (alm.lista().length === 0) return { tipo: "no", motivo: `la skill «${c.nombre}» no está sana: se ignora` };
      return { tipo: "si", piezas: { skills: alm }, guardar: () => ({ etiqueta: "ya instalada", donde: "(ya estaba)", hash: "", recibo: "(el de cuando se guardó)", deshacer: "—" }) };
    }
    if (c.id.startsWith("creada:")) {
      const def = almacen.paraArrancarMcp(o.home).mcp.find((d) => d.id === c.nombre.slice(0, 40));
      if (!def) return { tipo: "no", motivo: `«${c.nombre}» cambió desde que se creó: está bloqueada` };
      return { tipo: "si", piezas: { mcp: [def] }, guardar: () => ({ etiqueta: "ya instalada", donde: "(ya estaba)", hash: "", recibo: "(el de cuando se guardó)", deshacer: "—" }) };
    }
    return { tipo: "no", motivo: `«${c.nombre}» no se puede probar aquí` };
  }
  function skills_(): AlmacenSkills { return skillsSanas(); }
}
void statSync;
