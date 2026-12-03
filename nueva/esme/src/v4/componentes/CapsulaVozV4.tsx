// Esme v4.3 — Cápsula de Voz Conversacional Real:
// Web Speech API (SpeechRecognition) + barras de nivel de audio (0 CSS infinite) +
// diff visual en vivo de autocorrección Rust #14 + conciencia del artefacto abierto.
import { AlertTriangle, Layers, Mic, MicOff, Sparkles, X } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import type { ResultadoPurificarVozV3 } from "../../v3/cliente/tipos-experiencia-r35";
import { detenerTtsBargeIn, FRASE_DEMO_VOZ_AUTOCORRECCION, purificarIntencionVozLocal } from "../../v3/motor-voz-vivo";

export interface PropsCapsulaVozV4 {
  readonly artefactoAbiertoTitulo?: string | null;
  readonly onPurificarVoz: (crudo: string) => Promise<ResultadoPurificarVozV3>;
  readonly onTextoLimpio: (texto: string) => void;
  readonly onCerrar: () => void;
}

interface ReconocimientoSpeechMin {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { readonly results: ArrayLike<{ readonly 0?: { readonly transcript?: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const BARRAS_BASE = [22, 38, 56, 30, 74, 48, 86, 62, 78, 44, 66, 34, 52, 26];

export function CapsulaVozV4({
  artefactoAbiertoTitulo,
  onPurificarVoz,
  onTextoLimpio,
  onCerrar,
}: PropsCapsulaVozV4): React.JSX.Element {
  const [vozCruda, setVozCruda] = useState("");
  const [vozRes, setVozRes] = useState<ResultadoPurificarVozV3 | null>(null);
  const [escuchando, setEscuchando] = useState(false);
  const [avisoMic, setAvisoMic] = useState<string | null>(null);
  const [barras, setBarras] = useState<readonly number[]>(BARRAS_BASE);

  const recRef = useRef<ReconocimientoSpeechMin | null>(null);
  const streamAudioRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const liberarAudio = () => {
    if (rafRef.current !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    try { recRef.current?.stop(); } catch { /* ignorar */ }
    recRef.current = null;
    if (streamAudioRef.current) {
      for (const tr of streamAudioRef.current.getTracks()) tr.stop();
      streamAudioRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setEscuchando(false);
    setBarras(BARRAS_BASE);
  };

  useEffect(() => () => liberarAudio(), []);

  const ejecutarPurificacion = async (crudo: string) => {
    setVozCruda(crudo);
    const rapido = purificarIntencionVozLocal(crudo, "auto");
    setVozRes(rapido);
    if (!crudo.trim()) return;
    const res = await onPurificarVoz(crudo);
    setVozRes(res);
    if (res.ok && res.textoLimpio) onTextoLimpio(res.textoLimpio);
  };

  const toggleMicrofonoReal = async () => {
    setAvisoMic(null);
    if (escuchando) {
      liberarAudio();
      if (vozCruda.trim()) void ejecutarPurificacion(vozCruda);
      return;
    }
    detenerTtsBargeIn();
    const w = window as unknown as {
      SpeechRecognition?: new () => ReconocimientoSpeechMin;
      webkitSpeechRecognition?: new () => ReconocimientoSpeechMin;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      setAvisoMic("Tu navegador no expone dictado nativo; escribe abajo o prueba la autocorrección.");
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = "es-ES";
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (ev) => {
        let acumulado = "";
        for (let i = 0; i < ev.results.length; i += 1) {
          acumulado += `${ev.results[i]?.[0]?.transcript ?? ""} `;
        }
        const limpio = acumulado.trim();
        setVozCruda(limpio);
        if (limpio) setVozRes(purificarIntencionVozLocal(limpio, "auto"));
      };
      rec.onerror = () => {
        setAvisoMic("No se pudo acceder al micrófono.");
        liberarAudio();
      };
      rec.onend = () => {
        setEscuchando(false);
      };
      recRef.current = rec;
      rec.start();
      setEscuchando(true);

      if (navigator.mediaDevices?.getUserMedia && typeof AudioContext !== "undefined") {
        const media = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null);
        if (media) {
          streamAudioRef.current = media;
          const ctx = new AudioContext();
          audioCtxRef.current = ctx;
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          ctx.createMediaStreamSource(media).connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            analyser.getByteFrequencyData(data);
            setBarras(BARRAS_BASE.map((_, idx) => Math.max(18, Math.min(96, Math.round(((data[idx] ?? 40) / 255) * 100)))));
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        }
      }
    } catch {
      setAvisoMic("Micrófono no disponible en este entorno.");
      liberarAudio();
    }
  };

  return (
    <div
      data-testid="v4-capsula-voz"
      className="v4-hairline space-y-2.5 border-b px-4 py-3 text-[12px]"
      style={{ backgroundColor: "var(--v4-surface-2)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold" style={{ color: "var(--v4-text)" }}>
            Voz natural
          </span>
          {/* Visualizador de 14 barras sin animaciones CSS infinitas */}
          <div className="flex h-4 items-end gap-[2px]" aria-hidden="true">
            {barras.map((altura, idx) => (
              <span
                key={idx}
                className="w-[2.5px] rounded-full transition-[height] duration-150"
                style={{
                  height: `${Math.round((escuchando || vozRes ? altura : 28) * 0.16)}px`,
                  backgroundColor: escuchando ? "var(--v4-accent)" : vozRes ? "var(--v4-accent-text)" : "var(--v4-text-3)",
                  opacity: escuchando || vozRes ? 0.9 : 0.45,
                }}
              />
            ))}
          </div>
          {artefactoAbiertoTitulo && (
            <span
              data-testid="v4-voz-contexto-artefacto"
              className="v4-hairline inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px]"
              style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text-2)" }}
            >
              <Layers className="size-3" style={{ color: "var(--v4-accent)" }} />
              <span className="max-w-[160px] truncate">{artefactoAbiertoTitulo}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="v4-voz-escuchar"
            onClick={() => void toggleMicrofonoReal()}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
            style={{
              backgroundColor: escuchando ? "var(--v4-danger)" : "var(--v4-accent)",
              color: escuchando ? "#ffffff" : "var(--v4-on-accent)",
            }}
          >
            {escuchando ? <MicOff className="size-3" /> : <Mic className="size-3" />}
            <span>{escuchando ? "Detener" : "Hablar"}</span>
          </button>
          <button
            type="button"
            data-testid="v4-voz-simular"
            onClick={() => {
              detenerTtsBargeIn();
              void ejecutarPurificacion(FRASE_DEMO_VOZ_AUTOCORRECCION);
            }}
            className="v4-btn v4-hairline-strong inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px]"
            style={{ color: "var(--v4-text-2)" }}
          >
            <Sparkles className="size-3" style={{ color: "var(--v4-accent)" }} />
            <span>Probar autocorrección</span>
          </button>
          <button
            type="button"
            aria-label="Cerrar voz"
            onClick={() => {
              liberarAudio();
              onCerrar();
            }}
            className="v4-btn rounded-md p-1"
            style={{ color: "var(--v4-text-3)" }}
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <input
          type="text"
          data-testid="v4-voz-input"
          aria-label="Dictado en bruto"
          value={vozCruda}
          onChange={(e) => {
            setVozCruda(e.target.value);
            setVozRes(e.target.value.trim() ? purificarIntencionVozLocal(e.target.value, "auto") : null);
          }}
          placeholder="Habla libremente o escribe con autocorrecciones («no, mejor en USD…»)…"
          className="v4-hairline flex-1 rounded-lg border px-2.5 py-1.5 text-[12px] outline-none"
          style={{ backgroundColor: "var(--v4-surface)", color: "var(--v4-text)" }}
        />
        <button
          type="button"
          data-testid="v4-voz-purificar"
          disabled={!vozCruda.trim()}
          onClick={() => void ejecutarPurificacion(vozCruda)}
          className="v4-btn v4-hairline-strong rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium disabled:opacity-40"
          style={{ color: "var(--v4-accent-text)" }}
        >
          Purificar
        </button>
      </div>

      {/* Diff visual en vivo de autocorrección */}
      {vozRes?.ok && vozRes.textoLimpio && (
        <div
          data-testid="v4-voz-diff"
          className="v4-hairline space-y-1 rounded-xl border px-3 py-2 text-[11.5px]"
          style={{ backgroundColor: "var(--v4-surface)" }}
        >
          {vozRes.segmentosDescartados && vozRes.segmentosDescartados.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5" style={{ color: "var(--v4-text-3)" }}>
              <span>Descartado:</span>
              {vozRes.segmentosDescartados.map((seg, i) => (
                <span key={i} className="line-through opacity-75">
                  {seg}
                </span>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium" style={{ color: "var(--v4-text)" }}>
              Intención limpia: <span style={{ color: "var(--v4-accent-text)" }}>{vozRes.textoLimpio}</span>
            </span>
            {(vozRes.muletillasEliminadas > 0 || vozRes.autocorreccionesAplicadas > 0) && (
              <span className="v4-mono text-[10.5px]" style={{ color: "var(--v4-text-3)" }}>
                {vozRes.muletillasEliminadas} muletillas · {vozRes.autocorreccionesAplicadas} correcciones
              </span>
            )}
          </div>
        </div>
      )}

      {avisoMic && (
        <p className="text-[11.5px]" style={{ color: "var(--v4-text-3)" }}>
          {avisoMic}
        </p>
      )}

      {vozRes?.ok && vozRes.requiereConfirmacionHumana && (
        <div className="flex items-center gap-1.5 text-[11.5px]" style={{ color: "var(--v4-danger)" }}>
          <AlertTriangle className="size-3.5 shrink-0" />
          <span>Acción irreversible detectada ({vozRes.motivoSeguridad}): confirma antes de enviar.</span>
        </div>
      )}
    </div>
  );
}

export default CapsulaVozV4;
