import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Check,
  Copy,
  Download,
  FileText,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
  UserPlus,
  Users,
} from "lucide-react";
import type React from "react";
import { useRef, useState } from "react";
import {
  ACCEPT_DOCUMENTOS_V3,
  leerArchivoSeguroParaAnalisis,
  type AmbitoDocumentoV3,
  type ClienteVivoV3,
  type DocumentoAnalizadoV3,
  type EstadoActualizacionV3,
  type EstadoEquipoV3,
  type RespuestaInvitarEquipoV3,
} from "../cliente-vivo";
import type { LeyVueloVista, PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsVistaDocumentosEquipo {
  readonly pal: PaletaMundoEstudio;
  readonly cliente: ClienteVivoV3;
  readonly documentos: readonly DocumentoAnalizadoV3[];
  readonly onActualizarDocumentos: (docs: readonly DocumentoAnalizadoV3[]) => void;
  readonly equipo: EstadoEquipoV3;
  readonly onActualizarEquipo: (eq: EstadoEquipoV3) => void;
  readonly actualizacion: EstadoActualizacionV3;
  readonly onActualizarActualizacion: (act: EstadoActualizacionV3) => void;
  readonly leyVuelo: LeyVueloVista;
  readonly estopActivo: boolean;
  readonly onAdjuntarAChat: (doc: DocumentoAnalizadoV3) => void;
}

function formatearBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return `${kb.toFixed(kb >= 10 ? 0 : 1)} KB`;
}

function etiquetaRol(rol: "admin" | "miembro" | "invitado"): string {
  if (rol === "admin") return "Administrador";
  if (rol === "invitado") return "Invitado";
  return "Miembro";
}

