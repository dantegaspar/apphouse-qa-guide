import { COLORS } from "@/components/admin/charts/Charts";
import {
  GLOSSARY,
  USABILITY_AUDIENCE_LABEL,
  USABILITY_RATING_LABEL,
  USABILITY_TARGETS,
  type Usability,
  type UsabilityGroup,
  type UsabilityRating,
} from "@/lib/usability";
import { StandardsNote } from "@/components/admin/StandardsNote";

/**
 * Sección «Usabilidad» (componente de servidor): resumen sencillo, metodología, «¿Cómo medimos eso?» y
 * resultados técnicos. Informativa: no cambia el veredicto. `print` = versión para el informe descargable.
 */

const RATING_CHIP: Record<UsabilityRating, string> = {
  buena: "bg-emerald-100 text-emerald-800 ring-emerald-200",
  aceptable: "bg-amber-100 text-amber-900 ring-amber-300",
  por_mejorar: "bg-red-100 text-red-800 ring-red-200",
  sin_datos: "bg-slate-100 text-slate-600 ring-slate-200",
};
const RATING_DOT: Record<UsabilityRating, string> = {
  buena: COLORS.good,
  aceptable: "#d97706",
  por_mejorar: COLORS.critical,
  sin_datos: COLORS.neutral,
};
const KIND_LABEL = { directa: "Directa", indirecta: "Indirecta", no_medida: "No medida" } as const;

const pct = (x: number | null) => (x == null ? "—" : `${Math.round(x * 100)} %`);
const n1 = (x: number | null) => (x == null ? "—" : x.toFixed(1).replace(".", ","));
const ci = (c: [number, number] | null, asPct = false) =>
  !c ? "" : asPct ? ` (IC 95 % ${Math.round(c[0] * 100)}–${Math.round(c[1] * 100)} %)` : ` (IC 95 % ${Math.round(c[0])}–${Math.round(c[1])})`;
const TD = "px-3 py-2 align-top";

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-white p-4 text-sm leading-relaxed text-slate-700 shadow-sm ring-1 ring-slate-200 print:shadow-none">
      <h3 className="mb-1 font-semibold text-slate-900">{title}</h3>
      {children}
    </div>
  );
}

function PlainGroup({ g }: { g: UsabilityGroup }) {
  return (
    <li className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200 print:shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-slate-900">{USABILITY_AUDIENCE_LABEL[g.audience]}</span>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${RATING_CHIP[g.rating]}`}>
          <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: RATING_DOT[g.rating] }} />
          {USABILITY_RATING_LABEL[g.rating]}
        </span>
      </div>
      <p className="mt-2 text-sm text-slate-700">{g.plain}</p>
    </li>
  );
}

