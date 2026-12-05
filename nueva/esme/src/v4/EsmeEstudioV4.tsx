// Esme v4.3 — Interfaz Maestra Generacional:
// Concurrencia multi-hilo + Dock vivo, Inspector Visual CSP-safe en Artefactos, Consejo ×2/×3,
// Mapa de Ramas, Cápsula de Voz real, Memoria Portable y Modos de Espacio (Enfoque | Estudio | Consejo | Mapa).
import "@fontsource-variable/bricolage-grotesque";
import "../estilos.css";
import "./tokens-v4.css";
import { Columns2, Compass, GitBranch, Maximize2, PanelLeftOpen, Search, ShieldCheck, Sparkles } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import type { ClienteV4, ResumenEjecucionPersistenteV4, TemaV4 } from "./cliente-v4";
import { BarraLateralV4 } from "./componentes/BarraLateralV4";
import { CompositorV4 } from "./componentes/CompositorV4";
import { CredencialEsmeIdV4 } from "./componentes/CredencialEsmeIdV4";
import { DockActividadV4 } from "./componentes/DockActividadV4";
import { HiloMensajesV4 } from "./componentes/HiloMensajesV4";
import { LienzoEspacialRoamV4 } from "./componentes/LienzoEspacialRoamV4";
import { MapaRamasV4 } from "./componentes/MapaRamasV4";
import { ModalAjustesV4 } from "./componentes/ModalAjustesV4";
import { PaletaV4 } from "./componentes/PaletaV4";
import { PanelArtefactoV4 } from "./componentes/PanelArtefactoV4";
import { PortadaVivaV4 } from "./componentes/PortadaVivaV4";
import { VistaArtefactosV4 } from "./componentes/VistaArtefactosV4";
import { VistaProyectosV4 } from "./componentes/VistaProyectosV4";
import { useMotorEstudioV4, type ModoEspacioV4 } from "./useMotorEstudioV4";

export interface PropsEsmeEstudioV4 {
  readonly cliente?: ClienteV4;
  readonly temaInicial?: TemaV4;
}

const MODOS_ESPACIO: readonly {
  readonly id: ModoEspacioV4;
  readonly etiqueta: string;
  readonly icono: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "enfoque", etiqueta: "Enfoque", icono: Maximize2 },
  { id: "estudio", etiqueta: "Estudio", icono: Sparkles },
  { id: "consejo", etiqueta: "Consejo", icono: Columns2 },
  { id: "mapa", etiqueta: "Mapa", icono: GitBranch },
  { id: "roam", etiqueta: "Roam", icono: Compass },
];

