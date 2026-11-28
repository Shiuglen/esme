// Reintentos de UNA llamada a una IA de verdad (pi-ai). El bucle propio (`nucleo/bucle.ts`) ya los tenía; el de pi, que es el
// que usan los modelos reales, no: una IA saturada (429) mataba el turno en dos segundos.
// Garantiza: solo se repite lo pasajero (límite de ritmo, red) y solo si la respuesta NO había empezado (si no, se pagaría dos
// veces y el texto saldría duplicado); la espera crece y se corta al cancelar; un corte de cuota no se repite, se avisa.
import "./sin-telemetria.js";
import { createAssistantMessageEventStream, type AssistantMessageEvent, type AssistantMessageEventStream } from "@earendil-works/pi-ai";
import { clasificarError, dormirCancelable, type OpcionesReintento } from "../../nucleo/reintentos.js";

export type AvisoReintento = { readonly intento: number; readonly maximo: number; readonly esperaMs: number; readonly clase: "limite" | "red"; readonly error: string };
export type OpcionesReintentoPi = OpcionesReintento & {
  readonly senal: AbortSignal;
  readonly alReintentar?: (a: AvisoReintento) => void;
  /** La IA se quedó sin cuota o sin saldo: no se repite contra ella. */
  readonly alCorte?: (error: string) => void;
};

export function transmitirConReintentos(abrir: () => AsyncIterable<AssistantMessageEvent>, o: OpcionesReintentoPi): AssistantMessageEventStream {
  const fuera = createAssistantMessageEventStream();
  const maximo = o.maximo ?? 4;
  const base = o.esperaBaseMs ?? 2000;
  const tope = o.esperaMaxMs ?? 30_000;
  void (async () => {
    try {
      for (let intento = 1; ; intento++) {
        const retenidos: AssistantMessageEvent[] = [];
        let empezada = false;
        let repetir: { clase: "limite" | "red"; error: string; evento: AssistantMessageEvent } | undefined;
        for await (const e of abrir()) {
          if (!empezada && e.type === "start") { retenidos.push(e); continue; }
          if (!empezada && e.type === "error" && e.reason !== "aborted") {
            const texto = e.error.errorMessage ?? "";
            const clase = clasificarError(texto);
            if (clase === "cuota") o.alCorte?.(texto);
            if ((clase === "limite" || clase === "red") && intento <= maximo && !o.senal.aborted) { repetir = { clase, error: texto, evento: e }; break; }
          }
          if (!empezada) { empezada = true; for (const r of retenidos) fuera.push(r); }
          fuera.push(e);
        }
        if (!repetir) return;
        const esperaMs = Math.min(base * 2 ** (intento - 1), tope);
        o.alReintentar?.({ intento, maximo, esperaMs, clase: repetir.clase, error: repetir.error });
        if (await dormirCancelable(esperaMs, o.senal)) { for (const r of retenidos) fuera.push(r); fuera.push(repetir.evento); return; }
      }
    } finally { fuera.end(); }
  })();
  return fuera;
}