export function Glossary({ compact = false }: { compact?: boolean }) {
  return (
    <section data-testid="glossary" className="space-y-2">
      <h2 className={compact ? "text-lg font-semibold" : "text-lg font-semibold text-slate-900"}>Glosario</h2>
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {GLOSSARY.map((g) => (
          <div key={g.term} className="break-inside-avoid">
            <dt className="font-semibold text-slate-900">{g.term}</dt>
            <dd className="text-slate-600">{g.meaning}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function UsabilityView({ u, print = false }: { u: Usability; print?: boolean }) {
  const [cli, est, rep] = u.groups;
  return (
    <div data-testid="usability" className="space-y-8">
      {/* 1. Resumen */}
      <section className="space-y-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Usabilidad: ¿qué tan fácil fue usar las apps?</h2>
          <p className="text-sm text-slate-500">Es informativo: no cambia la respuesta de si está lista para producción.</p>
        </div>
        <ul data-testid="usability-plain" className="grid gap-3 md:grid-cols-3">
          {u.groups.map((g) => (
            <PlainGroup key={g.audience} g={g} />
          ))}
        </ul>
        <p className="text-xs text-slate-500">
          «Buena» = lograron terminar bien al menos {Math.round(USABILITY_TARGETS.effectiveness * 100)} % de lo que intentaron y la calificación de
          facilidad llegó a la meta ({USABILITY_TARGETS.sus} de 100; {USABILITY_TARGETS.courier} en repartidores). «Aceptable» = solo una de las dos. «Por mejorar» = ninguna.
        </p>
      </section>

      {/* 2. Metodología */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">Metodología: ISO 9241-11 con ISO/IEC 25010</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <Card title="ISO 9241-11:2018 · Usabilidad">
            <p>
              Define la usabilidad como qué tan bien personas concretas logran metas concretas en un contexto concreto, con{" "}
              <strong>efectividad</strong>, <strong>eficiencia</strong> y <strong>satisfacción</strong>. Las tres se reportan por separado, porque
              la norma no las junta en un solo número.
            </p>
          </Card>
          <Card title="ISO/IEC 25010:2023 · Capacidad de interacción">
            <p>
              El modelo de calidad del software llama «Capacidad de interacción» a lo que antes era «Usabilidad» y la divide en
              subcaracterísticas (operabilidad, aprendizaje, protección contra errores…). Cada una se liga con la pregunta que la mide, o se
              marca «no medida».
            </p>
          </Card>
        </div>
        <p className="text-sm text-slate-600">
          No se agregaron preguntas: se usan las de las encuestas y los resultados de las actividades. Público: clientes, establecimientos y
          repartidores de la prueba; contexto: pedidos reales en la sucursal de pruebas.
        </p>
        <StandardsNote />
      </section>

      {/* 3. ¿Cómo medimos eso? */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">¿Cómo medimos eso?</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <Card title="Efectividad: lo que lograron hacer">
            <p>De cada actividad de la guía, cuántas terminaron con «Todo salió bien». Las fallas ajenas a la app (servidor, red, logística) no cuentan.</p>
            <p className="mt-1">Repartidores: si pudieron entrar a la app y si el código del cliente funcionó al entregar.</p>
          </Card>
          <Card title="Eficiencia: cuánto les costó">
            <p>Cuánto tardaron en cada actividad contra el tiempo estimado, y qué tan rápida y fluida sintieron la app.</p>
            <p className="mt-1">Establecimientos: además, qué tan fácil fue cada actividad, de 1 a 7. Repartidores: si las cosas salieron a la primera.</p>
          </Card>
          <Card title="Satisfacción: qué tan a gusto quedaron">
            <p>
              Clientes y establecimientos contestaron dos frases de 1 a 7: «hace lo que necesito» y «es fácil de usar». Se convierte a una escala de
              0 a 100 donde {USABILITY_TARGETS.sus} es el promedio de las apps del mundo.
            </p>
            <p className="mt-1">Repartidores: caritas de 1 a 5 de «botones claros» y «en general», llevadas a 0 a 100.</p>
          </Card>
        </div>
      </section>

      {/* 4. Resultados técnicos */}
      <section data-testid="usability-tech" className="space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">Resultados técnicos</h2>
        <div className="overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-slate-200 print:shadow-none">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className={TD}>Medida</th>
                <th className={TD}>Clientes</th>
                <th className={TD}>Establecimientos</th>
                <th className={TD}>Repartidores</th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ["Personas que cuentan", (g: UsabilityGroup) => String(g.people)],
                  [
                    "Efectividad (tasa de éxito)",
                    (g: UsabilityGroup) => (g.effectiveness.total ? `${pct(g.effectiveness.rate)} · ${g.effectiveness.done} de ${g.effectiveness.total}${ci(g.effectiveness.ci, true)}` : "—"),
                  ],
                  [
                    "Eficiencia: actividades dentro del tiempo (≤ 2× estimado)",
                    (g: UsabilityGroup) => (g.efficiency.timed.total ? `${g.efficiency.timed.inTime} de ${g.efficiency.timed.total} · tiempo real/estimado ${n1(g.efficiency.timed.ratio)}×` : "no se mide"),
                  ],
                  ["Eficiencia: SEQ (1–7)", (g: UsabilityGroup) => (g.efficiency.seq.n ? `${n1(g.efficiency.seq.avg)} (${g.efficiency.seq.n} resp.)` : "—")],
                  ["Eficiencia: rapidez percibida (1–5)", (g: UsabilityGroup) => (g.efficiency.speed.n ? `${n1(g.efficiency.speed.avg)} (${g.efficiency.speed.n} resp.)` : "—")],
                  ["Eficiencia: fluidez percibida (1–5)", (g: UsabilityGroup) => (g.efficiency.fluency.n ? `${n1(g.efficiency.fluency.avg)} (${g.efficiency.fluency.n} resp.)` : "—")],
                  [
                    "Eficiencia: a la primera",
                    (g: UsabilityGroup) => (g.efficiency.firstTry?.n ? `${pct(g.efficiency.firstTry.rate)} · ${g.efficiency.firstTry.x} de ${g.efficiency.firstTry.n}` : "—"),
                  ],
                  ["Satisfacción: UMUX-Lite (0–100)", (g: UsabilityGroup) => (g.satisfaction.umuxRaw != null && g.satisfaction.n ? `${Math.round(g.satisfaction.umuxRaw)}` : "—")],
                  [
                    "Satisfacción: SUS equivalente / caritas 0–100",
                    (g: UsabilityGroup) =>
                      g.satisfaction.score == null ? "—" : `${Math.round(g.satisfaction.score)}${ci(g.satisfaction.ci)}${g.standard ? "" : " (caritas, sin escala estándar)"}`,
                  ],
                  ["Nota SUS (Sauro y Lewis)", (g: UsabilityGroup) => g.satisfaction.grade ?? "—"],
                  ["Recomendación (0–10)", (g: UsabilityGroup) => (g.satisfaction.recommend.n ? `${n1(g.satisfaction.recommend.avg)} (${g.satisfaction.recommend.n} resp.)` : "—")],
                  ["Resultado de usabilidad", (g: UsabilityGroup) => USABILITY_RATING_LABEL[g.rating]],
                ] as const
              ).map(([label, f]) => (
                <tr key={label} className="border-t border-slate-100">
                  <td className={`${TD} text-slate-600`}>{label}</td>
                  {[cli, est, rep].map((g) => (
                    <td key={g.audience} className={`${TD} font-medium text-slate-900`}>
                      {f(g)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="space-y-3">
          <h3 className="font-semibold text-slate-900">ISO/IEC 25010:2023 · Capacidad de interacción</h3>
          {u.groups.map((g) => (
            <details key={g.audience} open={print} className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-slate-200 print:shadow-none">
              <summary className="cursor-pointer font-medium text-slate-900">{USABILITY_AUDIENCE_LABEL[g.audience]}</summary>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className={TD}>Subcaracterística</th>
                      <th className={TD}>Cómo se mide</th>
                      <th className={TD}>Valor</th>
                      <th className={TD}>Medición</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.iso25010.map((r) => (
                      <tr key={r.sub} className="border-t border-slate-100">
                        <td className={TD}>
                          <div className="font-medium text-slate-900">{r.sub}</div>
                          <div className="text-xs text-slate-500">{r.meaning}</div>
                        </td>
                        <td className={`${TD} text-slate-700`}>{r.source}</td>
                        <td className={`${TD} font-medium`}>{r.value}</td>
                        <td className={`${TD} text-xs`}>{KIND_LABEL[r.kind]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ))}
        </div>

        <div className="rounded-xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-600 ring-1 ring-slate-200">
          <p className="font-semibold text-slate-800">Fórmulas y limitaciones</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            <li>UMUX-Lite = ((umux1 − 1) + (umux2 − 1)) / 12 × 100; SUS equivalente = 0,65 × UMUX-Lite + 22,9 (Lewis, Utesch y Maher, 2013).</li>
            <li>Nota SUS con la escala curva de Sauro y Lewis (2016): C = 65–71 (promedio), A+ ≥ 84,1.</li>
            <li>Efectividad con IC 95 % de Wald ajustado (Agresti-Coull). SUS con IC 95 % de t de Student.</li>
            <li>Tiempo por actividad: mediana desde el primer paso marcado hasta guardar la actividad (sin bloqueos ni tiempos mayores a 60 min).</li>
            <li>Repartidores no tienen UMUX-Lite: su satisfacción no se compara con la escala SUS. No hay tiempos por actividad para ellos.</li>
            <li>«Protección contra errores» y «Autodescripción» se estiman de forma indirecta; «Ayuda al usuario» e «Inclusividad» no se midieron.</li>
            <li>Misma base que el veredicto: solo pruebas completas y sin problema de logística; con pocas personas los intervalos son anchos.</li>
          </ul>
        </div>
      </section>
    </div>
  );
}
