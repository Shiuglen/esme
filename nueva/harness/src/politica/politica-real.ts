// Política real (paso 4). `decidir(llamada, contexto)` devuelve permitir, preguntar o denegar y el perfil de
// aislamiento con el que debe correr la llamada.
// Modos que elige la persona:
//  - `preguntar-siempre`: salvo lo que una regla permita y leer dentro de la copia, todo se pregunta.
//  - `auto-en-aislamiento` (predeterminado): leer es libre; escribir dentro de la copia es libre; las órdenes corren
//    aisladas sin preguntar; lo que quiera salir de la copia, usar la red o correr sin aislar se pregunta.
//  - `completo`: nunca predeterminado. Las órdenes corren SIN aislar. Siguen vigentes las reglas «denegar», la lista de
//    secretos y el `.git` de la copia.
// Garantiza: una regla de prefijo nunca saca una orden del aislamiento ni la autoriza a salir de la copia; si no hay
// aislamiento, una orden con perfil distinto de `completo` se convierte en «preguntar»; si una orden no se puede partir
// con seguridad, se pregunta.
import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type {
  ContextoPolitica, Decision, LlamadaEvaluable, PerfilAislamiento, Politica, ReglaRecordada, Sesion,
} from "../contratos/index.js";
import { SECRETOS_POR_DEFECTO, crearGuardaSecretos, zocalosPorDefecto, type Aislamiento } from "../aislamiento/index.js";
import { contenida, dentroDe, problema, resolverReal, rutaCruda } from "../falsos/politica-falsa.js";
import { analizarOrden, type Parte } from "./orden.js";
import { REGLAS_POR_DEFECTO, proponerPrefijo, reglaQueManda, type ReglaConCapa, type ReglaPrefijo } from "./reglas.js";

export type ModoPermisos = "preguntar-siempre" | "auto-en-aislamiento" | "completo";
export const MODOS: readonly ModoPermisos[] = ["preguntar-siempre", "auto-en-aislamiento", "completo"];
export const MODO_POR_DEFECTO: ModoPermisos = "auto-en-aislamiento";

export type OpcionesPoliticaReal = {
  readonly modo?: ModoPermisos;
  /** Solo hace falta `disponible()`: así una prueba inyecta un detector. */
  readonly aislamiento: Pick<Aislamiento, "disponible">;
  /** Sesión donde se guarda «permitir siempre este prefijo». Sin ella, en memoria de la política. */
  readonly sesion?: Pick<Sesion, "rama" | "anadir">;
  readonly reglas?: readonly ReglaPrefijo[];
  readonly home?: string;
  readonly secretos?: readonly string[];
  readonly zocalos?: readonly string[];
  /** `--red`: permite red dentro del aislamiento sin preguntar. */
  readonly red?: boolean;
};

const ORDEN_PERFIL: Record<PerfilAislamiento, number> = { "solo-lectura": 0, "escritura-en-copia": 1, completo: 2 };
const mayor = (a: PerfilAislamiento, b: PerfilAislamiento) => (ORDEN_PERFIL[a] >= ORDEN_PERFIL[b] ? a : b);
const LIBRES_PARA_ESCRIBIR = new Set(["/dev/null", "/dev/stdout", "/dev/stderr"]);

export type PoliticaReal = Politica & { readonly modo: ModoPermisos; readonly reglasDeSesion: () => readonly ReglaRecordada[] };

