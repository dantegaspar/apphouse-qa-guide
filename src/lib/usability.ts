import { answerOf, loadCourier, ratingOf } from "./courier-data";
import { COURIER_NA } from "./courier";
import { parseRec } from "./admin-data";
import { viewRoundId } from "./rounds";
import { adjustedWald, THRESHOLDS, type CaseStat, type GuideVerdict, type Verdict } from "./verdict";
import type { BugType } from "./types";

/**
 * Sección «Usabilidad» del informe (informativa: NO cambia el veredicto).
 *
 * - ISO 9241-11:2018: usabilidad = efectividad, eficiencia y satisfacción de usuarios concretos, con metas
 *   concretas, en un contexto de uso concreto. Se reportan las tres por separado (la norma no define un índice único).
 * - ISO/IEC 25010:2023: característica «Capacidad de interacción» (antes «Usabilidad») y sus subcaracterísticas;
 *   cada una se liga con la pregunta o el dato que la mide, o se marca «no medida».
 * - Sin preguntas nuevas: se usan las que ya tienen las encuestas (UMUX-Lite, SEQ, rapidez, fluidez…) y los
 *   resultados de las actividades.
 */

export type UsabilityAudience = "clientes" | "establecimientos" | "repartidores";
export const USABILITY_AUDIENCE_LABEL: Record<UsabilityAudience, string> = {
  clientes: "Clientes",
  establecimientos: "Establecimientos",
  repartidores: "Repartidores",
};

/** Resultado de usabilidad por público. «sin_datos» cuando no hay respuestas. */
export type UsabilityRating = "buena" | "aceptable" | "por_mejorar" | "sin_datos";
export const USABILITY_RATING_LABEL: Record<UsabilityRating, string> = {
  buena: "Buena",
  aceptable: "Aceptable",
  por_mejorar: "Por mejorar",
  sin_datos: "Sin datos suficientes",
};

/** Metas de usabilidad (fijas): efectividad ≥ 90 % y satisfacción ≥ 68 en escala SUS (70/100 en repartidores). */
export const USABILITY_TARGETS = {
  effectiveness: 0.9,
  sus: THRESHOLDS.sus,
  courier: THRESHOLDS.courier,
};

export type Iso25010Row = {
  /** Subcaracterística de «Capacidad de interacción» (ISO/IEC 25010:2023). */
  sub: string;
  /** Qué significa, en palabras sencillas. */
  meaning: string;
  /** Pregunta o dato con el que se mide. */
  source: string;
  value: string;
  kind: "directa" | "indirecta" | "no_medida";
};

export type UsabilityGroup = {
  audience: UsabilityAudience;
  /** Personas que cuentan (pruebas completas o encuestas válidas). */
  people: number;
  /** ¿Hay escala estándar (UMUX-Lite → SUS)? Repartidores no. */
  standard: boolean;
  effectiveness: { rate: number | null; done: number; total: number; ci: [number, number] | null; how: string };
  efficiency: {
    /** Actividades con tiempo medido y estimado: cuántas quedaron dentro del doble del estimado. */
    timed: { inTime: number; total: number; ratio: number | null };
    /** Facilidad por actividad SEQ (1–7). */
    seq: { n: number; avg: number | null };
    /** Rapidez y fluidez percibidas (1–5). */
    speed: { n: number; avg: number | null };
    fluency: { n: number; avg: number | null };
    /** Repartidores: «salió a la primera» (entrar, código, sin trabarse). */
    firstTry?: { rate: number | null; x: number; n: number };
  };
  satisfaction: {
    n: number;
    /** 0–100: SUS equivalente (clientes y establecimientos) o caritas llevadas a 0–100 (repartidores). */
    score: number | null;
    umuxRaw: number | null;
    ci: [number, number] | null;
    grade: string | null;
    recommend: { n: number; avg: number | null };
    adoption: { si: number; talvez: number; no: number } | null;
  };
  rating: UsabilityRating;
  /** Frase en lenguaje sencillo, sin códigos. */
  plain: string;
  iso25010: Iso25010Row[];
};

export type Usability = { groups: UsabilityGroup[]; informative: true };

// ---------------------------------------------------------------- Escalas

