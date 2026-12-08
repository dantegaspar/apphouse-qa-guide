/**
 * Aviso que acompaña a todo resultado que cite normas o especificaciones técnicas (ISO, IEC, IEEE…):
 * se usan como referencia para medir, no como implementación formal ni certificación (no hay acreditación).
 */
export const STANDARDS_NOTE =
  "Este informe toma como referencia las mediciones y los criterios de normas y especificaciones técnicas (ISO, IEC, IEEE y otras) para obtener resultados cuantitativos, comparables y más fáciles de medir. No es una implementación formal ni una certificación de esas normas: no contamos con la acreditación para ello, así que estos resultados no deben presentarse como cumplimiento o certificación.";

export function StandardsNote({ className = "" }: { className?: string }) {
  return (
    <p data-testid="standards-note" role="note" className={`rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 ring-1 ring-slate-200 ${className}`}>
      <strong className="text-slate-800">Sobre las normas citadas.</strong> {STANDARDS_NOTE.replace(/^Este informe/, "Este resultado")}
    </p>
  );
}
