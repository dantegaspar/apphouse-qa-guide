import { activeRoundId, roundCond, viewRoundId } from "./rounds";
import crypto from "node:crypto";
import { getDb } from "./db";
import { sha256 } from "./auth";
import { parseRec } from "./admin-data";
import { COURIER_CHOICES, COURIER_LEGACY_QUESTIONS, COURIER_NA, COURIER_ORDERS, COURIER_QUESTIONS, COURIER_RATING, type CourierChoice, type CourierQuestion } from "./courier";
export { ROUND_CLOSED, ROUND_CLOSED_MESSAGE } from "./courier";

export type CourierFeedbackRow = {
  id: string;
  name: string;
  /** Correo con el que entró a la app (vacío en encuestas anteriores al 7-dic-2026). */
  email: string;
  phone: string;
  device: string;
  answers: string;
  comment: string;
  created_at: string;
  updated_at: string;
  verdict_scope?: string;
  verdict_scope_note?: string;
};
export type CourierIssueRow = { id: string; feedback_id: string; description: string; created_at: string };
export type CourierAttachmentRow = { id: string; feedback_id: string; issue_id: string; original_name: string; mime: string; size: number };

/**
 * La encuesta existe y es de una ronda anterior a la activa: ya no se edita ni se le agregan
 * problemas o fotos (lo que llega después de abrir una ronda nueva es de la ronda nueva).
 */
export function courierRoundClosed(feedbackId: string): boolean {
  const row = getDb().prepare("SELECT round_id FROM courier_feedback WHERE id = ?").get(feedbackId) as { round_id: number } | undefined;
  return !!row && row.round_id !== activeRoundId();
}

/** Valida el token de la encuesta (cabecera x-courier-token). */
export function checkCourierToken(feedbackId: string, token: string | null) {
  if (!token) return false;
  const row = getDb().prepare("SELECT token_hash FROM courier_feedback WHERE id = ?").get(feedbackId) as { token_hash: string } | undefined;
  if (!row) return false;
  const a = Buffer.from(row.token_hash);
  const b = Buffer.from(sha256(token));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Respuesta 1–5 de una pregunta, o null (sin respuesta o «no aplica», que no cuenta en promedios). */
export function answerOf(answers: Record<string, unknown>, id: string): number | null {
  const v = Number(answers[id]);
  return Number.isInteger(v) && v >= 1 && v <= 5 ? v : null;
}

/** Calificación 0–10 (COURIER_RATING), o null en encuestas que no la tenían. */
export function ratingOf(answers: Record<string, unknown>): number | null {
  const raw = answers[COURIER_RATING.id];
  const v = Number(raw);
  return raw !== undefined && raw !== null && raw !== "" && Number.isInteger(v) && v >= COURIER_RATING.min && v <= COURIER_RATING.max ? v : null;
}

/** La pregunta no aplica: no le asignaron pedidos (o, en encuestas anteriores, eligió «No me tocó»). */
export const isCourierNa = (answers: Record<string, unknown>, id: string) => answers[id] === COURIER_NA;

/** Encuestas de repartidores de una ronda (por omisión, la que está a la vista en el panel). */
export function loadCourier(round = viewRoundId()) {
  const db = getDb();
  const feedback = db
    .prepare(`SELECT id, name, email, phone, device, answers, comment, created_at, updated_at, verdict_scope, verdict_scope_note FROM courier_feedback WHERE ${roundCond("round_id", round)} ORDER BY created_at DESC`)
    .all() as CourierFeedbackRow[];
  const inRound = `feedback_id IN (SELECT id FROM courier_feedback WHERE ${roundCond("round_id", round)})`;
  const issues = db.prepare(`SELECT * FROM courier_issues WHERE ${inRound} ORDER BY created_at`).all() as CourierIssueRow[];
  const attachments = db
    .prepare(`SELECT id, feedback_id, issue_id, original_name, mime, size FROM courier_attachments WHERE ${inRound} ORDER BY created_at`)
    .all() as CourierAttachmentRow[];
  return { feedback, issues, attachments };
}

/** `n` y `avg` solo cuentan caritas 1–5; `naCount` = cuántos se la saltaron (sin pedidos). */
export type CourierQuestionStats = CourierQuestion & { counts: number[]; n: number; naCount: number; avg: number | null };

/** Cuántos eligieron cada opción; `n` = respuestas con opción, `naCount` = se la saltaron (sin pedidos). */
export type CourierChoiceStats = CourierChoice & { counts: number[]; n: number; naCount: number };

/** Etiqueta de la respuesta a una pregunta de opción, o "". */
export function choiceLabel(q: CourierChoice, answers: Record<string, unknown>): string {
  if (isCourierNa(answers, q.id)) return "No aplica";
  return q.options.find((o) => o.value === answers[q.id])?.label ?? "";
}

/** Distribución (1–5) y promedio por pregunta; «no aplica» queda fuera del promedio. */
export function courierStats(feedback: CourierFeedbackRow[]) {
  const answers = feedback.map((f) => parseRec(f.answers));
  // Preguntas de encuestas anteriores: solo si la ronda tiene respuestas suyas
  const legacy = COURIER_LEGACY_QUESTIONS.filter((q) => answers.some((a) => answerOf(a, q.id) !== null || isCourierNa(a, q.id)));
  const questions: CourierQuestionStats[] = [...COURIER_QUESTIONS, ...legacy].map((q) => {
    const vals = answers.map((a) => answerOf(a, q.id)).filter((v): v is number => v !== null);
    const counts = [1, 2, 3, 4, 5].map((v) => vals.filter((x) => x === v).length);
    const naCount = answers.filter((a) => isCourierNa(a, q.id)).length;
    return { ...q, counts, n: vals.length, naCount, avg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null };
  });
  const all = questions.flatMap((q) => q.counts.flatMap((c, i) => Array<number>(c).fill(i + 1)));
  // Calificación 0–10: aparte, no se mezcla con el promedio de caritas
  const ratings = answers.map(ratingOf).filter((v): v is number => v !== null);
  const rating = {
    n: ratings.length,
    avg: ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null,
    counts: Array.from({ length: COURIER_RATING.max - COURIER_RATING.min + 1 }, (_, i) => ratings.filter((x) => x === i + COURIER_RATING.min).length),
  };
  const choices: CourierChoiceStats[] = [COURIER_ORDERS, ...COURIER_CHOICES].map((q) => ({
    ...q,
    counts: q.options.map((o) => answers.filter((a) => a[q.id] === o.value).length),
    naCount: answers.filter((a) => isCourierNa(a, q.id)).length,
    n: answers.filter((a) => q.options.some((o) => o.value === a[q.id])).length,
  }));
  return { responses: feedback.length, questions, choices, avg: all.length ? all.reduce((a, b) => a + b, 0) / all.length : null, rating };
}