/** Escala curva de Sauro y Lewis (2016) para el SUS: nota de A+ a F. */
const SUS_GRADES: [number, string][] = [
  [84.1, "A+"],
  [80.8, "A"],
  [78.9, "A−"],
  [77.2, "B+"],
  [74.1, "B"],
  [72.6, "B−"],
  [71.1, "C+"],
  [65.0, "C"],
  [62.7, "C−"],
  [51.7, "D"],
  [0, "F"],
];
export function susGrade(sus: number): string {
  return SUS_GRADES.find(([min]) => sus >= min)?.[1] ?? "F";
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const pct = (x: number | null) => (x == null ? "—" : `${Math.round(x * 100)} %`);
const n1 = (x: number | null, d = 1) => (x == null ? "—" : x.toFixed(d).replace(".", ","));

function ratingOfGroup(effectiveness: number | null, score: number | null, target: number): UsabilityRating {
  if (effectiveness === null && score === null) return "sin_datos";
  const okE = effectiveness !== null && effectiveness >= USABILITY_TARGETS.effectiveness;
  const okS = score !== null && score >= target;
  if (okE && okS) return "buena";
  if (okE || okS) return "aceptable";
  return "por_mejorar";
}

// ---------------------------------------------------------------- Clientes y establecimientos

function fromGuides(audience: "clientes" | "establecimientos", all: GuideVerdict[]): UsabilityGroup {
  const gs = all.filter((g) => (audience === "establecimientos" ? g.guide.id.startsWith("establecimiento") : g.guide.id === "cliente"));
  // La encuesta se mide por rol en la guía principal (el establecimiento junta panel web y app).
  const main = gs.find((g) => !g.guide.hidden) ?? gs[0];
  const cases: CaseStat[] = gs.flatMap((g) => g.cases);

  const done = cases.reduce((s, c) => s + c.allOk, 0);
  const total = cases.reduce((s, c) => s + c.executed, 0);
  const rate = total ? done / total : null;

  const timedCases = cases.filter((c) => c.medianMin !== null && !!c.estMin);
  const inTime = timedCases.filter((c) => !c.slow).length;
  const sumMed = timedCases.reduce((s, c) => s + (c.medianMin ?? 0), 0);
  const sumEst = timedCases.reduce((s, c) => s + (c.estMin ?? 0), 0);
  const seqN = cases.reduce((s, c) => s + c.seq.n, 0);
  const seqAvg = seqN ? cases.reduce((s, c) => s + (c.seq.avg ?? 0) * c.seq.n, 0) / seqN : null;

  const sv = main?.survey;
  const sc = sv?.opinion.scales ?? {};
  const score = sv?.sus ?? null;
  const people = gs.filter((g) => !g.guide.hidden).reduce((s, g) => s + g.finished, 0);

  const rating = ratingOfGroup(rate, sv?.n ? score : null, USABILITY_TARGETS.sus);
  const who = audience === "clientes" ? "A los clientes, la app" : "A los establecimientos, el panel";
  const plain =
    rating === "sin_datos" || !sv?.n
      ? `${audience === "clientes" ? "Clientes" : "Establecimientos"}: todavía no hay respuestas suficientes para medir la facilidad de uso.`
      : `${who} les pareció ${score! >= 80 ? "muy fácil" : score! >= USABILITY_TARGETS.sus ? "fácil" : score! >= 50 ? "regular" : "difícil"} de usar: ${Math.round(score!)} de 100 (el promedio de las apps es ${USABILITY_TARGETS.sus}). Lograron terminar bien ${pct(rate)} de lo que intentaron.`;

  const bugs = (t: BugType) => main ? gs.reduce((s, g) => s + (g.devBugs[t] ?? 0), 0) : 0;
  const scale = (id: string, max: number) => (sc[id]?.n ? `${n1(sc[id].avg)} de ${max} (${sc[id].n} resp.)` : "sin respuestas");
  const adop = sv?.opinion.adopcion;
  const adopN = adop ? adop.si + adop.talvez + adop.no : 0;

  const iso25010: Iso25010Row[] = [
    {
      sub: "Reconocimiento de lo apropiado",
      meaning: "La persona reconoce que sirve para lo que necesita.",
      source: "«Hace lo que necesito» (UMUX-Lite, 1 a 7)",
      value: scale("umux1", 7),
      kind: sc.umux1?.n ? "directa" : "no_medida",
    },
    {
      sub: "Operabilidad",
      meaning: "Es fácil de manejar y controlar.",
      source: audience === "establecimientos" ? "«Es fácil de usar» (UMUX-Lite) y facilidad por actividad (SEQ)" : "«Es fácil de usar» (UMUX-Lite, 1 a 7)",
      value: `${scale("umux2", 7)}${audience === "establecimientos" ? ` · SEQ ${seqN ? `${n1(seqAvg)} de 7 (${seqN} resp.)` : "sin respuestas"}` : ""}`,
      kind: sc.umux2?.n ? "directa" : "no_medida",
    },
    audience === "clientes"
      ? {
          sub: "Aprendizaje",
          meaning: "Se aprende a usar sin ayuda.",
          source: "«Qué tan fácil fue usarla sin que nadie te ayudara» (1 a 5)",
          value: scale("facilidad", 5),
          kind: sc.facilidad?.n ? "directa" : "no_medida",
        }
      : {
          sub: "Aprendizaje",
          meaning: "Se aprende a usar sin ayuda.",
          source: "«Qué tan fácil fue preparar tu sucursal» (1 a 5), la primera vez que la usan",
          value: scale("configurar", 5),
          kind: sc.configurar?.n ? "indirecta" : "no_medida",
        },
    {
      sub: "Protección contra errores",
      meaning: "Evita que la persona se equivoque.",
      source: "Bugs del desarrollo tipo «Diseño o interfaz» (no hay pregunta directa)",
      value: `${bugs("diseno")} bugs`,
      kind: "indirecta",
    },
    {
      sub: "Autodescripción",
      meaning: "Las pantallas explican solas qué hacer.",
      source: "Bugs del desarrollo tipo «Textos o contenido» (no hay pregunta directa)",
      value: `${bugs("contenido")} bugs`,
      kind: "indirecta",
    },
    {
      sub: "Compromiso del usuario",
      meaning: "Resulta agradable y dan ganas de usarla.",
      source: audience === "clientes" ? "Satisfacción (1 a 5), recomendación (0 a 10) y «¿la usarías hoy?»" : "Satisfacción (1 a 5) y «¿lo usarías hoy?»",
      value: `${scale("satisfaccion", 5)}${audience === "clientes" ? ` · recomendación ${scale("recomienda", 10)}` : ""}${adopN ? ` · ${Math.round((adop!.si / adopN) * 100)} % la usaría hoy` : ""}`,
      kind: sc.satisfaccion?.n ? "directa" : "no_medida",
    },
    { sub: "Ayuda al usuario", meaning: "Puede usarla gente con distintas capacidades y contextos.", source: "No se preguntó", value: "—", kind: "no_medida" },
    { sub: "Inclusividad", meaning: "Sirve para gente diversa (edad, idioma, discapacidad).", source: "No se preguntó", value: "—", kind: "no_medida" },
  ];

  return {
    audience,
    people,
    standard: true,
    effectiveness: {
      rate,
      done,
      total,
      ci: adjustedWald(done, total),
      how: "Actividades de la guía con «Todo salió bien» entre las que se hicieron (las fallas ajenas al desarrollo no cuentan).",
    },
    efficiency: {
      timed: { inTime, total: timedCases.length, ratio: sumEst ? sumMed / sumEst : null },
      seq: { n: seqN, avg: seqAvg },
      speed: sc.rapidez ?? { n: 0, avg: null },
      fluency: sc.fluidez ?? { n: 0, avg: null },
    },
    satisfaction: {
      n: sv?.n ?? 0,
      score: sv?.n ? score : null,
      umuxRaw: sv?.umux ?? null,
      ci: sv?.ci ?? null,
      grade: sv?.n && score !== null ? susGrade(score) : null,
      recommend: sc.recomienda ?? { n: 0, avg: null },
      adoption: adop ?? null,
    },
    rating,
    plain,
    iso25010,
  };
}

// ---------------------------------------------------------------- Repartidores

/** Respuestas de opción que cuentan como «lo logró» y como «a la primera». */
const COURIER_DONE: Record<string, { done: string[]; first: string[] }> = {
  entrar: { done: ["primera", "costo"], first: ["primera"] },
  codigo: { done: ["si", "varias"], first: ["si"] },
};

export function courierUsability(answersList: Record<string, unknown>[]): UsabilityGroup {
  let done = 0, total = 0, first = 0, firstN = 0;
  for (const a of answersList) {
    for (const [id, o] of Object.entries(COURIER_DONE)) {
      const v = a[id];
      if (typeof v !== "string" || !v || v === COURIER_NA) continue;
      total++;
      firstN++;
      if (o.done.includes(v)) done++;
      if (o.first.includes(v)) first++;
    }
    const t = a.trabo;
    if (typeof t === "string" && t && t !== COURIER_NA) {
      firstN++;
      if (t === "nunca") first++;
    }
  }
  const rate = total ? done / total : null;
  const faces = (id: string) => answersList.map((a) => answerOf(a, id)).filter((v): v is number => v !== null);
  const satVals = [...faces("general"), ...faces("facil")];
  const score = satVals.length ? ((mean(satVals)! - 1) / 4) * 100 : null;
  const rec = answersList.map(ratingOf).filter((v): v is number => v !== null);
  const speed = faces("rapidez");
  const choicePct = (id: string, good: string) => {
    const vs = answersList.map((a) => a[id]).filter((v) => typeof v === "string" && v && v !== COURIER_NA);
    return vs.length ? `${Math.round((vs.filter((v) => v === good).length / vs.length) * 100)} % (${vs.length} resp.)` : "sin respuestas";
  };
  const faceVal = (id: string) => {
    const vs = faces(id);
    return vs.length ? `${n1(mean(vs))} de 5 (${vs.length} resp.)` : "sin respuestas";
  };

  const rating = ratingOfGroup(rate, score, USABILITY_TARGETS.courier);
  const plain = !answersList.length
    ? "Repartidores: todavía no hay encuestas para medir la facilidad de uso."
    : `A los repartidores la app les pareció ${score === null ? "—" : score >= 85 ? "muy fácil" : score >= USABILITY_TARGETS.courier ? "fácil" : score >= 50 ? "regular" : "difícil"} de usar: ${score === null ? "—" : Math.round(score)} de 100. Lograron entrar y entregar con código ${pct(rate)} de las veces.`;

  return {
    audience: "repartidores",
    people: answersList.length,
    standard: false,
    effectiveness: {
      rate,
      done,
      total,
      ci: adjustedWald(done, total),
      how: "Respuestas a «¿pudiste entrar?» y «¿funcionó el código al entregar?» que dicen que sí lo logró (con o sin trabajo).",
    },
    efficiency: {
      timed: { inTime: 0, total: 0, ratio: null },
      seq: { n: 0, avg: null },
      speed: { n: speed.length, avg: mean(speed) },
      fluency: { n: 0, avg: null },
      firstTry: { rate: firstN ? first / firstN : null, x: first, n: firstN },
    },
    satisfaction: {
      n: satVals.length ? answersList.length : 0,
      score,
      umuxRaw: null,
      ci: null,
      grade: null,
      recommend: { n: rec.length, avg: mean(rec) },
      adoption: null,
    },
    rating: answersList.length ? rating : "sin_datos",
    plain,
    iso25010: [
      { sub: "Reconocimiento de lo apropiado", meaning: "La persona reconoce que sirve para lo que necesita.", source: "«Antes de aceptar, ¿te mostró lo que necesitabas?» (Sí, todo)", value: choicePct("info_aceptar", "todo"), kind: "directa" },
      { sub: "Operabilidad", meaning: "Es fácil de manejar y controlar.", source: "«¿Qué tan fácil fue saber qué botón tocar?» (caritas 1 a 5)", value: faceVal("facil"), kind: "directa" },
      { sub: "Aprendizaje", meaning: "Se aprende a usar sin ayuda.", source: "«¿Pudiste entrar a la app?» (Sí, a la primera)", value: choicePct("entrar", "primera"), kind: "indirecta" },
      { sub: "Protección contra errores", meaning: "Evita que la persona se equivoque.", source: "«¿El código del cliente funcionó a la primera?» (Sí)", value: choicePct("codigo", "si"), kind: "indirecta" },
      { sub: "Autodescripción", meaning: "Las pantallas explican solas qué hacer.", source: "«¿Qué tan fácil fue ver la dirección y llegar con el mapa?» (caritas)", value: faceVal("direccion"), kind: "indirecta" },
      { sub: "Compromiso del usuario", meaning: "Resulta agradable y dan ganas de usarla.", source: "«En general, ¿qué te pareció?» (caritas) y recomendación (0 a 10)", value: `${faceVal("general")} · recomendación ${rec.length ? `${n1(mean(rec))} de 10` : "—"}`, kind: "directa" },
      { sub: "Ayuda al usuario", meaning: "Puede usarla gente con distintas capacidades y contextos.", source: "No se preguntó", value: "—", kind: "no_medida" },
      { sub: "Inclusividad", meaning: "Sirve para gente diversa (edad, idioma, discapacidad).", source: "No se preguntó", value: "—", kind: "no_medida" },
    ],
  };
}

// ---------------------------------------------------------------- Todo

export function computeUsability(v: Verdict, round = viewRoundId()): Usability {
  const groups: UsabilityGroup[] = [fromGuides("clientes", v.guides), fromGuides("establecimientos", v.guides)];
  let courierAnswers: Record<string, unknown>[] = [];
  try {
    courierAnswers = loadCourier(round)
      .feedback.filter((f) => f.verdict_scope !== "excluir")
      .map((f) => parseRec(f.answers));
  } catch {
    courierAnswers = [];
  }
  groups.push(courierUsability(courierAnswers));
  return { groups, informative: true };
}

// ---------------------------------------------------------------- Glosario

/** Glosario de siglas y términos de los reportes (Resumen, Para Sistemas, Usabilidad e informe descargable). */
export const GLOSSARY: { term: string; meaning: string }[] = [
  { term: "SUS", meaning: "System Usability Scale (Escala de Usabilidad del Sistema). Calificación de 0 a 100 de qué tan fácil de usar es un sistema; 68 es el promedio de miles de sistemas medidos." },
  { term: "UMUX-Lite", meaning: "Usability Metric for User Experience, versión corta. Dos frases que la persona califica de 1 a 7 («hace lo que necesito» y «es fácil de usar»); se convierte a la escala SUS." },
  { term: "SEQ", meaning: "Single Ease Question (Pregunta Única de Facilidad). Al terminar una actividad: «¿Qué tan fácil o difícil fue?», de 1 a 7." },
  { term: "IC 95 %", meaning: "Intervalo de confianza del 95 %. Rango donde muy probablemente está el valor real; con pocas personas el rango es más ancho." },
  { term: "Wald ajustado", meaning: "Método (Agresti-Coull) para calcular el IC 95 % de un porcentaje cuando la muestra es chica." },
  { term: "Nota A+ a F", meaning: "Escala curva de Sauro y Lewis para el SUS: A+ es de lo mejor medido, C es el promedio y F está muy por debajo." },
  { term: "Efectividad", meaning: "Qué tanto lograron hacer bien lo que intentaron (ISO 9241-11)." },
  { term: "Eficiencia", meaning: "Cuánto tiempo y esfuerzo les costó lograrlo (ISO 9241-11)." },
  { term: "Satisfacción", meaning: "Qué tan a gusto quedaron con la experiencia (ISO 9241-11)." },
  { term: "ISO 9241-11:2018", meaning: "Norma internacional que define la usabilidad como efectividad, eficiencia y satisfacción de personas concretas, con metas concretas, en un contexto concreto." },
  { term: "ISO/IEC 25010:2023", meaning: "Modelo de calidad del software. Su característica «Capacidad de interacción» (antes «Usabilidad») se divide en subcaracterísticas como operabilidad, aprendizaje y protección contra errores." },
  { term: "ISO/IEC/IEEE 29119", meaning: "Normas de pruebas de software (partes 2 y 3, 2021): proceso de prueba y documentos, como los criterios de salida que deciden el veredicto." },
  { term: "IEEE 1044", meaning: "Norma para clasificar defectos (bugs) por tipo." },
  { term: "Criterio de salida", meaning: "Condición fijada antes de la prueba que se tiene que cumplir para decir «Sí, listo para producción»." },
  { term: "Punta a punta", meaning: "Un pedido que pasó por todo el camino: el cliente lo hizo, el establecimiento lo aceptó y el repartidor lo entregó." },
  { term: "Hallazgo crítico", meaning: "Falla grave: pedidos o cobros perdidos o duplicados, o datos expuestos." },
  { term: "Mediana", meaning: "El valor de en medio al ordenar los tiempos; no se deja llevar por casos muy lentos o muy rápidos." },
];