export function crearPoliticaReal(o: OpcionesPoliticaReal): PoliticaReal {
  const modo = o.modo ?? MODO_POR_DEFECTO;
  const home = o.home ?? homedir();
  const secretos = o.secretos ?? SECRETOS_POR_DEFECTO;
  const zocalos = o.zocalos ?? zocalosPorDefecto();
  const enMemoria: ReglaRecordada[] = [];
  const reglasUsuario: ReglaConCapa[] = (o.reglas ?? []).map((r) => ({ ...r, capa: "usuario" as const }));
  const reglasDefecto: ReglaConCapa[] = REGLAS_POR_DEFECTO.map((r) => ({ ...r, capa: "defecto" as const }));

  const deSesion = (): ReglaRecordada[] => {
    if (!o.sesion) return enMemoria;
    return o.sesion.rama().flatMap((e) => (e.tipo === "regla" ? [{ prefijo: e.prefijo, accion: e.accion, ...(e.red ? { red: true } : {}) }] : []));
  };
  const reglas = (): ReglaConCapa[] => [
    ...reglasUsuario,
    ...deSesion().map((r): ReglaConCapa => ({ prefijo: r.prefijo, accion: "permitir", red: r.red, capa: "sesion" })),
    ...reglasDefecto,
  ];

  // ---------- rutas protegidas (secretos) ----------
  // La misma lista (y los nombres que delatan un secreto) que tapa el aislamiento: una sola fuente de verdad.
  const esSecreto = crearGuardaSecretos({ home, secretos, zocalos });

  // ---------- herramientas de ficheros ----------
  async function decidirFicheros(ll: LlamadaEvaluable, ctx: ContextoPolitica): Promise<Decision> {
    const lee = ll.efectos.includes("leer");
    const escribe = ll.efectos.includes("escribir");
    const perfilBase: PerfilAislamiento = escribe ? "escritura-en-copia" : "solo-lectura";
    for (const r of ll.rutas) {
      const s = await esSecreto(r);
      if (s) return { accion: "denegar", perfil: "solo-lectura", motivo: `ruta protegida (secretos): ${r}` };
    }
    if (escribe) {
      for (const r of ll.rutas) {
        if (modo === "completo") {
          const raiz = await realpath(ctx.carpeta);
          const real = await resolverReal(rutaCruda(ctx.carpeta, r)).catch(() => undefined);
          if (real && contenida(raiz, real) && path.relative(raiz, real).split(path.sep)[0] === ".git") return { accion: "denegar", perfil: "solo-lectura", motivo: `escribir en .git: ${r}` };
        } else {
          const p = await problema(ctx.carpeta, r);
          if (p) return { accion: "denegar", perfil: "solo-lectura", motivo: p };
        }
      }
    }
    if (lee && modo !== "completo") {
      const env = ll.rutas.find((r) => /^\.env(\..*)?$/.test(path.basename(r)));
      if (env) return { accion: "preguntar", perfil: "solo-lectura", motivo: `fichero de entorno que suele guardar claves: ${path.basename(env)}` };
    }
    if (modo === "completo") return { accion: "permitir", perfil: "completo", motivo: "modo completo" };
    if (modo === "preguntar-siempre") {
      if (escribe) return { accion: "preguntar", perfil: perfilBase, motivo: "modo preguntar-siempre: escribir" };
      const fuera = ll.rutas.find((r) => !dentroDe(ctx.carpeta, r));
      if (fuera) return { accion: "preguntar", perfil: perfilBase, motivo: `modo preguntar-siempre: leer fuera de la copia (${fuera})` };
    }
    return { accion: "permitir", perfil: perfilBase, motivo: escribe ? "escritura dentro de la copia" : "lectura" };
  }

  // ---------- órdenes de shell ----------
  async function saleDeLaCopia(destino: string | null, carpeta: string): Promise<string | undefined> {
    if (destino === null) return "destino de redirección no resoluble (variable, comodín o tilde)";
    if (LIBRES_PARA_ESCRIBIR.has(destino)) return undefined;
    const abs = rutaCruda(carpeta, destino);
    const lexico = path.resolve(carpeta, destino);
    if (dentroDe(carpeta, destino)) {
      try {
        const raiz = await realpath(carpeta);
        const real = await resolverReal(abs);
        if (contenida(raiz, real)) return undefined;
        return `la redirección sale de la copia por un enlace: ${destino} → ${real}`;
      } catch { return `destino no resoluble: ${destino}`; }
    }
    if (lexico === "/tmp" || lexico.startsWith("/tmp/")) return undefined; // /tmp es privado dentro del aislamiento
    return `la orden escribe fuera de la copia: ${destino}`;
  }

  async function decidirOrden(orden: string, ctx: ContextoPolitica): Promise<Decision> {
    const todas = reglas();
    const analisis = analizarOrden(orden);
    // «denegar» vale en todos los modos, también sobre cada parte de una orden compuesta.
    if (analisis.ok) {
      for (const p of analisis.partes) {
        const r = reglaQueManda(todas, p.argv);
        if (r?.accion === "denegar") return { accion: "denegar", perfil: "solo-lectura", motivo: r.motivo ?? `regla: ${r.prefijo.join(" ")}` };
      }
    } else {
      // La orden no se puede partir con seguridad (`$(…)`, comillas invertidas, subshell…): «denegar» sigue valiendo.
      // Se busca una orden denegada en CUALQUIER punto del texto (por trozos separados en cualquier delimitador de shell);
      // es conservador a propósito: preferible denegar «echo $(date) sudo» que dejar pasar «echo $(sudo reboot)».
      const trozos = orden.split(/[\s;&|()`$<>{}'"\\]+/).filter(Boolean);
      for (let i = 0; i < trozos.length; i++) {
        const r = reglaQueManda(todas, trozos.slice(i));
        if (r?.accion === "denegar") return { accion: "denegar", perfil: "solo-lectura", motivo: `${r.motivo ?? `regla: ${r.prefijo.join(" ")}`} (dentro de una orden que no se puede leer con seguridad)` };
      }
    }
    if (modo === "completo") return { accion: "permitir", perfil: "completo", motivo: "modo completo: la orden corre sin aislar" };

    const motivos: string[] = [];
    let perfil: PerfilAislamiento = "solo-lectura";
    let red = false;
    let fuera = false; // pedir salir del aislamiento (solo con aprobación explícita y sin recordar)
    let ofrecerPrefijo = true;

    if (!analisis.ok) {
      motivos.push(`no puedo leer la orden con seguridad (${analisis.motivo}): cada parte tendría que pasar su regla`);
      perfil = "escritura-en-copia";
      ofrecerPrefijo = false;
    } else {
      const partes: readonly Parte[] = analisis.partes;
      for (const p of partes) {
        const r = reglaQueManda(todas, p.argv);
        const nombre = p.argv.slice(0, Math.min(p.argv.length, 2)).join(" ");
        if (r?.accion === "permitir") {
          perfil = mayor(perfil, r.perfil ?? "escritura-en-copia");
          if (r.red) red = true;
        } else if (r?.accion === "preguntar") {
          if (r.red && o.red) { red = true; perfil = mayor(perfil, "escritura-en-copia"); }
          else { motivos.push(r.motivo ?? `la regla «${r.prefijo.join(" ")}» pide confirmación`); perfil = mayor(perfil, "escritura-en-copia"); if (r.red) red = true; }
        } else if (modo === "preguntar-siempre") {
          motivos.push(`modo preguntar-siempre: no hay regla que permita «${nombre}»`);
          perfil = mayor(perfil, "escritura-en-copia");
        } else perfil = mayor(perfil, "escritura-en-copia");
        for (const d of p.redirecciones) {
          if (!d.escribe) continue;
          perfil = mayor(perfil, "escritura-en-copia");
          const s = await saleDeLaCopia(d.destino, ctx.carpeta);
          if (s) { motivos.push(s); fuera = true; }
          else if (modo === "preguntar-siempre") motivos.push("modo preguntar-siempre: la orden escribe en la copia");
        }
      }
      if (partes.length > 1 || partes.some((p) => p.redirecciones.length > 0)) ofrecerPrefijo = false;
    }
    if (o.red) red = true;

    // Sin aislamiento, nada corre «en silencio»: se pregunta si se ejecuta sin aislar.
    const estado = await o.aislamiento.disponible();
    if (!estado.disponible) {
      motivos.push(`no hay aislamiento disponible (${estado.motivo ?? "desconocido"}): la orden correría sin aislar`);
      fuera = true;
    }
    if (motivos.length === 0) return { accion: "permitir", perfil, motivo: `dentro del aislamiento (${perfil})${red ? " con red" : ""}`, ...(red ? { red: true } : {}) };
    const prefijo = ofrecerPrefijo && !fuera && analisis.ok ? proponerPrefijo(analisis.partes[0]!.argv) : undefined;
    return {
      accion: "preguntar",
      perfil: fuera ? "completo" : perfil,
      motivo: motivos.join("; "),
      ...(red && !fuera ? { red: true } : {}),
      ...(prefijo ? { prefijo } : {}),
    };
  }

  return {
    modo,
    reglasDeSesion: deSesion,
    recordar(regla: ReglaRecordada) {
      if (o.sesion) o.sesion.anadir({ tipo: "regla", prefijo: regla.prefijo, accion: "permitir", ...(regla.red ? { red: true } : {}) });
      else enMemoria.push(regla);
    },
    async decidir(ll: LlamadaEvaluable, ctx: ContextoPolitica): Promise<Decision> {
      if (ll.efectos.includes("ejecutar")) {
        if (ll.orden === undefined) {
          if (modo === "completo") return { accion: "permitir", perfil: "completo", motivo: "modo completo" };
          return { accion: "preguntar", perfil: "completo", motivo: `la herramienta «${ll.herramienta}» ejecuta algo que no se puede leer: correría sin aislar` };
        }
        return decidirOrden(ll.orden, ctx);
      }
      if (ll.efectos.includes("red")) {
        if (modo === "completo" || o.red) return { accion: "permitir", perfil: modo === "completo" ? "completo" : "escritura-en-copia", motivo: "red permitida", red: true };
        return { accion: "preguntar", perfil: "escritura-en-copia", motivo: "usar la red requiere permiso", red: true };
      }
      return decidirFicheros(ll, ctx);
    },
  };
}