export function EsmeEstudioV4({ cliente: clienteProp, temaInicial }: PropsEsmeEstudioV4 = {}): React.JSX.Element {
  const m = useMotorEstudioV4(clienteProp, temaInicial);
  const [esmeIdAbierto, setEsmeIdAbierto] = useState(false);
  const [ejecucionesAzark, setEjecucionesAzark] = useState<readonly ResumenEjecucionPersistenteV4[]>([]);
  const enPortada = m.vista === "chats" && m.modoEspacio !== "mapa" && m.modoEspacio !== "roam" && m.mensajes.length === 0 && !m.comparacion;
  const totalMemoriasActivas = m.memorias.filter((x) => x.activa).length;
  const totalRamas = m.hilos.filter((h) => Boolean(h.padreHiloId)).length;

  useEffect(() => {
    let vivo = true;
    const cargar = async () => {
      if (!m.cliente.listarEjecuciones) return;
      const r = await m.cliente.listarEjecuciones();
      if (vivo && r.ok) setEjecucionesAzark(r.ejecuciones);
    };
    void cargar();
    return () => { vivo = false; };
  }, [m.cliente, m.hilos.length]);

  const abrirProveedores = () => {
    m.setTabAjustes("proveedores");
    m.setAjustesAbiertos(true);
  };
  const abrirMemoria = () => {
    m.setTabAjustes("memoria");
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
    artefactoAbiertoTitulo: m.panelArtefacto ? `${m.panelArtefacto.titulo} v${m.panelArtefacto.versionActiva}` : null,
    adjuntos: m.adjuntos,
    onAdjuntosChange: m.setAdjuntos,
    onSeleccionarModelo: m.seleccionarModelo,
    onToggleComparar: () => m.setCompararActivo((v) => !v),
    onSeleccionarModeloComparar: m.setModeloCompararId,
    onToggleWeb: () => m.setWebActiva((v) => !v),
    onEnviar: m.enviarMensaje,
    onDetener: () => m.detener(),
    onPurificarVoz: (c: string) => m.cliente.purificarVoz(c),
    onAbrirProveedores: abrirProveedores,
    textareaRef: m.textareaRef,
  };

  const selectorModos = (
    <div
      data-testid="v4-modo-espacio"
      className="v4-hairline inline-flex items-center gap-0.5 rounded-xl border p-0.5"
      style={{ backgroundColor: "var(--v4-surface)" }}
    >
      {MODOS_ESPACIO.map((modo) => {
        const Icono = modo.icono;
        const activo = m.modoEspacio === modo.id;
        return (
          <button
            key={modo.id}
            type="button"
            data-testid={`v4-modo-${modo.id}`}
            aria-pressed={activo}
            onClick={() => m.setModoEspacio(modo.id)}
            className="v4-btn inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium"
            style={{
              backgroundColor: activo ? "var(--v4-accent-soft)" : "transparent",
              color: activo ? "var(--v4-accent-text)" : "var(--v4-text-3)",
            }}
          >
            <Icono className="size-3" />
            <span className="hidden md:inline">{modo.etiqueta}</span>
          </button>
        );
      })}
    </div>
  );

  const streamsEnSegundoPlano = m.streamsActivos.filter(
    (s) => !s.hiloId || s.hiloId !== m.hiloActivoId || m.vista !== "chats" || m.modoEspacio === "mapa",
  );

  const columnaPrincipal = (
    <div className="flex h-full min-w-0 flex-1 flex-col">
      {m.vista === "chats" && (
        <header className="v4-hairline flex h-11 shrink-0 items-center justify-between gap-3 border-b px-4">
          <div className="flex min-w-0 items-center gap-2">
            {!m.barraAbierta && (
              <button
                type="button"
                data-testid="v4-mostrar-barra"
                aria-label="Mostrar barra lateral"
                onClick={() => {
                  m.setBarraAbierta(true);
                  if (m.modoEspacio === "enfoque") m.setModoEspacio("estudio");
                }}
                className="v4-btn inline-flex size-7 items-center justify-center rounded-lg"
                style={{ color: "var(--v4-text-2)" }}
              >
                <PanelLeftOpen className="size-4" />
              </button>
            )}
            {!enPortada && (
              <span className="truncate text-[13.5px] font-medium">
                {m.modoEspacio === "mapa"
                  ? "Mapa de ramas"
                  : m.modoEspacio === "roam"
                    ? "Esme Roam · Navegador espacial"
                    : m.hiloActual?.titulo ?? (m.comparacion ? "Consejo en vivo" : "Nuevo chat")}
              </span>
            )}
            {m.ramasHilo.length > 1 && m.modoEspacio !== "mapa" && (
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

          <div className="flex shrink-0 items-center gap-2">
            {selectorModos}

            {m.mensajes.length > 0 && m.modoEspacio !== "mapa" && (
              <div
                data-testid="v4-horizonte-contexto"
                aria-label={`Uso estimado de contexto: ${m.porcentajeContexto}%`}
                title={`Ventana de contexto estimada: ${m.porcentajeContexto}%`}
                className="hidden items-center gap-1.5 lg:inline-flex"
              >
                <div className="h-[3px] w-10 overflow-hidden rounded-full" style={{ backgroundColor: "var(--v4-surface-2)" }}>
                  <div
                    className="h-full rounded-full transition-[width] duration-300"
                    style={{
                      width: `${Math.max(m.porcentajeContexto, 4)}%`,
                      backgroundColor: m.porcentajeContexto >= 75 ? "var(--v4-warn)" : "var(--v4-accent)",
                    }}
                  />
                </div>
                <span className="v4-mono text-[10.5px]" style={{ color: "var(--v4-text-3)" }}>
                  {m.porcentajeContexto}%
                </span>
              </div>
            )}

            <button
              type="button"
              data-testid="v4-header-esme-id"
              aria-label="Abrir Esme Sovereign ID"
              onClick={() => setEsmeIdAbierto(true)}
              className="v4-btn v4-hairline inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px]"
              style={{ color: "var(--v4-accent-text)" }}
            >
              <ShieldCheck className="size-3" />
              <span className="hidden xl:inline">ID</span>
            </button>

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
      ) : m.modoEspacio === "roam" ? (
        <LienzoEspacialRoamV4
          cliente={m.cliente}
          artefactos={m.artefactos}
          onEnviarAConsejo={m.enviarPromptAlConsejo}
          onAbrirArtefacto={m.abrirArtefactoEnPanel}
        />
      ) : m.modoEspacio === "mapa" ? (
        <div className="v4-scroll flex-1 overflow-y-auto">
          <MapaRamasV4
            hilos={m.hilos}
            hiloActivoId={m.hiloActivoId}
            onSeleccionarHilo={(id) => void m.seleccionarHilo(id)}
            onBifurcarHilo={(id) => void m.bifurcarHiloDesdeMapa(id)}
            onCerrar={() => m.setModoEspacio("estudio")}
          />
        </div>
      ) : enPortada ? (
        <PortadaVivaV4
          compositorProps={compositorProps}
          totalConectados={m.estado.totalConectados}
          totalMemoriasActivas={totalMemoriasActivas}
          proyectoActivo={m.proyectoActivo}
          hilosRecientes={m.hilos}
          compararActivo={m.compararActivo}
          webActiva={m.webActiva}
          onQuitarProyecto={() => m.setProyectoActivoId(null)}
          onAbrirProveedores={abrirProveedores}
          onAbrirMemoria={abrirMemoria}
          onToggleComparar={() => m.setCompararActivo((v) => !v)}
          onToggleWeb={() => m.setWebActiva((v) => !v)}
          onIniciarArtefacto={() => {
            m.setBorrador("Construye un artefacto interactivo de ");
            m.textareaRef.current?.focus();
          }}
          onSeleccionarHilo={(id) => void m.seleccionarHilo(id)}
          onEnfocarCompositor={() => m.textareaRef.current?.focus()}
        />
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
              onCompararMensaje={m.compararMensajeConOtroModelo}
              onGuardarMemoria={m.guardarMemoria}
              onAbrirMemoria={abrirMemoria}
              onAbrirProveedores={abrirProveedores}
              onElegirComparacion={(lado) => {
                if (!m.comparacion) return;
                const col = m.comparacion.columnas.find((c) => c.lado === lado);
                if (!col) return;
                m.setModeloId(col.modeloId);
                m.setCompararActivo(false);
                m.setMensajes((prev) => [
                  ...prev,
                  { id: `u-${Date.now()}`, rol: "usuario", contenido: m.comparacion!.prompt },
                  { id: `a-${Date.now() + 1}`, rol: "asistente", contenido: col.contenido, pensamiento: col.pensamiento || undefined, modeloId: col.modeloId, uso: col.uso },
                ]);
                m.setComparacion(null);
              }}
              onAgregarTercerModelo={() => void m.agregarTercerModeloConsejo()}
              onSintetizarComparacion={m.sintetizarComparacion}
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
        hilosEnCursoIds={m.hilosEnCursoIds}
        busqueda={m.busquedaHilos}
        totalConectados={m.estado.totalConectados}
        conectadoServidor={Boolean(m.estado.conectadoServidor)}
        conteos={{ proyectos: m.proyectos.length, artefactos: m.artefactos.length }}
        onColapsar={() => m.setBarraAbierta(false)}
        onCambiarVista={(v) => {
          m.setVista(v);
          if (v !== "chats" && m.modoEspacio === "mapa") m.setModoEspacio("estudio");
        }}
        onNuevoChat={m.nuevoChat}
        onSeleccionarHilo={(id) => void m.seleccionarHilo(id)}
        onEliminarHilo={async (id) => {
          await m.cliente.eliminarHilo(id);
          m.setHilos((prev) => prev.filter((h) => h.id !== id));
          if (m.hiloActivoId === id) m.nuevoChat();
        }}
        onBusquedaChange={m.setBusquedaHilos}
        onAbrirAjustes={abrirProveedores}
        onAbrirEsmeId={() => setEsmeIdAbierto(true)}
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
                artefactosAbiertos={m.artefactosAbiertos}
                tema={m.tema}
                generando={m.generando}
                onSeleccionarPestana={m.seleccionarPestanaArtefacto}
                onCerrarPestana={m.cerrarPestanaArtefacto}
                onCambiarVersion={m.cambiarVersionArtefacto}
                onGuardarNuevaVersion={m.guardarNuevaVersionArtefacto}
                onIterar={(art) => {
                  m.setBorrador(`Refina el artefacto «${art.titulo}» (v${art.versionActiva}): `);
                  m.textareaRef.current?.focus();
                }}
                onAplicarEdicionDirecta={m.aplicarEdicionDirectaArtefacto}
                onCerrar={m.cerrarPanelArtefactos}
              />
            </Panel>
          </Group>
        ) : (
          columnaPrincipal
        )}
      </main>

      <DockActividadV4
        streams={streamsEnSegundoPlano}
        ejecucionesServidor={ejecucionesAzark}
        hiloActivoId={m.hiloActivoId}
        onAbrirHilo={m.abrirStreamDesdeDock}
        onDetener={m.detener}
        onSteerServidor={async (id, instruccion) => {
          const r = await m.cliente.inyectarSteer?.(id, instruccion);
          if (r?.ok && r.ejecucion) {
            setEjecucionesAzark((prev) => prev.map((e) => (e.id === id ? r.ejecucion! : e)));
            return true;
          }
          return false;
        }}
        onDetenerServidor={async (id) => {
          const r = await m.cliente.detenerEjecucion?.(id);
          if (r?.ok && r.ejecucion) setEjecucionesAzark((prev) => prev.map((e) => (e.id === id ? r.ejecucion! : e)));
        }}
      />

      {esmeIdAbierto && (
        <CredencialEsmeIdV4
          estado={m.estado}
          memorias={m.memorias}
          totalRamas={totalRamas}
          onCerrar={() => setEsmeIdAbierto(false)}
        />
      )}

      <ModalAjustesV4
        abierto={m.ajustesAbiertos}
        pestanaInicial={m.tabAjustes}
        cliente={m.cliente}
        proveedores={m.estado.proveedores}
        memorias={m.memorias}
        gasto={m.estado.gasto}
        tema={m.tema}
        onCambiarTema={m.setTema}
        onGuardarMemoria={m.guardarMemoria}
        onToggleMemoria={m.toggleMemoria}
        onEliminarMemoria={m.eliminarMemoria}
        onRefrescarEstado={m.refrescarTodo}
        onCerrar={() => m.setAjustesAbiertos(false)}
      />

      <PaletaV4
        abierta={m.paletaAbierta}
        onCerrar={() => m.setPaletaAbierta(false)}
        hilos={m.hilos}
        proyectos={m.proyectos}
        artefactos={m.artefactos}
        totalMemorias={totalMemoriasActivas}
        onNuevoChat={m.nuevoChat}
        onToggleComparar={() => m.setCompararActivo((v) => !v)}
        onCambiarTema={m.setTema}
        onSeleccionarHilo={(id) => void m.seleccionarHilo(id)}
        onIrAProyectos={() => m.setVista("proyectos")}
        onAbrirArtefacto={m.abrirArtefactoEnPanel}
        onAbrirAjustes={abrirProveedores}
        onAbrirMemoria={abrirMemoria}
      />
    </div>
  );
}

export default EsmeEstudioV4;
