import { Diff, Hunk, parseDiff } from "react-diff-view";
import { useMemo } from "react";

/** El parche de `copia.diferencia`, ya listo para leer (react-diff-view, MIT). */
export function DiffVista({ parche, truncado }: { parche: string; truncado?: boolean }) {
  const ficheros = useMemo(() => { try { return parseDiff(parche, { nearbySequences: "zip" }); } catch { return []; } }, [parche]);
  if (!parche.trim()) return <p className="text-sm text-tinta-3">No hay cambios que enseñar.</p>;
  return (
    <div data-testid="diff" className="space-y-3">
      {ficheros.map((f, i) => (
        <div key={`${f.newPath}-${i}`} className="overflow-hidden rounded-control border border-raya">
          <div className="cifra border-b border-raya bg-capa-2 px-3 py-1.5 text-xs text-tinta-2">{f.type === "delete" ? f.oldPath : f.newPath}</div>
          <div className="overflow-x-auto bg-suelo">
            <Diff viewType="unified" diffType={f.type} hunks={f.hunks}>{(hunks) => hunks.map((h) => <Hunk key={h.content} hunk={h} />)}</Diff>
          </div>
        </div>
      ))}
      {truncado && <p className="text-xs text-tinta-3">El parche es largo: se enseña solo el principio.</p>}
    </div>
  );
}
