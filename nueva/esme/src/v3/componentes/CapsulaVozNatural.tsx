// Ronda 35 (v3.35.0) — Cápsula de Voz Natural Inteligente:
// WebAudio AnalyserNode RMS + VAD con Barge-In, SpeechRecognition + purificación real de muletillas y
// autocorrecciones, botón 1-clic "Simular dictado con autocorrección" y confirmación en acciones irreversibles.
import { AlertTriangle, CheckCircle2, Mic, MicOff, Send, Sparkles, VolumeX, X } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { sonarDetent, sonarSelloVerificado } from "../acustica-tactil";
import type { ClienteVivoV3, ResultadoPurificarVozV3 } from "../cliente-vivo";
import {
  detenerTtsBargeIn,
  FRASE_DEMO_VOZ_AUTOCORRECCION,
  purificarIntencionVozLocal,
  soportaReconocimientoVoz,
} from "../motor-voz-vivo";
import type { PaletaMundoEstudio } from "../paleta-estudio";

export interface PropsCapsulaVozNatural {
  readonly abierta: boolean;
  readonly cliente: ClienteVivoV3;
  readonly pal: PaletaMundoEstudio;
  readonly onInsertarTexto: (textoLimpio: string) => void;
  readonly onEnviarTexto: (textoLimpio: string) => void;
  readonly onCerrar: () => void;
}

