// Esme v4 — Interfaz Maestra desde Cero (Grok × Claude × Linear + Identidad Óptica Esme).
// Arquitectura limpia independiente; streaming SSE real sobre /api/v4/chat/stream.
import "@fontsource-variable/newsreader";
import "../estilos.css";
import "./tokens-v4.css";
import { FolderKanban, GitBranch, PanelLeftOpen, Search, X } from "lucide-react";
import type React from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import type { ClienteV4, TemaV4 } from "./cliente-v4";
import { BarraLateralV4 } from "./componentes/BarraLateralV4";
import { CompositorV4 } from "./componentes/CompositorV4";
import { HiloMensajesV4 } from "./componentes/HiloMensajesV4";
import { ModalAjustesV4 } from "./componentes/ModalAjustesV4";
import { PaletaV4 } from "./componentes/PaletaV4";
import { PanelArtefactoV4 } from "./componentes/PanelArtefactoV4";
import { VistaArtefactosV4 } from "./componentes/VistaArtefactosV4";
import { VistaProyectosV4 } from "./componentes/VistaProyectosV4";
import { useMotorEstudioV4 } from "./useMotorEstudioV4";

export interface PropsEsmeEstudioV4 {
  readonly cliente?: ClienteV4;
  readonly temaInicial?: TemaV4;
}

