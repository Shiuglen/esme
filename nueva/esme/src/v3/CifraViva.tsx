import NumberFlow, { useIsSupported } from "@number-flow/react";
import type React from "react";

export interface PropsCifraViva {
  readonly value: number;
  readonly animated?: boolean;
  readonly prefix?: string;
  readonly suffix?: string;
  readonly className?: string;
}

/**
 * Envoltorio seguro de `@number-flow/react`:
 * - En navegadores reales (Chromium/Firefox/Safari con Custom Elements + ElementInternals),
 *   renderiza `<NumberFlow>` real con dígitos animados suaves respetando `prefers-reduced-motion`.
 * - En entornos sin Web Components nativos (como `jsdom`), renderiza el número formateado
 *   con `tabular-nums` sin fallar en `willUpdate`.
 */
export function CifraViva({
  value,
  animated = false,
  prefix = "",
  suffix = "",
  className,
}: PropsCifraViva): React.JSX.Element {
  const soportado = useIsSupported();
  const webComponentListo =
    soportado &&
    typeof HTMLElement !== "undefined" &&
    typeof HTMLElement.prototype.attachInternals === "function" &&
    typeof customElements !== "undefined" &&
    Boolean(customElements.get("number-flow-react"));

  if (webComponentListo) {
    return (
      <NumberFlow
        value={value}
        animated={animated}
        prefix={prefix}
        suffix={suffix}
        className={className}
      />
    );
  }

  return (
    <span className={["esme-tabular", className ?? ""].filter(Boolean).join(" ")}>
      {prefix}
      {value}
      {suffix}
    </span>
  );
}