interface ReconocimientoVozWeb {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ isFinal?: boolean; 0?: { transcript?: string } }> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function CapsulaVozNatural({
  abierta,
  cliente,
  pal,
  onInsertarTexto,
  onEnviarTexto,
  onCerrar,
}: PropsCapsulaVozNatural): React.JSX.Element | null {
  const [escuchando, setEscuchando] = useState(false);
  const [autoEnviar, setAutoEnviar] = useState(false);
  const [nivelRms, setNivelRms] = useState(0);
  const [transcripcionCruda, setTranscripcionCruda] = useState("");
  const [resultado, setResultado] = useState<ResultadoPurificarVozV3 | null>(null);
  const [estadoAviso, setEstadoAviso] = useState<string | null>(null);
  const [procesando, setProcesando] = useState(false);

  const recRef = useRef<ReconocimientoVozWeb | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const onCerrarRef = useRef(onCerrar);
  useEffect(() => {
    onCerrarRef.current = onCerrar;
  });

  const liberarHardwareAudio = () => {
    if (rafRef.current !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    try { recRef.current?.stop(); } catch { /* ya detenido */ }
    recRef.current = null;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  const detenerAudioYMicro = () => {
    liberarHardwareAudio();
    setEscuchando((prev) => (prev ? false : prev));
    setNivelRms((prev) => (prev !== 0 ? 0 : prev));
  };

  useEffect(() => {
    if (!abierta) {
      liberarHardwareAudio();
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        detenerAudioYMicro();
        onCerrarRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      liberarHardwareAudio();
    };
  }, [abierta]);

  if (!abierta) return null;

  const purificarYProcesar = async (crudo: string, rmsActual = 0.04, silencio = 1500) => {
    setTranscripcionCruda(crudo);
    const localRapido = purificarIntencionVozLocal(crudo, "auto", rmsActual, silencio);
    setResultado(localRapido);
    if (!crudo.trim()) return;
    setProcesando(true);
    try {
      const finalRes = cliente.purificarIntencionVoz
        ? await cliente.purificarIntencionVoz({ transcripcionCruda: crudo, idioma: "auto", energiaRms: rmsActual, silencioMs: silencio })
        : localRapido;
      setResultado(finalRes);
      if (finalRes.ok && finalRes.textoLimpio) {
        sonarSelloVerificado();
        onInsertarTexto(finalRes.textoLimpio);
        if (autoEnviar && !finalRes.requiereConfirmacionHumana) {
          onEnviarTexto(finalRes.textoLimpio);
          onCerrar();
        }
      }
    } finally {
      setProcesando(false);
    }
  };

  const iniciarEscuchaReal = async () => {
    sonarDetent();
    detenerTtsBargeIn();
    setEstadoAviso(null);
    if (!soportaReconocimientoVoz()) {
      setEstadoAviso("Este navegador no expone Web Speech API; usa «Simular dictado» o escribe abajo.");
      return;
    }
    try {
      const w = window as unknown as Record<string, (new () => ReconocimientoVozWeb) | undefined>;
      const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
      if (!Ctor) return;
      const rec = new Ctor();
      rec.lang = "es-ES";
      rec.continuous = false;
      rec.interimResults = true;
      rec.onresult = (ev) => {
        let texto = "";
        let esFinal = false;
        for (let i = 0; i < ev.results.length; i++) {
          const r = ev.results[i];
          texto += r?.[0]?.transcript ?? "";
          if (r?.isFinal) esFinal = true;
        }
        setTranscripcionCruda(texto);
        setResultado(purificarIntencionVozLocal(texto, "auto", nivelRms, esFinal ? 1500 : 0));
        if (esFinal) void purificarYProcesar(texto, nivelRms, 1500);
      };
      rec.onerror = (ev) => {
        setEstadoAviso(`Micrófono: ${ev.error ?? "permiso no disponible"}. Puedes simular el dictado.`);
        detenerAudioYMicro();
      };
      rec.onend = () => detenerAudioYMicro();
      recRef.current = rec;
      rec.start();
      setEscuchando(true);

      if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia && typeof AudioContext !== "undefined") {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          streamRef.current = stream;
          const ctx = new AudioContext();
          audioCtxRef.current = ctx;
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          ctx.createMediaStreamSource(stream).connect(analyser);
          const buf = new Uint8Array(analyser.fftSize);
          const tick = () => {
            if (!audioCtxRef.current) return;
            analyser.getByteTimeDomainData(buf);
            let sum = 0;
            for (let i = 0; i < buf.length; i++) {
              const v = (buf[i]! - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / buf.length);
            if (rms >= 0.03) detenerTtsBargeIn();
            setNivelRms(Math.min(1, rms * 4));
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        } catch { /* continuar sin RMS */ }
      }
    } catch {
      setEstadoAviso("No se pudo iniciar el micrófono. Prueba «Simular dictado con autocorrección».");
    }
  };

  return (
    <div
      data-testid="capsula-voz-natural"
      role="region"
      aria-label="Cápsula de voz natural inteligente"
      className="border-b px-4 py-3 text-left text-[12.5px]"
      style={{ borderColor: pal.linea, backgroundColor: pal.fondoHover, color: pal.tinta }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="btn-voz-iniciar-detener"
            onClick={() => (escuchando ? detenerAudioYMicro() : void iniciarEscuchaReal())}
            className="esme-control-tactil inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-semibold"
            style={{ backgroundColor: escuchando ? pal.alerta : pal.acento, color: pal.tintaSobreAcento }}
          >
            {escuchando ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
            <span>{escuchando ? "Detener" : "Escuchar"}</span>
          </button>

          <button
            type="button"
            data-testid="btn-simular-voz-autocorreccion"
            onClick={() => {
              sonarDetent();
              detenerTtsBargeIn();
              void purificarYProcesar(FRASE_DEMO_VOZ_AUTOCORRECCION, 0.06, 1500);
            }}
            className="esme-control-tactil inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11.5px] font-medium"
            style={{ borderColor: pal.lineaFuerte, color: pal.tinta }}
          >
            <Sparkles className="size-3.5" style={{ color: pal.acentoTexto }} />
            <span>Simular dictado con autocorrección</span>
          </button>

          <div aria-label="Medidor de energía RMS" className="hidden h-2 w-16 overflow-hidden rounded-full sm:block" style={{ backgroundColor: pal.linea }}>
            <div className="h-full rounded-full transition-[width] duration-75" style={{ width: `${Math.round(nivelRms * 100)}%`, backgroundColor: pal.acento }} />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px]" style={{ color: pal.tintaSecundaria }}>
            <input type="checkbox" data-testid="voz-auto-enviar-toggle" checked={autoEnviar} onChange={(e) => setAutoEnviar(e.target.checked)} />
            <span>Auto-enviar</span>
          </label>
          <button type="button" title="Silenciar TTS (Barge-In)" onClick={() => detenerTtsBargeIn()} className="rounded-lg p-1 opacity-75 hover:opacity-100" style={{ color: pal.tintaSuave }}>
            <VolumeX className="size-3.5" />
          </button>
          <button type="button" aria-label="Cerrar cápsula de voz" onClick={() => { detenerAudioYMicro(); onCerrar(); }} className="rounded-lg p-1 opacity-75 hover:opacity-100" style={{ color: pal.tintaSuave }}>
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-2">
        <input
          type="text"
          data-testid="voz-transcripcion-input"
          aria-label="Transcripción hablada en bruto"
          value={transcripcionCruda}
          onChange={(e) => {
            const val = e.target.value;
            setTranscripcionCruda(val);
            setResultado(val.trim() ? purificarIntencionVozLocal(val, "auto", 0.05, 0) : null);
          }}
          placeholder="Habla o escribe con muletillas/autocorrecciones (ej. «ehh tabla de 3, no espera, de 5 columnas»)"
          className="flex-1 rounded-xl border bg-transparent px-3 py-1.5 text-[12px] outline-none"
          style={{ borderColor: pal.linea, color: pal.tinta }}
        />
        <button
          type="button"
          data-testid="btn-purificar-voz"
          disabled={!transcripcionCruda.trim() || procesando}
          onClick={() => void purificarYProcesar(transcripcionCruda)}
          className="rounded-xl border px-2.5 py-1.5 text-[11.5px] font-medium disabled:opacity-45"
          style={{ borderColor: pal.lineaFuerte, color: pal.acentoTexto }}
        >
          {procesando ? "Purificando…" : "Purificar"}
        </button>
      </div>

      {estadoAviso && <p className="mt-1.5 text-[11.5px]" style={{ color: pal.tintaSecundaria }}>{estadoAviso}</p>}

      {resultado && resultado.ok && (
        <div data-testid="voz-resultado-purificado" className="mt-2 space-y-1.5 rounded-xl border px-3 py-2" style={{ borderColor: pal.linea, backgroundColor: pal.fondoPanel }}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: pal.tintaSuave }}>
            <span className="inline-flex items-center gap-1 font-medium" style={{ color: pal.exito }}>
              <CheckCircle2 className="size-3.5" />
              <span>Intención purificada ({resultado.intencion})</span>
            </span>
            <span className="font-mono">-{resultado.muletillasEliminadas} muletillas · {resultado.autocorreccionesAplicadas} autocorrec.</span>
          </div>
          <p data-testid="voz-texto-limpio" className="text-[13px] font-medium" style={{ color: pal.tinta }}>{resultado.textoLimpio}</p>

          {resultado.requiereConfirmacionHumana ? (
            <div data-testid="voz-alerta-confirmacion" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11.5px]" style={{ borderColor: `${pal.alerta}66`, color: pal.alerta }}>
              <span className="inline-flex items-center gap-1.5">
                <AlertTriangle className="size-3.5 shrink-0" />
                <span>Acción irreversible: {resultado.motivoSeguridad}. Confirmación humana obligatoria.</span>
              </span>
              <button
                type="button"
                data-testid="btn-confirmar-voz-irreversible"
                onClick={() => { sonarDetent(); onEnviarTexto(resultado.textoLimpio); onCerrar(); }}
                className="rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                style={{ backgroundColor: pal.alerta, color: pal.tintaSobreAcento }}
              >
                Confirmar y enviar
              </button>
            </div>
          ) : (
            <div className="flex justify-end">
              <button
                type="button"
                data-testid="btn-enviar-voz-limpia"
                onClick={() => { sonarDetent(); onEnviarTexto(resultado.textoLimpio); onCerrar(); }}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11.5px] font-semibold"
                style={{ backgroundColor: pal.acento, color: pal.tintaSobreAcento }}
              >
                <Send className="size-3" />
                <span>Enviar ahora</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default CapsulaVozNatural;