export function EsmeEstudioV4({ cliente: clienteProp, temaInicial }: PropsEsmeEstudioV4 = {}): React.JSX.Element {
  const m = useMotorEstudioV4(clienteProp, temaInicial);
  const enPortada = m.vista === "chats" && m.mensajes.length === 0 && !m.comparacion;
  const abrirProveedores = () => {
    m.setTabAjustes("proveedores");
    m.setAjustesAbiertos(true);
  };

  const compositorProps = {
    valor: m.borrador,
    onChange: m.setBorrador,
    modelos: m.estado.modelos,
    modeloId: m.modeloId,
    esfuerzoId: m.esfuerzoId,
    compararActivo: m.compararActivo,
    modeloCompararId: m.modeloCompararId,
    webActiva: m.webActiva,
    generando: m.generando,
    adjuntos: m.adjuntos,
    onAdjuntosChange: m.setAdjuntos,
    onSeleccionarModelo: m.seleccionarModelo,
    onToggleComparar: () => m.setCompararActivo((v) => !v),
    onSeleccionarModeloComparar: m.setModeloCompararId,
    onToggleWeb: () => m.setWebActiva((v) => !v),
    onEnviar: m.enviarMensaje,
    onDetener: m.detener,
    onPurificarVoz: (c: string) => m.cliente.purificarVoz(c),
    onAbrirProveedores: abrirProveedores,
    textareaRef: m.textareaRef,
  };

  const columnaPrincipal = (
    <div className="flex h-full min-w-0 flex-1 flex-col">
      {(!m.barraAbierta || !enPortada) && m.vista === "chats" && (
        <header className="v4-hairline relative flex h-11 shrink-0 items-center justify-between gap-3 border-b px-4">
          <div className="flex min-w-0 items-center gap-2">
            {!m.barraAbierta && (
              <button
                type="button"
                data-testid="v4-mostrar-barra"
                aria-label="Mostrar barra lateral"
                onClick={() => m.setBarraAbierta(true)}
                className="v4-btn inline-flex size-7 items-center justify-center rounded-lg"
                style={{ color: "var(--v4-text-2)" }}
              >
                <PanelLeftOpen className="size-4" />
              </button>
            )}
            <span className="truncate text-[13.5px] font-medium">
              {m.hiloActual?.titulo ?? (m.comparacion ? "Comparación en vivo" : "Nuevo chat")}
            </span>
            {m.ramasHilo.length > 1 && (
              <div
                data-testid="v4-selector-ramas"
                className="inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11.5px]"
                style={{ backgroundColor: "var(--v4-surface-2)" }}
              >
                <GitBranch className="size-3" style={{ color: "var(--v4-accent)" }} />
                {m.ramasHilo.map((r, i) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => void m.seleccionarHilo(r.id)}
                    className="rounded px-1.5 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: r.id === m.hiloActivoId ? "var(--v4-accent-soft)" : "transparent",
                      color: r.id === m.hiloActivoId ? "var(--v4-accent-text)" : "var(--v4-text-3)",
                    }}
                  >
                    {i === 0 ? "Principal" : `Rama ${i}`}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            data-testid="v4-abrir-paleta-btn"
            onClick={() => m.setPaletaAbierta(true)}
            className="v4-btn v4-hairline inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px]"
            style={{ color: "var(--v4-text-3)" }}
          >
            <Search className="size-3" />
            <span className="v4-mono">⌘K</span>
          </button>
          <div
            data-testid="v4-horizonte-contexto"
            aria-label={`Uso estimado de contexto: ${m.porcentajeContexto}%`}
            className="pointer-events-none absolute right-0 bottom-0 left-0 h-[2px]"
          >
            <div
              className="h-full transition-[width] duration-300"
              style={{
                width: `${Math.max(m.porcentajeContexto, m.mensajes.length > 0 ? 4 : 0)}%`,
                backgroundColor: m.porcentajeContexto >= 75 ? "var(--v4-warn)" : "var(--v4-accent)",
              }}
            />
          </div>
        </header>
      )}

      {m.vista === "proyectos" ? (
        <div className="v4-scroll flex-1 overflow-y-auto">
          <VistaProyectosV4
            proyectos={m.proyectos}
            proyectoActivoId={m.proyectoActivoId}
            onCrearProyecto={async (req) => {
              m.invalidarRefresco();
              const r = await m.cliente.crearProyecto(req);
              if (r.ok && r.proyecto) m.setProyectos((prev) => [r.proyecto!, ...prev.filter((p) => p.id !== r.proyecto!.id)]);
              return r;
            }}
            onEliminarProyecto={async (id) => {
              m.invalidarRefresco();
              await m.cliente.eliminarProyecto(id);
              m.setProyectos((prev) => prev.filter((p) => p.id !== id));
              if (m.proyectoActivoId === id) m.setProyectoActivoId(null);
            }}
            onUsarProyectoEnChat={(p) => {
              m.setProyectoActivoId(p.id);
              m.nuevoChat();
            }}
          />
        </div>
      ) : m.vista === "artefactos" ? (
        <div className="v4-scroll flex-1 overflow-y-auto">
          <VistaArtefactosV4 artefactos={m.artefactos} onAbrirArtefacto={m.abrirArtefactoEnPanel} />
        </div>
      ) : enPortada ? (
        <div className="flex flex-1 flex-col items-center justify-center px-5 pb-12">
          <div className="w-full max-w-[720px] space-y-6 text-center">
            {m.proyectoActivo && (
              <div
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px]"
                style={{ borderColor: "var(--v4-border-strong)", color: "var(--v4-text-2)" }}
              >
                <FolderKanban className="size-3.5" style={{ color: "var(--v4-accent)" }} />
                <span>{m.proyectoActivo.nombre}</span>
                <button type="button" aria-label="Quitar proyecto" onClick={() => m.setProyectoActivoId(null)}>
                  <X className="size-3" />
                </button>
              </div>
            )}
            <h1 data-testid="v4-portada-titulo" className="v4-serif text-[36px] font-normal tracking-[-0.025em] sm:text-[42px]">
              ¿En qué trabajamos hoy?
            </h1>
            <CompositorV4 {...compositorProps} abrirMenuHaciaAbajo={true} />
          </div>
        </div>
      ) : (
        <>
          <div className="v4-scroll flex-1 overflow-y-auto">
            <HiloMensajesV4
              mensajes={m.mensajes}
              tema={m.tema}
              generando={m.generando}
              comparacion={m.comparacion}
              onAbrirArtefacto={m.abrirArtefactoEnPanel}
              onAbrirCodigoComoArtefacto={m.abrirCodigoComoArtefacto}
              onRegenerar={(msgId) => {
                const idx = m.mensajes.findIndex((x) => x.id === msgId);
                const prevUser = idx > 0 ? m.mensajes[idx - 1] : null;
                if (prevUser?.rol === "usuario") void m.ejecutarStreamUnico(prevUser.contenido);
              }}
              onRamificar={async (msgId) => {
                if (m.hiloActivoId) {
                  const res = await m.cliente.ramificarHilo(m.hiloActivoId, msgId);
                  if (res.ok && res.hilo) {
                    m.setHiloActivoId(res.hilo.id);
                    if (res.mensajes) m.setMensajes(res.mensajes);
                    void m.refrescarTodo();
                    return;
                  }
                }
                const idx = m.mensajes.findIndex((x) => x.id === msgId);
                if (idx >= 0) m.setMensajes(m.mensajes.slice(0, idx + 1));
              }}
              onAbrirProveedores={abrirProveedores}
              onElegirComparacion={(lado) => {
                if (!m.comparacion) return;
                const col = m.comparacion[lado];
                m.setModeloId(col.modeloId);
                m.setCompararActivo(false);
                m.setMensajes((prev) => [
                  ...prev,
                  { id: `u-${Date.now()}`, rol: "usuario", contenido: m.comparacion!.prompt },
                  { id: `a-${Date.now() + 1}`, rol: "asistente", contenido: col.contenido, pensamiento: col.pensamiento || undefined, modeloId: col.modeloId, uso: col.uso },
                ]);
                m.setComparacion(null);
              }}
            />
          </div>
          <div className="shrink-0 px-4 pt-2 pb-4">
            <CompositorV4 {...compositorProps} />
          </div>
        </>
      )}
    </div>
  );

  return (
    <div data-testid="esme-v4-raiz" data-tema-v4={m.tema} className="esme-v4-raiz flex h-screen w-screen overflow-hidden">
      <BarraLateralV4
        abierta={m.barraAbierta}
        vista={m.vista}
        hilos={m.hilos}
        hiloActivoId={m.hiloActivoId}
        busqueda={m.busquedaHilos}
        totalConectados={m.estado.totalConectados}
        conectadoServidor={Boolean(m.estado.conectadoServidor)}
        conteos={{ proyectos: m.proyectos.length, artefactos: m.artefactos.length }}
        onColapsar={() => m.setBarraAbierta(false)}
        onCambiarVista={m.setVista}
        onNuevoChat={m.nuevoChat}
        onSeleccionarHilo={(id) => void m.seleccionarHilo(id)}
        onEliminarHilo={async (id) => {
          await m.cliente.eliminarHilo(id);
          m.setHilos((prev) => prev.filter((h) => h.id !== id));
          if (m.hiloActivoId === id) m.nuevoChat();
        }}
        onBusquedaChange={m.setBusquedaHilos}
        onAbrirAjustes={abrirProveedores}
      />

      <main className="flex min-w-0 flex-1 overflow-hidden">
        {m.panelArtefacto ? (
          <Group orientation="horizontal" id="esme-v4-split" className="flex h-full w-full">
            <Panel id="v4-col-chat" defaultSize="55%" minSize="35%">
              {columnaPrincipal}
            </Panel>
            <Separator className="w-[3px] shrink-0 cursor-col-resize" style={{ backgroundColor: "var(--v4-border)" }} />
            <Panel id="v4-col-art" defaultSize="45%" minSize="28%">
              <PanelArtefactoV4
                artefacto={m.panelArtefacto}
                tema={m.tema}
                onCambiarVersion={(v) => m.setPanelArtefacto((p) => (p ? { ...p, versionActiva: v } : null))}
                onGuardarNuevaVersion={m.guardarNuevaVersionArtefacto}
                onIterar={(art) => {
                  m.setBorrador(`Refina el artefacto «${art.titulo}» (v${art.versionActiva}): `);
                  m.textareaRef.current?.focus();
                }}
                onCerrar={() => m.setPanelArtefacto(null)}
              />
            </Panel>
          </Group>
        ) : (
          columnaPrincipal
        )}
      </main>

      <ModalAjustesV4
        abierto={m.ajustesAbiertos}
        pestanaInicial={m.tabAjustes}
        cliente={m.cliente}
        proveedores={m.estado.proveedores}
        gasto={m.estado.gasto}
        tema={m.tema}
        onCambiarTema={m.setTema}
        onRefrescarEstado={m.refrescarTodo}
        onCerrar={() => m.setAjustesAbiertos(false)}
      />

      <PaletaV4
        abierta={m.paletaAbierta}
        onCerrar={() => m.setPaletaAbierta(false)}
        hilos={m.hilos}
        proyectos={m.proyectos}
        artefactos={m.artefactos}
        onNuevoChat={m.nuevoChat}
        onToggleComparar={() => m.setCompararActivo((v) => !v)}
        onCambiarTema={m.setTema}
        onSeleccionarHilo={(id) => void m.seleccionarHilo(id)}
        onIrAProyectos={() => m.setVista("proyectos")}
        onAbrirArtefacto={m.abrirArtefactoEnPanel}
        onAbrirAjustes={abrirProveedores}
      />
    </div>
  );
}

export default EsmeEstudioV4;