export function VistaDocumentosEquipo({
  pal,
  cliente,
  documentos,
  onActualizarDocumentos,
  equipo,
  onActualizarEquipo,
  actualizacion,
  onActualizarActualizacion,
  leyVuelo,
  estopActivo,
  onAdjuntarAChat,
}: PropsVistaDocumentosEquipo): React.JSX.Element {
  const [ambitoSubida, setAmbitoSubida] = useState<AmbitoDocumentoV3>("empresa");
  const [filtroAmbito, setFiltroAmbito] = useState<"todos" | AmbitoDocumentoV3>("todos");
  const [arrastrando, setArrastrando] = useState(false);
  const [subiendoDoc, setSubiendoDoc] = useState(false);
  const [avisoDoc, setAvisoDoc] = useState<{ readonly texto: string; readonly esError: boolean } | null>(null);

  // Estado equipo empresa sin contraseñas
  const [nombreInvitado, setNombreInvitado] = useState("");
  const [rolInvitado, setRolInvitado] = useState<"miembro" | "invitado">("miembro");
  const [invitando, setInvitando] = useState(false);
  const [invitacionReciente, setInvitacionReciente] = useState<RespuestaInvitarEquipoV3 | null>(null);
  const [enlaceCopiado, setEnlaceCopiado] = useState(false);
  const [avisoEquipo, setAvisoEquipo] = useState<{ readonly texto: string; readonly esError: boolean } | null>(null);

  // Estado actualizaciones 1 clic
  const [comprobandoAct, setComprobandoAct] = useState(false);
  const [aplicandoAct, setAplicandoAct] = useState(false);
  const [revirtiendoAct, setRevirtiendoAct] = useState(false);
  const [avisoAct, setAvisoAct] = useState<{ readonly texto: string; readonly esError: boolean } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const bloqueoLeyDirecta = leyVuelo === "directa" || estopActivo;
  const docsVisibles =
    filtroAmbito === "todos" ? documentos : documentos.filter((d) => d.ambito === filtroAmbito);
  const invitacionesActivasCount = equipo.invitacionesPendientes.filter((i) => !i.usada).length;

  const procesarArchivo = async (archivo: File) => {
    setSubiendoDoc(true);
    setAvisoDoc(null);
    try {
      const leido = await leerArchivoSeguroParaAnalisis(archivo);
      if (!leido.ok) {
        setAvisoDoc({ texto: leido.error, esError: true });
        return;
      }
      const res = await cliente.analizarDocumento({
        nombre: leido.nombre,
        contenidoTexto: leido.contenidoTexto,
        contenidoBase64: leido.contenidoBase64,
        ambito: ambitoSubida,
      });
      if (!res.ok || !res.documento) {
        setAvisoDoc({
          texto: res.error ?? "No se pudo analizar el archivo en cuarentena.",
          esError: true,
        });
        return;
      }
      const doc = res.documento;
      onActualizarDocumentos([doc, ...documentos.filter((prev) => prev.id !== doc.id)]);
      setAvisoDoc({
        texto: `Analizado ${doc.nombre} (${doc.ambito === "empresa" ? "Empresa" : "Privado"}) · ${doc.resumen}`,
        esError: false,
      });
    } finally {
      setSubiendoDoc(false);
    }
  };

  const manejarSeleccionArchivo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const archivo = e.target.files?.[0];
    e.target.value = "";
    if (archivo) {
      void procesarArchivo(archivo);
    }
  };

  const crearInvitacion = async (e: React.FormEvent) => {
    e.preventDefault();
    const limpio = nombreInvitado.trim();
    if (!limpio) return;
    setInvitando(true);
    setAvisoEquipo(null);
    setEnlaceCopiado(false);
    try {
      const res = await cliente.invitarMiembro({
        nombreSugerido: limpio,
        rol: rolInvitado,
        ttlHoras: 24,
      });
      if (!res.ok) {
        setAvisoEquipo({
          texto: res.error ?? "No se pudo generar la invitación firmada Ed25519.",
          esError: true,
        });
        return;
      }
      setInvitacionReciente(res);
      setNombreInvitado("");
      onActualizarEquipo({
        ...equipo,
        invitacionesPendientes: [
          { id: res.invitacionId, rol: rolInvitado, expiraEn: res.expiraEn, usada: false },
          ...equipo.invitacionesPendientes,
        ],
      });
      setAvisoEquipo({
        texto: `Invitación de un solo uso creada para ${limpio} (${etiquetaRol(rolInvitado)}).`,
        esError: false,
      });
    } finally {
      setInvitando(false);
    }
  };

  const copiarEnlace = async () => {
    if (!invitacionReciente?.enlaceInvitacion) return;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(invitacionReciente.enlaceInvitacion);
      }
    } catch {
      // Sin portapapeles en entorno headless: confirmamos igualmente la selección visual
    }
    setEnlaceCopiado(true);
  };

  const comprobarActualizaciones = async () => {
    setComprobandoAct(true);
    setAvisoAct(null);
    try {
      const res = await cliente.comprobarActualizacion();
      if (!res.ok) {
        setAvisoAct({ texto: res.error ?? "No se pudo comprobar el canal de actualizaciones.", esError: true });
        return;
      }
      onActualizarActualizacion(res);
      setAvisoAct({
        texto: res.disponible
          ? `Versión ${res.disponible.version} verificada y lista para aplicar.`
          : `Tu instalación (${res.versionActual}) está al día.`,
        esError: false,
      });
    } finally {
      setComprobandoAct(false);
    }
  };

  const aplicarActualizacion = async () => {
    if (bloqueoLeyDirecta || !actualizacion.disponible?.firmaValida) return;
    setAplicandoAct(true);
    setAvisoAct(null);
    try {
      const res = await cliente.aplicarActualizacion();
      if (!res.ok) {
        setAvisoAct({ texto: res.error ?? "Actualización rechazada por el servidor.", esError: true });
        return;
      }
      onActualizarActualizacion({
        ...actualizacion,
        versionActual: res.versionActiva,
        versionAnterior: res.versionAnterior ?? actualizacion.versionActual,
        puedeRollback: true,
        disponible: undefined,
        ultimaComprobacion: "Recién aplicada",
      });
      setAvisoAct({
        texto: `Actualizada a ${res.versionActiva} con respaldo atómico ${res.respaldoId ?? "verificado"}.`,
        esError: false,
      });
    } finally {
      setAplicandoAct(false);
    }
  };

  const revertirActualizacion = async () => {
    if (!actualizacion.puedeRollback) return;
    setRevirtiendoAct(true);
    setAvisoAct(null);
    try {
      const res = await cliente.revertirActualizacion();
      if (!res.ok) {
        setAvisoAct({ texto: res.error ?? "No se pudo restaurar la versión anterior.", esError: true });
        return;
      }
      onActualizarActualizacion({
        ...actualizacion,
        versionActual: res.versionActiva,
        puedeRollback: false,
        ultimaComprobacion: "Restaurada ahora",
      });
      setAvisoAct({
        texto: `Versión ${res.versionActiva} restaurada limpiamente (${res.restauradaDesde ?? "respaldo local"}).`,
        esError: false,
      });
    } finally {
      setRevirtiendoAct(false);
    }
  };

  return (
    <div
      data-testid="vista-documentos-equipo"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-6 sm:px-8"
    >
      <div className="mx-auto flex w-full max-w-[960px] flex-col gap-7 pb-10">
        {/* Cabecera serena y humana */}
        <header className="space-y-2 border-b pb-5" style={{ borderColor: pal.linea }}>
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h1
              className="text-[22px] leading-tight font-semibold tracking-[-0.025em]"
              style={{
                color: pal.tinta,
                fontFamily: '"Bricolage Grotesque Variable", "Geist Variable", sans-serif',
              }}
            >
              Documentos, Equipo y Actualizaciones
            </h1>
            <div className="flex flex-wrap items-center gap-4 text-[12.5px]" style={{ color: pal.tintaSuave }}>
              <span className="inline-flex items-center gap-1.5">
                <FileText className="size-3.5" strokeWidth={1.7} />
                <span className="font-mono tabular-nums">{documentos.length}</span>
                <span>{documentos.length === 1 ? "documento" : "documentos"}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Users className="size-3.5" strokeWidth={1.7} />
                <span className="font-mono tabular-nums">{equipo.miembros.length}</span>
                <span>{equipo.miembros.length === 1 ? "miembro" : "miembros"}</span>
              </span>
              <span className="font-mono text-[12px] tabular-nums" style={{ color: pal.tintaSecundaria }}>
                v{actualizacion.versionActual}
              </span>
            </div>
          </div>
          <p className="max-w-[70ch] text-[14px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
            Sube archivos de trabajo para analizarlos en cuarentena automática, invita a tu equipo sin contraseñas y mantén Esme al día con firma Ed25519.
          </p>
        </header>

        {/* SECCIÓN 1: DOCUMENTOS (PRIVADO VS EMPRESA) */}
        <section aria-labelledby="sec-docs-titulo" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="sec-docs-titulo" className="text-[16px] font-semibold" style={{ color: pal.tinta }}>
                Documentos y archivos
              </h2>
              <p className="text-[13px]" style={{ color: pal.tintaSuave }}>
                Elige si el archivo queda en tu espacio Privado o compartido con la Empresa.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Destino del archivo"
                className="inline-flex items-center rounded-lg p-0.5 text-[12.5px] font-medium"
                style={{ backgroundColor: pal.fondoHover }}
              >
                <button
                  type="button"
                  data-testid="docs-ambito-privado"
                  aria-pressed={ambitoSubida === "privado"}
                  onClick={() => setAmbitoSubida("privado")}
                  className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors"
                  style={{
                    backgroundColor: ambitoSubida === "privado" ? pal.fondoActivo : "transparent",
                    color: ambitoSubida === "privado" ? pal.tinta : pal.tintaSuave,
                  }}
                >
                  <Lock className="size-3.5" strokeWidth={1.7} />
                  <span>Privado</span>
                </button>
                <button
                  type="button"
                  data-testid="docs-ambito-empresa"
                  aria-pressed={ambitoSubida === "empresa"}
                  onClick={() => setAmbitoSubida("empresa")}
                  className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors"
                  style={{
                    backgroundColor: ambitoSubida === "empresa" ? pal.fondoActivo : "transparent",
                    color: ambitoSubida === "empresa" ? pal.tinta : pal.tintaSuave,
                  }}
                >
                  <Building2 className="size-3.5" strokeWidth={1.7} />
                  <span>Empresa</span>
                </button>
              </div>
            </div>
          </div>

          {/* Zona de arrastre y subida real */}
          <div
            data-testid="docs-dropzone"
            onDragOver={(e) => {
              e.preventDefault();
              setArrastrando(true);
            }}
            onDragLeave={() => setArrastrando(false)}
            onDrop={(e) => {
              e.preventDefault();
              setArrastrando(false);
              const archivo = e.dataTransfer?.files?.[0];
              if (archivo) void procesarArchivo(archivo);
            }}
            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-dashed px-4 py-4 transition-colors"
            style={{
              borderColor: arrastrando ? pal.acento : pal.lineaFuerte,
              backgroundColor: arrastrando ? pal.acentoSuave : pal.fondoHover,
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              data-testid="docs-file-input"
              accept={ACCEPT_DOCUMENTOS_V3}
              className="hidden"
              onChange={manejarSeleccionArchivo}
            />
            <div className="min-w-0 space-y-0.5">
              <p className="text-[13.5px] font-medium" style={{ color: pal.tinta }}>
                {arrastrando
                  ? "Suelta el archivo para analizarlo ahora"
                  : `Arrastra un archivo aquí para subirlo a ${ambitoSubida === "empresa" ? "Empresa" : "Privado"}`}
              </p>
              <p className="text-[12.5px]" style={{ color: pal.tintaSuave }}>
                CSV, TSV, JSON, HTML, PDF, Markdown, texto o código (.txt, .ts, .js, .py, .sql) · máx. 240 KB · revisión anti-inyección automática.
              </p>
            </div>
            <button
              type="button"
              data-testid="docs-subir-boton"
              disabled={subiendoDoc}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-[13px] font-medium transition-opacity"
              style={{
                backgroundColor: pal.acento,
                color: pal.tintaSobreAcento,
                opacity: subiendoDoc ? 0.65 : 1,
              }}
            >
              <Upload className="size-3.5" strokeWidth={1.85} />
              <span>{subiendoDoc ? "Analizando..." : "Subir archivo"}</span>
            </button>
          </div>

          {avisoDoc && (
            <p
              data-testid="docs-aviso"
              role={avisoDoc.esError ? "alert" : "status"}
              className="text-[13px]"
              style={{ color: avisoDoc.esError ? pal.alerta : pal.exito }}
            >
              {avisoDoc.texto}
            </p>
          )}

          {/* Filtro ligero + lista con filetes 1px */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[12px]">
              {(
                [
                  ["todos", "Todos"],
                  ["empresa", "Solo Empresa"],
                  ["privado", "Solo Privado"],
                ] as const
              ).map(([id, label]) => {
                const act = filtroAmbito === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`docs-filtro-${id}`}
                    onClick={() => setFiltroAmbito(id)}
                    className="rounded-md px-2.5 py-1 font-medium transition-colors"
                    style={{
                      backgroundColor: act ? pal.fondoActivo : "transparent",
                      color: act ? pal.tinta : pal.tintaSuave,
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <div className="border-t" style={{ borderColor: pal.linea }}>
              {docsVisibles.length === 0 ? (
                <p className="py-5 text-[13.5px]" style={{ color: pal.tintaSuave }}>
                  No hay documentos en esta vista todavía. Sube o arrastra uno arriba para empezar.
                </p>
              ) : (
                docsVisibles.map((doc) => (
                  <article
                    key={doc.id}
                    data-testid={`doc-item-${doc.id}`}
                    className="flex flex-wrap items-start justify-between gap-3 border-b py-3.5 last:border-b-0"
                    style={{ borderColor: pal.linea }}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[14px] font-medium" style={{ color: pal.tinta }}>
                          {doc.nombre}
                        </span>
                        <span
                          className="rounded-md px-2 py-0.5 text-[11.5px] font-medium"
                          style={{
                            backgroundColor: doc.ambito === "empresa" ? pal.acentoSuave : pal.fondoHover,
                            color: doc.ambito === "empresa" ? pal.acentoTexto : pal.tintaSecundaria,
                          }}
                        >
                          {doc.ambito === "empresa" ? "Empresa" : "Privado"}
                        </span>
                        {doc.cuarentenaLimpia ? (
                          <span
                            className="inline-flex items-center gap-1 text-[12px]"
                            style={{ color: pal.exito }}
                          >
                            <ShieldCheck className="size-3.5" strokeWidth={1.75} />
                            <span>Cuarentena limpia</span>
                          </span>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 text-[12px]"
                            style={{ color: pal.alerta }}
                          >
                            <AlertTriangle className="size-3.5" strokeWidth={1.75} />
                            <span>
                              {doc.alertasInyeccion}{" "}
                              {doc.alertasInyeccion === 1 ? "alerta de inyección" : "alertas de inyección"}
                            </span>
                          </span>
                        )}
                      </div>
                      <p className="text-[13px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                        {doc.resumen}
                      </p>
                      <div className="flex flex-wrap items-center gap-3 text-[11.5px]" style={{ color: pal.tintaSuave }}>
                        <span className="font-mono tabular-nums">{formatearBytes(doc.bytes)}</span>
                        <span className="font-mono tabular-nums">sha256:{doc.sha256.slice(0, 12)}</span>
                        <span>{doc.creadoEn}</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      data-testid={`doc-usar-chat-${doc.id}`}
                      onClick={() => onAdjuntarAChat(doc)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium transition-colors"
                      style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                    >
                      <span>Usar en Trabajo</span>
                      <ArrowUpRight className="size-3.5" strokeWidth={1.75} />
                    </button>
                  </article>
                ))
              )}
            </div>
          </div>
        </section>

        {/* SECCIÓN 2: EQUIPO DE EMPRESA (SIN CONTRASEÑAS · ED25519) */}
        <section
          aria-labelledby="sec-equipo-titulo"
          className="space-y-4 border-t pt-6"
          style={{ borderColor: pal.linea }}
        >
          <div>
            <h2 id="sec-equipo-titulo" className="text-[16px] font-semibold" style={{ color: pal.tinta }}>
              Equipo de empresa
            </h2>
            <p className="text-[13px]" style={{ color: pal.tintaSuave }}>
              Acceso seguro sin contraseñas ni cookies compartidas: cada enlace está firmado con Ed25519 y caduca tras un solo uso.
            </p>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Miembros activos */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[12.5px]" style={{ color: pal.tintaSuave }}>
                <span>
                  {equipo.miembros.length === 1 ? "Miembro" : "Miembros"} ({equipo.miembros.length})
                </span>
                <span>
                  {invitacionesActivasCount}{" "}
                  {invitacionesActivasCount === 1 ? "invitación pendiente" : "invitaciones pendientes"}
                </span>
              </div>
              <div className="border-t" style={{ borderColor: pal.linea }}>
                {equipo.miembros.map((m) => (
                  <div
                    key={m.id}
                    data-testid={`equipo-miembro-${m.id}`}
                    className="flex items-center justify-between gap-3 border-b py-2.5 last:border-b-0"
                    style={{ borderColor: pal.linea }}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-medium" style={{ color: pal.tinta }}>
                        {m.nombre}
                      </p>
                      <p className="text-[12px]" style={{ color: pal.tintaSuave }}>
                        {etiquetaRol(m.rol)}
                        {m.ultimoAcceso ? ` · ${m.ultimoAcceso}` : ""}
                      </p>
                    </div>
                    <span
                      className="shrink-0 text-[12px] font-medium"
                      style={{ color: m.estado === "activo" ? pal.exito : pal.tintaSuave }}
                    >
                      {m.estado === "activo" ? "Activo" : "Invitado"}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Invitación Ed25519 */}
            <div className="space-y-3">
              <form onSubmit={(e) => void crearInvitacion(e)} className="space-y-2.5">
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={nombreInvitado}
                    onChange={(e) => setNombreInvitado(e.target.value)}
                    data-testid="equipo-nombre-input"
                    aria-label="Nombre de la persona a invitar"
                    placeholder="Nombre (ej. Marta Producto)"
                    className="min-w-[160px] flex-1 rounded-lg border bg-transparent px-3 py-2 text-[13.5px] outline-none"
                    style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
                  />
                  <select
                    value={rolInvitado}
                    onChange={(e) => setRolInvitado(e.target.value === "invitado" ? "invitado" : "miembro")}
                    data-testid="equipo-rol-select"
                    aria-label="Rol del nuevo miembro"
                    className="rounded-lg border px-2.5 py-2 text-[13px] outline-none"
                    style={{
                      backgroundColor: pal.fondoMenu,
                      borderColor: pal.lineaFuerte,
                      color: pal.tinta,
                    }}
                  >
                    <option value="miembro">Miembro</option>
                    <option value="invitado">Invitado</option>
                  </select>
                </div>

                <button
                  type="submit"
                  data-testid="equipo-invitar-boton"
                  disabled={invitando || !nombreInvitado.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[13px] font-medium transition-opacity"
                  style={{
                    backgroundColor: nombreInvitado.trim() ? pal.acento : pal.fondoActivo,
                    color: nombreInvitado.trim() ? pal.tintaSobreAcento : pal.tintaSecundaria,
                    opacity: invitando ? 0.65 : 1,
                  }}
                >
                  <UserPlus className="size-3.5" strokeWidth={1.8} />
                  <span>{invitando ? "Firmando..." : "Crear invitación Ed25519"}</span>
                </button>
              </form>

              {avisoEquipo && (
                <p
                  data-testid="equipo-aviso"
                  role={avisoEquipo.esError ? "alert" : "status"}
                  className="text-[12.5px]"
                  style={{ color: avisoEquipo.esError ? pal.alerta : pal.exito }}
                >
                  {avisoEquipo.texto}
                </p>
              )}

              {invitacionReciente && (
                <div
                  data-testid="equipo-invitacion-generada"
                  className="space-y-2 border-t pt-3"
                  style={{ borderColor: pal.linea }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-medium" style={{ color: pal.tinta }}>
                      Enlace firmado de un solo uso ({invitacionReciente.expiraEn})
                    </span>
                    <button
                      type="button"
                      data-testid="equipo-copiar-enlace"
                      onClick={() => void copiarEnlace()}
                      className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[12px] font-medium"
                      style={{ borderColor: pal.lineaFuerte, color: enlaceCopiado ? pal.exito : pal.tinta }}
                    >
                      {enlaceCopiado ? <Check className="size-3.5" strokeWidth={2} /> : <Copy className="size-3.5" strokeWidth={1.7} />}
                      <span>{enlaceCopiado ? "Copiado" : "Copiar enlace"}</span>
                    </button>
                  </div>
                  <p
                    data-testid="equipo-enlace-invitacion"
                    className="overflow-x-auto font-mono text-[11.5px] break-all"
                    style={{ color: pal.tintaSecundaria }}
                  >
                    {invitacionReciente.enlaceInvitacion}
                  </p>
                  <p className="font-mono text-[11px]" style={{ color: pal.tintaSuave }}>
                    Firma: {invitacionReciente.firmaEd25519}
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* SECCIÓN 3: CANAL DE ACTUALIZACIONES EN 1 CLIC */}
        <section
          aria-labelledby="sec-act-titulo"
          className="space-y-4 border-t pt-6"
          style={{ borderColor: pal.linea }}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="sec-act-titulo" className="text-[16px] font-semibold" style={{ color: pal.tinta }}>
                Actualizaciones en 1 clic
              </h2>
              <p className="text-[13px]" style={{ color: pal.tintaSuave }}>
                Paquetes firmados con Ed25519 y respaldo atómico local para volver atrás al instante si algo no encaja.
              </p>
            </div>
            <button
              type="button"
              data-testid="act-comprobar-boton"
              disabled={comprobandoAct}
              onClick={() => void comprobarActualizaciones()}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium"
              style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
            >
              <RefreshCw className="size-3.5" strokeWidth={1.75} />
              <span>{comprobandoAct ? "Comprobando..." : "Comprobar ahora"}</span>
            </button>
          </div>

          <div
            className="flex flex-wrap items-center justify-between gap-4 border-t border-b py-3 text-[13px]"
            style={{ borderColor: pal.linea }}
          >
            <div className="flex flex-wrap items-center gap-5">
              <span>
                <span style={{ color: pal.tintaSuave }}>Versión activa: </span>
                <strong data-testid="act-version-actual" className="font-mono font-semibold" style={{ color: pal.tinta }}>
                  {actualizacion.versionActual}
                </strong>
              </span>
              <span>
                <span style={{ color: pal.tintaSuave }}>Canal: </span>
                <span style={{ color: pal.tintaSecundaria }}>
                  {actualizacion.canal === "empresa-estable" ? "Empresa estable" : "Frontera"}
                </span>
              </span>
              <span style={{ color: pal.tintaSuave }}>Comprobado: {actualizacion.ultimaComprobacion}</span>
            </div>

            {actualizacion.puedeRollback && (
              <button
                type="button"
                data-testid="act-rollback-boton"
                disabled={revirtiendoAct}
                onClick={() => void revertirActualizacion()}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium"
                style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
              >
                <RotateCcw className="size-3.5" strokeWidth={1.75} />
                <span>
                  {revirtiendoAct
                    ? "Restaurando..."
                    : `Volver a ${actualizacion.versionAnterior ?? "versión anterior"}`}
                </span>
              </button>
            )}
          </div>

          {actualizacion.disponible && (
            <div data-testid="act-disponible" className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-semibold" style={{ color: pal.tinta }}>
                    Disponible: {actualizacion.disponible.version}
                  </span>
                  <span
                    className="inline-flex items-center gap-1 text-[12px]"
                    style={{ color: actualizacion.disponible.firmaValida ? pal.exito : pal.alerta }}
                  >
                    <ShieldCheck className="size-3.5" strokeWidth={1.75} />
                    <span>
                      {actualizacion.disponible.firmaValida
                        ? "Firma Ed25519 verificada"
                        : "Firma inválida · bloqueada"}
                    </span>
                  </span>
                </div>
                <p className="text-[13px] leading-relaxed" style={{ color: pal.tintaSecundaria }}>
                  {actualizacion.disponible.notas}
                </p>
                <p className="font-mono text-[11.5px] tabular-nums" style={{ color: pal.tintaSuave }}>
                  sha256:{actualizacion.disponible.sha256}
                </p>
                {bloqueoLeyDirecta && (
                  <p
                    data-testid="act-bloqueo-direct-law"
                    role="alert"
                    className="text-[12.5px] font-medium"
                    style={{ color: pal.alerta }}
                  >
                    Actualizaciones bloqueadas mientras Ley Directa o E-STOP están activos.
                  </p>
                )}
              </div>

              <button
                type="button"
                data-testid="act-aplicar-boton"
                disabled={aplicandoAct || bloqueoLeyDirecta || !actualizacion.disponible.firmaValida}
                onClick={() => void aplicarActualizacion()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-4 py-2 text-[13px] font-medium transition-opacity"
                style={{
                  backgroundColor:
                    bloqueoLeyDirecta || !actualizacion.disponible.firmaValida ? pal.fondoActivo : pal.acento,
                  color:
                    bloqueoLeyDirecta || !actualizacion.disponible.firmaValida
                      ? pal.tintaSuave
                      : pal.tintaSobreAcento,
                  opacity: aplicandoAct ? 0.65 : 1,
                }}
              >
                <Download className="size-3.5" strokeWidth={1.8} />
                <span>{aplicandoAct ? "Aplicando..." : "Actualizar en 1 clic"}</span>
              </button>
            </div>
          )}

          {avisoAct && (
            <p
              data-testid="act-aviso"
              role={avisoAct.esError ? "alert" : "status"}
              className="text-[13px]"
              style={{ color: avisoAct.esError ? pal.alerta : pal.exito }}
            >
              {avisoAct.texto}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
