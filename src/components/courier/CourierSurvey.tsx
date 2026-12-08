"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  ALLOWED_PHOTO_TYPES,
  COURIER_FORM,
  COURIER_RATING,
  courierAsk,
  detailKey,
  FACES,
  guessPhotoMime,
  itemId,
  itemNeedsOrders,
  noOrders,
  ROUND_CLOSED,
  type CourierAnswer,
  type CourierChoice,
  type CourierQuestion,
  type CourierText,
} from "@/lib/courier";
import {
  COURIER_RULES,
  courierAnswersCheck,
  courierCommentError,
  courierEmailError,
  courierIssueError,
  courierNameError,
  courierPhoneError,
  type FieldErrors,
} from "@/lib/validate";
import { compressImage, detectDevice, uid } from "@/components/tester/store";
import { toast, useConfirm } from "@/components/feedback";
import { Confetti, motion, Sparkles, staggerItem, staggerList, useReducedMotion } from "@/components/motion";
import { clearPhotos, deletePhoto, getPhoto, putPhoto } from "./photos";
import { FaceIcon } from "./FaceIcon";
import { HappyCat } from "@/components/HappyCat";
import { Camera, Check, ChevronDown, CircleCheck, Clock, ImageOff, Mic, Plus, Trash2, TriangleAlert, WifiOff } from "lucide-react";

/**
 * Encuesta para repartidores: una sola pantalla, botones grandes y palabras sencillas.
 * El borrador vive en localStorage (y las fotos en IndexedDB) hasta que se envía.
 */

type DraftPhoto = { id: string; name: string; size: number };
type DraftIssue = { id: string; description: string; photo?: DraftPhoto };
type Draft = {
  id: string;
  token: string;
  name: string;
  /** Correo con el que entró a la app (para cruzar sus respuestas con lo que registró el sistema). */
  email: string;
  phone: string;
  answers: Record<string, CourierAnswer>;
  comment: string;
  issues: DraftIssue[];
};
type Sent = { id: string; token: string; name: string; issues: number };
type NewIssue = { id: string; description: string; photo: File | null };

const KEY = "apphouse-repartidor:draft";
const OFFLINE = "No hay internet.";
/** Anillo de foco visible con teclado (no cambia el aspecto al tocar). */
const FOCUS = "focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-600";
/** Cada cuánto se reintenta solo un envío que falló por falta de internet (además del evento «online»). */
const RETRY_MS = 30_000;

function newToken() {
  const a = new Uint8Array(24);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}
const newDraft = (): Draft => ({ id: uid(), token: newToken(), name: "", email: "", phone: "", answers: {}, comment: "", issues: [] });

function loadDraft(): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || "null") as Draft | null;
    // Borradores de antes del 7-dic-2026 no tenían correo
    return d && typeof d.id === "string" && typeof d.token === "string" && Array.isArray(d.issues) ? { ...d, email: d.email ?? "" } : null;
  } catch {
    return null;
  }
}

/** Último error de validación del servidor (`{ error, fields }`), para marcar los campos. */
let lastFields: FieldErrors = {};
/** Código del último error del servidor (`{ error, code }`), p. ej. ROUND_CLOSED. */
let lastCode: string | undefined;

/**
 * Llama al servidor. Devuelve null si salió bien, o el mensaje de error (OFFLINE si no hay red).
 * Si el servidor rechaza datos, sus errores por campo quedan en `lastFields`.
 */
async function api(url: string, init: RequestInit): Promise<string | null> {
  lastFields = {};
  lastCode = undefined;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return OFFLINE;
  try {
    const res = await fetch(url, init);
    if (res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { error?: string; fields?: FieldErrors; code?: string };
    if (data.fields && typeof data.fields === "object") lastFields = data.fields;
    if (typeof data.code === "string") lastCode = data.code;
    return data.error || "No se pudo enviar. Inténtalo de nuevo.";
  } catch {
    return OFFLINE;
  }
}

/**
 * Ids nuevos para la encuesta, sus problemas y sus fotos (las fotos se copian en IndexedDB con su id
 * nuevo). Se usa cuando el servidor dice que la encuesta es de una ronda anterior (ROUND_CLOSED):
 * así se manda otra vez como encuesta nueva, con las mismas respuestas, sin tocar la anterior.
 * Devuelve también el cambio de ids de las fotos (viejo → nuevo).
 */
async function rekeyDraft(d: Draft): Promise<{ draft: Draft; photoIds: Map<string, string> }> {
  const photoIds = new Map<string, string>();
  const issues: DraftIssue[] = [];
  for (const it of d.issues) {
    let photo = it.photo;
    if (photo) {
      const pid = uid();
      const blob = await getPhoto(photo.id);
      if (blob) {
        await putPhoto(pid, blob);
        await deletePhoto(photo.id);
      }
      photoIds.set(photo.id, pid);
      photo = { ...photo, id: pid };
    }
    issues.push({ ...it, id: uid(), photo });
  }
  return { draft: { ...d, id: uid(), token: newToken(), issues }, photoIds };
}

/** Mismas reglas que el servidor (src/lib/validate.ts). */
function validateDraft(d: Draft): FieldErrors {
  const e: FieldErrors = {};
  const name = courierNameError(d.name);
  if (name) e.name = name;
  const email = courierEmailError(d.email);
  if (email) e.email = email;
  const phone = courierPhoneError(d.phone);
  if (phone) e.phone = phone;
  const comment = courierCommentError(d.comment);
  if (comment) e.comment = comment;
  return { ...e, ...courierAnswersCheck(d.answers).errors };
}

/** Número que ve el repartidor («Pregunta N») de cada respuesta. */
const NUMBER = new Map(COURIER_FORM.map((it, i) => [itemId(it), i + 1]));
/** «2», «2 y 4», «2, 4 y 6». */
const joinNums = (ns: number[]) => (ns.length < 2 ? String(ns[0] ?? "") : `${ns.slice(0, -1).join(", ")} y ${ns[ns.length - 1]}`);

/** Enfoca (y muestra) el elemento; para las preguntas, la primera opción. */
function focusField(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  const target = (el.matches("input,textarea,button") ? el : el.querySelector<HTMLElement>("input,textarea,button,[role=radio]")) ?? el;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  (target as HTMLElement).focus({ preventScroll: true });
}

/**
 * Flechas, Inicio y Fin dentro de un grupo de opciones (role="radiogroup"): mueven el foco y eligen,
 * como los botones de opción nativos. `select` recibe la posición de la opción.
 */
function radioKeys(e: KeyboardEvent<HTMLElement>, select: (index: number) => void) {
  const radios = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'));
  const cur = radios.indexOf(document.activeElement as HTMLElement);
  if (cur < 0) return;
  const last = radios.length - 1;
  const moves: Record<string, number> = {
    ArrowRight: cur === last ? 0 : cur + 1,
    ArrowDown: cur === last ? 0 : cur + 1,
    ArrowLeft: cur === 0 ? last : cur - 1,
    ArrowUp: cur === 0 ? last : cur - 1,
    Home: 0,
    End: last,
  };
  const next = moves[e.key];
  if (next === undefined) return;
  e.preventDefault();
  select(next);
  radios[next].focus();
}

/** Contador de caracteres que aparece cerca del límite (cuenta igual que `maxLength`). */
function Counter({ value, max }: { value: string; max: number }) {
  const n = value.length;
  if (n < max * 0.8) return null;
  return (
    <span className={`mt-1 block text-right text-sm ${n > max ? "font-semibold text-rose-700" : "text-slate-500"}`}>
      {n} de {max}
    </span>
  );
}

/** Mientras está montado, llama a `onRetry` al volver la señal y cada RETRY_MS si hay red. */
function RetryWhenOnline({ onRetry }: { onRetry: () => void }) {
  const fire = useEffectEvent(onRetry);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    // Al volver la señal la red tarda un poco en estar lista
    const onOnline = () => {
      clearTimeout(t);
      t = setTimeout(() => fire(), 1500);
    };
    const every = setInterval(() => navigator.onLine && fire(), RETRY_MS);
    window.addEventListener("online", onOnline);
    return () => {
      clearTimeout(t);
      clearInterval(every);
      window.removeEventListener("online", onOnline);
    };
  }, []);
  return null;
}

async function uploadPhoto(feedbackId: string, token: string, issueId: string, photoId: string, file: Blob, name: string) {
  const fd = new FormData();
  fd.append("file", file instanceof File ? file : new File([file], name, { type: file.type }));
  fd.append("issueId", issueId);
  fd.append("photoId", photoId);
  return api(`/api/repartidor/${feedbackId}/photos`, { method: "POST", headers: { "x-courier-token": token }, body: fd });
}

export default function CourierSurvey({ maxUploadMb }: { maxUploadMb: number }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const reduce = useReducedMotion();
  const [restored, setRestored] = useState(false);
  const [device, setDevice] = useState<Record<string, string | number>>({});
  const [editing, setEditing] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<FieldErrors>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [sent, setSent] = useState<Sent | null>(null);
  /** El envío falló por falta de internet: se reintenta solo al volver la señal. */
  const [autoRetry, setAutoRetry] = useState(false);
  /** Fotos del borrador que ya no están en el celular (p. ej. modo privado y se recargó). */
  const [missingPhotos, setMissingPhotos] = useState<Set<string>>(() => new Set());
  const ref = useRef<Draft | null>(null);
  const confirm = useConfirm();

  useEffect(() => {
    const d = loadDraft();
    ref.current = d ?? newDraft();
    // localStorage solo existe en el cliente
    setDraft(ref.current);
    setRestored(Boolean(d && (d.name || Object.keys(d.answers).length || d.issues.length || d.comment)));
    detectDevice().then(setDevice, () => {});
    const withPhoto = ref.current.issues.flatMap((i) => (i.photo ? [i.photo.id] : []));
    if (withPhoto.length)
      void Promise.all(withPhoto.map(async (pid) => ((await getPhoto(pid)) ? null : pid))).then((ids) => {
        const lost = ids.filter((x): x is string => x !== null);
        if (lost.length) setMissingPhotos(new Set(lost));
      });
  }, []);

  const update = useCallback((fn: (d: Draft) => Draft) => {
    if (!ref.current) return;
    const next = fn(ref.current);
    ref.current = next;
    setDraft(next);
    setServerErrors({});
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* modo privado o almacenamiento lleno: el borrador queda solo en pantalla */
    }
  }, []);

  if (!draft) {
    return <main className="flex flex-1 items-center justify-center p-6 text-lg text-slate-500">Cargando…</main>;
  }

  if (sent) {
    return (
      <ThankYou
        sent={sent}
        maxUploadMb={maxUploadMb}
        onIssueSent={() => setSent({ ...sent, issues: sent.issues + 1 })}
        onAgain={async (carry) => {
          const next = newDraft();
          // Problema que no se pudo agregar a la encuesta anterior (ronda cerrada): queda anotado en la nueva
          if (carry) {
            let photo: DraftPhoto | undefined;
            if (carry.photo) {
              photo = { id: uid(), name: carry.photo.name || "captura.jpg", size: carry.photo.size };
              await putPhoto(photo.id, carry.photo);
            }
            next.issues = [{ id: uid(), description: carry.description, photo }];
            try {
              localStorage.setItem(KEY, JSON.stringify(next));
            } catch {
              /* modo privado o almacenamiento lleno: el borrador queda solo en pantalla */
            }
          }
          ref.current = next;
          setDraft(ref.current);
          setSent(null);
          setShowErrors(false);
          window.scrollTo(0, 0);
        }}
      />
    );
  }

  const choose = (qid: string, v: CourierAnswer) => update((d) => ({ ...d, answers: { ...d.answers, [qid]: v } }));

  const errs: FieldErrors = { ...validateDraft(draft), ...serverErrors };
  /** Error visible de un campo: tras intentar enviar, al salir del campo, o si lo marcó el servidor. */
  const shown = (k: string) => (showErrors || touched[k] || k in serverErrors ? errs[k] : undefined);
  const skipOrders = noOrders(draft.answers);
  /** Preguntas sin contestar (número que ve el repartidor), en orden. */
  const missingIds = COURIER_FORM.filter((it) => it.kind !== "text" && errs[`answers.${itemId(it)}`]).map(itemId);
  const missingNums = missingIds.map((id) => NUMBER.get(id)!);
  /** Lo que falta, con el campo al que lleva tocar cada línea. */
  const problems: { text: string; target: string }[] = [];
  if (errs.name) problems.push({ text: errs.name, target: "c-name-input" });
  if (errs.email) problems.push({ text: errs.email, target: "c-email-input" });
  if (errs.phone) problems.push({ text: errs.phone, target: "c-phone-input" });
  if (missingNums.length)
    problems.push({
      text:
        missingNums.length === 1
          ? `Te falta la pregunta ${missingNums[0]}.`
          : missingNums.length <= 6
            ? `Te faltan las preguntas ${joinNums(missingNums)}.`
            : `Te faltan ${missingNums.length} preguntas, empezando por la ${missingNums[0]}.`,
      target: `q-${missingIds[0]}`,
    });
  // «¿Por qué…?» sin contestar bajo una respuesta negativa
  const whyIds = COURIER_FORM.map(itemId).filter((id) => errs[`answers.${detailKey(id)}`]);
  if (whyIds.length)
    problems.push({
      text: `Cuéntanos por qué en ${whyIds.length === 1 ? "la pregunta" : "las preguntas"} ${joinNums(whyIds.map((id) => NUMBER.get(id)!))}.`,
      target: `q-${detailKey(whyIds[0])}-input`,
    });
  for (const it of COURIER_FORM)
    if (it.kind === "text" && errs[`answers.${it.q.id}`])
      problems.push({ text: `Pregunta ${NUMBER.get(it.q.id)}: ${errs[`answers.${it.q.id}`]}`, target: `q-${it.q.id}-input` });
  if (errs.comment) problems.push({ text: errs.comment, target: "c-issues" });
  if (editing && editorDirty)
    problems.push({ text: "Tienes un problema sin agregar. Toca «Agregar a mi encuesta» o «Cancelar».", target: "c-issues" });

  /** Id del primer elemento con error, en el orden de la pantalla (errores que manda el servidor). */
  const firstError = (e: FieldErrors) => {
    if (e.name) return "c-name-input";
    if (e.email) return "c-email-input";
    if (e.phone) return "c-phone-input";
    const it = COURIER_FORM.find((x) => e[`answers.${itemId(x)}`]);
    if (it) return `q-${itemId(it)}`;
    if (e.comment) return "c-issues";
    const issue = Object.keys(e).find((k) => k.startsWith("issues"));
    if (issue || (editing && editorDirty)) return "c-issues";
    return null;
  };

  /** Manda la encuesta y luego cada foto. Se detiene en el primer error (queda en `lastCode`/`lastFields`). */
  const sendDraft = async (d: Draft) => {
    let error = await api("/api/repartidor", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: d.id,
        token: d.token,
        name: d.name,
        email: d.email,
        phone: d.phone,
        device,
        // Sin llaves viejas (borradores de antes) y con «no aplica» en las de pedidos si no hubo pedidos
        answers: courierAnswersCheck(d.answers).clean,
        comment: d.comment,
        issues: d.issues.map((i) => ({ id: i.id, description: i.description })),
      }),
    });
    let lostPhotos = 0;
    for (const it of d.issues) {
      if (error) break;
      if (!it.photo) continue;
      const blob = await getPhoto(it.photo.id);
      // La foto ya no está en el celular (p. ej. modo privado y se recargó): se avisa abajo y al terminar
      if (!blob) {
        lostPhotos++;
        continue;
      }
      error = await uploadPhoto(d.id, d.token, it.id, it.photo.id, blob, it.photo.name);
    }
    return { error, lostPhotos };
  };

  /** `auto`: reintento solo al volver la señal; si ahora falta algo, espera a que la persona toque «Enviar». */
  const send = async (auto = false) => {
    if (auto && (problems.length || sending)) return;
    setShowErrors(true);
    setSendError(null);
    if (problems.length) {
      // La lista de lo que falta aparece justo arriba del botón: la página no se mueve a otro lado
      requestAnimationFrame(() => {
        const box = document.getElementById("c-problems");
        box?.focus({ preventScroll: true });
        box?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
      return;
    }
    let d = ref.current!;
    setSending(true);
    try {
      let { error, lostPhotos } = await sendDraft(d);
      if (error && lastCode === ROUND_CLOSED) {
        // Se abrió una ronda nueva desde que esta encuesta se mandó (a medias): se manda otra vez como
        // encuesta nueva (otro id), con las mismas respuestas, problemas y fotos. La anterior no se toca.
        const { draft: next, photoIds } = await rekeyDraft(ref.current!);
        update(() => next);
        if (photoIds.size) setMissingPhotos((m) => (m.size ? new Set([...m].map((pid) => photoIds.get(pid) ?? pid)) : m));
        d = next;
        ({ error, lostPhotos } = await sendDraft(d));
      }
      if (error) {
        setSendError(error);
        setAutoRetry(error === OFFLINE);
        // Sin internet ya se ven el banner de arriba y el aviso junto al botón: no se suma otro aviso
        if (error === OFFLINE) toast.dismiss("courier-form");
        else toast.error(error, { id: "courier-form", title: "No se pudo enviar" });
        if (Object.keys(lastFields).length) {
          setServerErrors(lastFields);
          const first = firstError(lastFields);
          if (first) requestAnimationFrame(() => focusField(first));
        }
        return;
      }
      try {
        localStorage.removeItem(KEY);
      } catch {
        /* nada */
      }
      await clearPhotos();
      setAutoRetry(false);
      setSent({ id: d.id, token: d.token, name: d.name.trim(), issues: d.issues.length });
      toast.dismiss("courier-form");
      toast.success("Encuesta enviada. ¡Gracias!");
      if (lostPhotos)
        toast.warning(
          lostPhotos === 1
            ? "1 foto no se envió porque ya no estaba en el celular. Puedes mandarla con «Reportar otro problema»."
            : `${lostPhotos} fotos no se enviaron porque ya no estaban en el celular. Puedes mandarlas con «Reportar otro problema».`,
          { title: "Faltó una foto" }
        );
      window.scrollTo(0, 0);
    } finally {
      setSending(false);
    }
  };

  /** Caritas 1–5 de una pregunta: la palabra de cada opción va grande, la carita la acompaña. */
  const renderFaces = (q: CourierQuestion) => {
    const value = draft.answers[q.id];
    return (
      <div
        role="radiogroup"
        aria-labelledby={`q-${q.id}-label`}
        aria-invalid={!!shown(`answers.${q.id}`)}
        aria-describedby={shown(`answers.${q.id}`) ? `q-${q.id}-error` : undefined}
        onKeyDown={(e) => radioKeys(e, (n) => choose(q.id, FACES[n].value))}
        className="mt-3 grid grid-cols-5 gap-1.5"
      >
        {FACES.map((f, fi) => {
          const on = value === f.value;
          const faceLabel = q.faces[fi] ?? f.label;
          const lit = on || typeof value !== "number";
          return (
            <motion.button
              key={f.value}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={faceLabel}
              tabIndex={on || (typeof value !== "number" && fi === 0) ? 0 : -1}
              onClick={() => choose(q.id, f.value)}
              whileHover={reduce ? undefined : { y: -3 }}
              whileTap={reduce ? { opacity: 0.8 } : { scale: 0.9 }}
              animate={on && !reduce ? { scale: [1, 1.1, 1.04] } : { scale: 1 }}
              transition={{ duration: 0.35, ease: "easeOut" }}
              className={`relative flex min-h-[92px] flex-col items-center justify-start rounded-2xl px-0.5 pb-2 pt-2.5 transition-[background-color,box-shadow] duration-200 ${FOCUS} ${
                on ? "bg-brand-50 shadow-sm ring-[3px] ring-brand-600" : "bg-white ring-1 ring-slate-300"
              }`}
            >
              <motion.span
                className="relative inline-flex leading-none"
                aria-hidden
                animate={on ? (reduce ? { opacity: [0.4, 1] } : { y: [0, -10, 0, -4, 0], scale: [1, 1.2, 1, 1.06, 1] }) : undefined}
                transition={{ duration: 0.6, ease: "easeOut" }}
              >
                <FaceIcon value={f.value} colored={lit} className={`h-8 w-8 ${lit ? "" : "text-slate-400"}`} strokeWidth={on ? 2.4 : 1.9} />
                {on && <Sparkles count={8} radius={30} size={10} />}
              </motion.span>
              <span className={`mt-1.5 text-sm leading-tight ${on ? "font-bold text-brand-700" : "font-semibold text-slate-800"}`}>{faceLabel}</span>
            </motion.button>
          );
        })}
      </div>
    );
  };

  /** Pregunta de opción: lista de botones grandes (o fila de números en «¿Cuántos pedidos…?»). */
  const renderChoice = (q: CourierChoice) => {
    const value = draft.answers[q.id];
    return (
      <div
        role="radiogroup"
        aria-labelledby={`q-${q.id}-label`}
        aria-invalid={!!shown(`answers.${q.id}`)}
        aria-describedby={shown(`answers.${q.id}`) ? `q-${q.id}-error` : undefined}
        onKeyDown={(e) => radioKeys(e, (n) => choose(q.id, q.options[n].value))}
        className={q.grid ? "mt-3 grid grid-cols-4 gap-2" : "mt-3 grid gap-2"}
      >
        {q.options.map((o, oi) => {
          const on = value === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on || (!q.options.some((x) => x.value === value) && oi === 0) ? 0 : -1}
              onClick={() => choose(q.id, o.value)}
              data-testid={`q-${q.id}-${o.value}`}
              className={`flex min-h-14 items-center rounded-2xl text-lg transition-colors active:scale-[0.98] ${FOCUS} ${
                q.grid ? "justify-center px-1 text-center font-bold leading-tight" : "gap-3 px-4 py-3 text-left font-semibold leading-snug"
              } ${on ? "bg-brand-50 text-brand-800 ring-[3px] ring-brand-600" : "bg-white text-slate-800 ring-1 ring-slate-300"}`}
            >
              {!q.grid && (
                <span
                  aria-hidden
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${on ? "bg-brand-600 text-white" : "ring-2 ring-slate-300"}`}
                >
                  {on && <Check className="h-4 w-4" strokeWidth={3} />}
                </span>
              )}
              <span className={q.grid && o.label.length > 2 ? "text-base" : ""}>{o.label}</span>
            </button>
          );
        })}
      </div>
    );
  };

  /** Pregunta abierta y opcional. */
  const renderText = (q: CourierText) => {
    const v = typeof draft.answers[q.id] === "string" ? (draft.answers[q.id] as string) : "";
    const bad = shown(`answers.${q.id}`);
    return (
      <>
        <textarea
          id={`q-${q.id}-input`}
          aria-labelledby={`q-${q.id}-label`}
          value={v}
          onChange={(e) => choose(q.id, e.target.value)}
          rows={3}
          placeholder={q.placeholder}
          maxLength={COURIER_RULES.text.max}
          aria-invalid={!!bad}
          className={`mt-3 w-full rounded-2xl border-0 bg-white px-4 py-3 text-lg ring-1 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 ${
            bad ? "ring-2 ring-rose-500" : "ring-slate-300"
          }`}
        />
        <Counter value={v} max={COURIER_RULES.text.max} />
        {q.hint && <p className="mt-1 text-sm font-medium text-slate-600">{q.hint}</p>}
      </>
    );
  };

  /** «¿Por qué…?» que aparece bajo una respuesta negativa (obligatorio mientras se vea). */
  const renderAsk = (id: string) => {
    const ask = courierAsk(id, draft.answers[id]);
    if (!ask) return null;
    const k = detailKey(id);
    const v = typeof draft.answers[k] === "string" ? (draft.answers[k] as string) : "";
    const bad = shown(`answers.${k}`);
    return (
      <motion.label
        className="mt-3 block rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200"
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        data-testid={`q-${k}`}
      >
        <span className="text-base font-semibold text-slate-900">{ask.label}</span>
        <textarea
          id={`q-${k}-input`}
          value={v}
          onChange={(e) => choose(k, e.target.value)}
          onBlur={() => v && setTouched((t) => ({ ...t, [`answers.${k}`]: true }))}
          rows={2}
          required
          placeholder={ask.placeholder}
          maxLength={COURIER_RULES.detail.max}
          aria-invalid={!!bad}
          aria-describedby={bad ? `q-${k}-error` : undefined}
          className={`mt-2 w-full rounded-xl border-0 bg-white px-3 py-2.5 text-lg ring-1 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 ${
            bad ? "ring-2 ring-rose-500" : "ring-slate-300"
          }`}
        />
        {bad && (
          <span id={`q-${k}-error`} className="mt-1 block text-base font-medium text-rose-700">
            {bad}
          </span>
        )}
      </motion.label>
    );
  };

  /** Preguntas que se saltan sin pedidos: «3 a 10». */
  const orderNums = COURIER_FORM.filter(itemNeedsOrders).map((it) => NUMBER.get(itemId(it))!);
  const firstOrderItem = COURIER_FORM.find(itemNeedsOrders);

  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-4 pb-10 pt-5">
      <header className="flex items-center gap-3">
        <Link href="/" aria-label="Inicio" className="shrink-0">
          <Image src="/logo.png" alt="AppHouse" width={56} height={40} />
        </Link>
        <div>
          <h1 className="text-2xl font-bold leading-tight">Encuesta para repartidores</h1>
          <p className="mt-0.5 text-base text-slate-700" data-testid="survey-when">
            Contesta esta encuesta <b>cuando termines la prueba</b>. Te toma unos 3 minutos.
          </p>
        </div>
      </header>
      <TodayGuide />
      {restored && (
        <p className="mt-3 rounded-xl bg-brand-50 px-4 py-2.5 text-sm text-brand-700">Guardamos lo que ya llevabas. Puedes seguir.</p>
      )}

      {/* Datos */}
      <section id="c-name" className="mt-5 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
        <h2 className="text-xl font-bold">Tus datos</h2>
        <label className="mt-3 block">
          <span className="text-lg font-semibold">Tu nombre y apellido</span>
          <input
            id="c-name-input"
            value={draft.name}
            onChange={(e) => update((d) => ({ ...d, name: e.target.value }))}
            onBlur={() => draft.name && setTouched((t) => ({ ...t, name: true }))}
            autoComplete="name"
            enterKeyHint="next"
            placeholder="Ej. Juan Pérez"
            maxLength={COURIER_RULES.name.max}
            required
            aria-invalid={!!shown("name")}
            aria-describedby={shown("name") ? "c-name-error" : undefined}
            className={`mt-2 w-full rounded-2xl border-0 bg-white px-4 py-4 text-lg ring-1 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 ${
              shown("name") ? "ring-2 ring-rose-500" : "ring-slate-300"
            }`}
          />
          {shown("name") && (
            <span id="c-name-error" className="mt-1 block text-base font-medium text-rose-700">
              {shown("name")}
            </span>
          )}
        </label>
        <label className="mt-4 block">
          <span className="text-lg font-semibold">Correo con el que entraste a la app</span>
          <input
            id="c-email-input"
            value={draft.email}
            onChange={(e) => update((d) => ({ ...d, email: e.target.value }))}
            onBlur={() => draft.email && setTouched((t) => ({ ...t, email: true }))}
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="next"
            placeholder="Ej. juan@correo.com"
            maxLength={200}
            required
            aria-invalid={!!shown("email")}
            aria-describedby={shown("email") ? "c-email-error" : "c-email-help"}
            className={`mt-2 w-full rounded-2xl border-0 bg-white px-4 py-4 text-lg ring-1 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 ${
              shown("email") ? "ring-2 ring-rose-500" : "ring-slate-300"
            }`}
          />
          {shown("email") ? (
            <span id="c-email-error" className="mt-1 block text-base font-medium text-rose-700">
              {shown("email")}
            </span>
          ) : (
            <span id="c-email-help" className="mt-1 block text-sm text-slate-600">
              Es el correo al que te llegó tu usuario. Así unimos tus respuestas con lo que hiciste en la prueba.
            </span>
          )}
        </label>
        <label className="mt-4 block">
          <span className="text-lg font-semibold">
            Tu teléfono
          </span>
          <input
            id="c-phone-input"
            value={draft.phone}
            onChange={(e) => update((d) => ({ ...d, phone: e.target.value }))}
            onBlur={() => draft.phone && setTouched((t) => ({ ...t, phone: true }))}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="Ej. 55 1234 5678"
            maxLength={20}
            required
            aria-invalid={!!shown("phone")}
            aria-describedby={shown("phone") ? "c-phone-error" : "c-phone-help"}
            className={`mt-2 w-full rounded-2xl border-0 bg-white px-4 py-4 text-lg ring-1 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 ${
              shown("phone") ? "ring-2 ring-rose-500" : "ring-slate-300"
            }`}
          />
          {shown("phone") ? (
            <span id="c-phone-error" className="mt-1 block text-base font-medium text-rose-700">
              {shown("phone")}
            </span>
          ) : (
            <span id="c-phone-help" className="mt-1 block text-sm text-slate-600">
              Solo te llamaremos si es necesario, por ejemplo para revisar una falla que reportaste.
            </span>
          )}
        </label>
        {device.os && (
          <p className="mt-3 text-sm text-slate-600" data-testid="device">
            Estás contestando desde: {deviceName(device)}.
          </p>
        )}
      </section>

      {/* Preguntas */}
      <div className="mt-7 px-1">
        <h2 className="text-xl font-bold">¿Cómo te fue en la prueba?</h2>
        <p className="mt-1 text-base text-slate-700">Toca la opción que mejor describa tu experiencia en cada pregunta.</p>
      </div>
      <motion.div {...staggerList()} className="mt-3 space-y-4">
        {COURIER_FORM.map((it) => {
          const id = itemId(it);
          const n = NUMBER.get(id)!;
          if (skipOrders && itemNeedsOrders(it)) {
            if (it !== firstOrderItem) return null;
            return (
              <motion.p
                key="skip-orders"
                {...staggerItem(reduce)}
                data-testid="skip-orders"
                className="rounded-2xl bg-slate-100 px-4 py-3 text-base text-slate-700"
              >
                Como no te asignaron pedidos, te saltas las preguntas {orderNums[0]} a {orderNums[orderNums.length - 1]}.
              </motion.p>
            );
          }
          const bad = !!shown(`answers.${id}`);
          const optional = it.kind === "text";
          return (
            <motion.section
              key={id}
              {...staggerItem(reduce)}
              id={`q-${id}`}
              data-testid={`q-${id}`}
              tabIndex={-1}
              className={`rounded-3xl bg-white p-4 shadow-sm ring-1 focus:outline-none ${bad ? "ring-2 ring-rose-500" : "ring-slate-200"}`}
            >
              <p className="text-sm font-bold uppercase tracking-wide text-brand-700">
                Pregunta {n}
                {optional && <span className="font-medium normal-case tracking-normal text-slate-500"> · opcional</span>}
              </p>
              <h3 id={`q-${id}-label`} className="mt-0.5 text-lg font-semibold leading-snug">
                {it.kind === "rating" ? COURIER_RATING.label : it.q.label}
              </h3>
              {it.kind === "faces"
                ? renderFaces(it.q)
                : it.kind === "choice"
                  ? renderChoice(it.q)
                  : it.kind === "text"
                    ? renderText(it.q)
                    : (
                      <RatingInput
                        value={typeof draft.answers[id] === "number" ? (draft.answers[id] as number) : undefined}
                        bad={bad}
                        onChoose={(v) => choose(id, v)}
                      />
                    )}
              {renderAsk(id)}
              {it.kind === "choice" && it.q.id === "pedidos" && (
                <p className="mt-2 text-sm text-slate-600">Cuenta también los que no pudiste terminar.</p>
              )}
              {bad && (
                <p id={`q-${id}-error`} className="mt-2 text-base font-medium text-rose-700">
                  {shown(`answers.${id}`)}
                </p>
              )}
            </motion.section>
          );
        })}
      </motion.div>

      {/* ¿Algo falló? (al final, antes de enviar) */}
      <section id="c-issues" className="mt-5 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200" data-testid="issues">
        <h2 className="text-xl font-bold">¿Algo falló?</h2>
        <p className="mt-1 text-base text-slate-600">Si algo no funcionó, cuéntanos. Si no, sáltate esta parte.</p>

        {draft.issues.length > 0 && (
          <ul className="mt-4 space-y-3">
            {draft.issues.map((it, i) => (
              <li key={it.id} className="flex gap-3 rounded-2xl bg-amber-50 p-3 ring-1 ring-amber-200" data-testid="saved-issue">
                {it.photo && <PhotoThumb id={it.photo.id} missing={missingPhotos.has(it.photo.id)} />}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-amber-900">Problema {i + 1}</div>
                  <p className="whitespace-pre-wrap break-words text-base text-slate-800">{it.description}</p>
                  <p className="mt-1 flex items-start gap-1.5 text-sm font-medium text-amber-900" data-testid="issue-pending">
                    <Clock aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /> Falta enviar: se manda cuando toques «Enviar encuesta».
                  </p>
                  {it.photo && missingPhotos.has(it.photo.id) && (
                    <p className="mt-1 flex items-start gap-1.5 text-sm font-medium text-rose-800" data-testid="photo-missing">
                      <TriangleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                      La foto ya no está en este celular. El problema se enviará sin foto; si quieres mandarla, borra este problema y agrégalo
                      otra vez con la foto.
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      const yes = await confirm({
                        title: "¿Borrar este problema?",
                        message: it.photo ? "También se borra su foto. No se puede deshacer." : "No se puede deshacer.",
                        confirmLabel: "Sí, borrar",
                        cancelLabel: "Cancelar",
                        tone: "danger",
                      });
                      if (!yes) return;
                      if (it.photo) void deletePhoto(it.photo.id);
                      update((d) => ({ ...d, issues: d.issues.filter((x) => x.id !== it.id) }));
                      toast.success("Problema borrado");
                    }}
                    className={`mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 py-2 text-base font-semibold text-rose-700 ring-1 ring-rose-200 active:bg-rose-50 ${FOCUS}`}
                  >
                    <Trash2 aria-hidden className="h-5 w-5" /> Borrar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {editing ? (
          <IssueEditor
            maxUploadMb={maxUploadMb}
            saveLabel="Agregar a mi encuesta"
            saveNote="Se envía junto con tu encuesta cuando toques «Enviar encuesta»."
            onDirty={setEditorDirty}
            onCancel={() => {
              setEditing(false);
              setEditorDirty(false);
            }}
            onSave={async (it) => {
              let photo: DraftPhoto | undefined;
              if (it.photo) {
                photo = { id: uid(), name: it.photo.name || "captura.jpg", size: it.photo.size };
                await putPhoto(photo.id, it.photo);
              }
              update((d) => ({ ...d, issues: [...d.issues, { id: it.id, description: it.description, photo }] }));
              setEditing(false);
              setEditorDirty(false);
              toast.success("Problema agregado. No olvides tocar «Enviar encuesta» al final.");
              return null;
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className={`mt-4 flex min-h-16 w-full items-center justify-center gap-2 rounded-2xl bg-amber-100 px-4 text-lg font-bold text-amber-900 ring-1 ring-amber-300 active:scale-[0.98] ${FOCUS}`}
          >
            <Plus aria-hidden className="h-6 w-6" strokeWidth={2.6} /> {draft.issues.length ? "Agregar otro problema" : "Agregar problema"}
          </button>
        )}
      </section>

      {/* Enviar */}
      <div className="mt-6">
        {showErrors && problems.length > 0 && (
          <div
            id="c-problems"
            role="alert"
            tabIndex={-1}
            data-testid="problems"
            className="mb-3 scroll-mb-28 rounded-2xl bg-rose-50 p-4 text-base text-rose-800 ring-1 ring-rose-200 focus:outline-none"
          >
            <p className="font-bold">Antes de enviar, falta esto:</p>
            <ul className="mt-1 space-y-1">
              {problems.map((p) => (
                <li key={p.text}>
                  <button type="button" onClick={() => focusField(p.target)} className={`text-left underline decoration-rose-300 underline-offset-2 ${FOCUS}`}>
                    • {p.text}
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-sm text-rose-700">Toca cada línea para ir a ella.</p>
          </div>
        )}
        {sendError && (
          <div role="alert" className="mb-3 rounded-2xl bg-rose-50 p-4 text-base text-rose-800 ring-1 ring-rose-200" data-testid="send-error">
            {sendError === OFFLINE ? (
              <>
                <p className="flex items-center gap-2 font-bold">
                  <WifiOff aria-hidden className="h-5 w-5" /> No hay internet.
                </p>
                <p className="mt-1">
                  Tus respuestas siguen guardadas en este celular. Se mandan solas cuando vuelva la señal: deja esta página abierta. También
                  puedes tocar «Intentar de nuevo».
                </p>
              </>
            ) : (
              <p>{sendError}</p>
            )}
          </div>
        )}
        {autoRetry && !sending && <RetryWhenOnline onRetry={() => void send(true)} />}
        <motion.button
          type="button"
          onClick={() => void send()}
          disabled={sending}
          whileHover={reduce || sending ? undefined : { y: -2 }}
          whileTap={reduce || sending ? { opacity: 0.85 } : { scale: 0.96 }}
          className={`flex min-h-[68px] w-full items-center justify-center rounded-2xl bg-emerald-600 px-4 text-xl font-bold text-white shadow-md disabled:opacity-60 ${FOCUS} ${
            !sending && problems.length === 0 ? "attn attn-success" : ""
          }`}
        >
          {sending ? "Enviando…" : sendError ? "Intentar de nuevo" : "Enviar encuesta"}
        </motion.button>
      </div>
    </main>
  );
}

/**
 * Calificación de 0 a 10 (COURIER_RATING): dos filas de números grandes para que se toquen fácil en celular.
 * Es aparte de las caritas: no entra al promedio de satisfacción ni al veredicto.
 */
function RatingInput({ value, bad, onChoose }: { value: number | undefined; bad: boolean; onChoose: (n: number) => void }) {
  const nums = Array.from({ length: COURIER_RATING.max - COURIER_RATING.min + 1 }, (_, i) => i + COURIER_RATING.min);
  const id = COURIER_RATING.id;
  return (
    <>
      <div
        role="radiogroup"
        aria-labelledby={`q-${id}-label`}
        aria-invalid={bad}
        aria-describedby={bad ? `q-${id}-error` : `q-${id}-scale`}
        onKeyDown={(e) => radioKeys(e, (i) => onChoose(nums[i]))}
        className="mt-3 grid grid-cols-6 gap-1.5"
      >
        {nums.map((n, i) => {
          const on = value === n;
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={`${n} de 10`}
              tabIndex={on || (value === undefined && i === 0) ? 0 : -1}
              onClick={() => onChoose(n)}
              data-testid={`rating-${n}`}
              className={`min-h-14 rounded-2xl text-xl font-bold transition-colors ${FOCUS} ${
                on ? "bg-brand-600 text-white ring-[3px] ring-brand-600" : "bg-white text-slate-800 ring-1 ring-slate-300 active:bg-brand-50"
              }`}
            >
              {n}
            </button>
          );
        })}
      </div>
      <p id={`q-${id}-scale`} className="mt-2 flex justify-between text-sm text-slate-600">
        <span>0 = {COURIER_RATING.low}</span>
        <span>10 = {COURIER_RATING.high}</span>
      </p>
    </>
  );
}

/** Nombre sencillo del celular desde el que se contesta (sin versiones). */
function deviceName(d: Record<string, string | number>): string {
  const os = String(d.os ?? "");
  if (d.model) return String(d.model);
  if (/^iOS|^iPadOS/.test(os)) return /^iPad/.test(os) ? "iPad" : "iPhone";
  if (/^Android/.test(os)) return "un celular Android";
  return "una computadora";
}

/** Pasos de la prueba con la app (no de la encuesta): una acción por paso, botones de la app en negritas. */
const TODAY_STEPS: { text: ReactNode; sub?: ReactNode[] }[] = [
  {
    text: (
      <>
        Revisa tu correo. Te llegará un mensaje de <b>AppHouse</b> con tu usuario y una contraseña temporal. Si no lo ves en tu bandeja de
        entrada, búscalo en la carpeta <b>Spam</b> o <b>Correo no deseado</b>.
      </>
    ),
  },
  { text: <>Abre la app de repartidor de AppHouse en tu celular.</> },
  { text: <>Escribe el usuario y la contraseña temporal que te llegaron en el correo.</> },
  { text: <>La app te pedirá crear una contraseña nueva. Créala y guárdala.</> },
  {
    text: (
      <>
        Toca el botón <b>«Disponible»</b> y no lo apagues. Te avisaremos cuando la prueba termine.
      </>
    ),
  },
  {
    text: <>Cuando te llegue un pedido:</>,
    sub: [
      <>Acepta el pedido.</>,
      <>Ve al establecimiento, recoge el pedido y márcalo como recogido en la app.</>,
      <>Lleva el pedido al cliente. Mientras lo llevas, si el cliente te escribe por el chat de la app, contéstale.</>,
      <>
        Al entregarlo, escribe el código que te da el cliente y toca <b>«Entregado»</b>.
      </>,
    ],
  },
  {
    text: <>Si algo falla en la app, toma captura de pantalla en ese momento:</>,
    sub: [
      <>
        <b>Android:</b> bajar volumen + encendido, al mismo tiempo.
      </>,
      <>
        <b>iPhone:</b> subir volumen + botón lateral, al mismo tiempo.
      </>,
    ],
  },
  { text: <>Al terminar, regresa a esta página y contesta la encuesta.</> },
];

/**
 * «Pasos de la prueba de hoy», arriba de la encuesta: la línea principal (primero la prueba, luego la
 * encuesta) siempre se ve; los pasos van detrás de «Ver los pasos de la prueba» para no confundirlos
 * con las preguntas.
 */
function TodayGuide() {
  return (
    <details className="group mt-5 rounded-3xl bg-white shadow-sm ring-1 ring-slate-200" data-testid="today-guide">
      <summary
        className={`flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 rounded-3xl px-5 py-4 [&::-webkit-details-marker]:hidden ${FOCUS}`}
      >
        <span>
          <span className="block text-xl font-bold">Pasos de la prueba de hoy</span>
          <span className="mt-1 block text-base leading-snug text-slate-700">
            Primero haz la prueba con la app. Al terminar, regresa a esta página y contesta la encuesta.
          </span>
          <span className="mt-2 inline-block text-base font-semibold text-brand-700 group-open:hidden">Ver los pasos de la prueba</span>
          <span className="mt-2 hidden text-base font-semibold text-brand-700 group-open:inline-block">Ocultar los pasos</span>
        </span>
        <ChevronDown aria-hidden className="h-7 w-7 shrink-0 text-slate-500 transition-transform group-open:rotate-180" />
      </summary>
      <ol className="space-y-4 px-5 pb-5 pt-1">
        {TODAY_STEPS.map((t, i) => (
          <li key={i} className="flex gap-3">
            <span
              aria-hidden
              className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-2xl bg-brand-500 leading-none text-white"
            >
              <span className="text-[10px] font-semibold uppercase">Paso</span>
              <span className="text-lg font-bold">{i + 1}</span>
            </span>
            <div className="pt-1 text-lg leading-snug text-slate-800">
              <span className="sr-only">Paso {i + 1}: </span>
              {t.text}
              {t.sub && (
                <ul className="mt-2 list-disc space-y-1.5 pl-5 text-base">
                  {t.sub.map((x, j) => (
                    <li key={j}>{x}</li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        ))}
      </ol>
    </details>
  );
}

/** Miniatura de una foto guardada en el celular (IndexedDB). */
function PhotoThumb({ id, missing }: { id: string; missing?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  /** El navegador no puede mostrar la foto (p. ej. HEIC fuera de Safari): igual se envía. */
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    let u: string | null = null;
    let alive = true;
    void getPhoto(id).then((b) => {
      if (!alive || !b) return;
      u = URL.createObjectURL(b);
      setUrl(u);
    });
    return () => {
      alive = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [id]);
  return (
    <div className="h-20 w-16 shrink-0 overflow-hidden rounded-xl bg-white ring-1 ring-amber-200">
      {missing ? (
        <span className="flex h-full items-center justify-center text-rose-700" role="img" aria-label="Foto no disponible">
          <ImageOff aria-hidden className="h-7 w-7" />
        </span>
      ) : url && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="Foto de la pantalla" className="h-full w-full object-cover" onError={() => setBroken(true)} />
      ) : (
        <span className="flex h-full items-center justify-center text-slate-500" role="img" aria-label="Con foto">
          <Camera aria-hidden className="h-7 w-7" />
        </span>
      )}
    </div>
  );
}

/** Formulario de un problema: qué pasó + foto de la pantalla (opcional). */
function IssueEditor({
  maxUploadMb,
  onSave,
  onCancel,
  onDirty,
  saveLabel,
  saveNote,
}: {
  maxUploadMb: number;
  /** Nota bajo los botones (p. ej. que el problema se manda con la encuesta). */
  saveNote?: string;
  onSave: (it: NewIssue) => Promise<string | null>;
  onCancel: () => void;
  onDirty?: (dirty: boolean) => void;
  saveLabel: string;
}) {
  const [id] = useState(uid);
  const [description, setDescription] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** El error es del texto (marca el campo como inválido). */
  const [descError, setDescError] = useState(false);
  const [busy, setBusy] = useState(false);
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  /** Vista previa que el navegador no sabe mostrar (HEIC fuera de Safari). */
  const [brokenPreview, setBrokenPreview] = useState<string | null>(null);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
  const inputRef = useRef<HTMLInputElement>(null);

  const pick = async (picked: File | undefined) => {
    if (inputRef.current) inputRef.current.value = "";
    if (!picked) return;
    setError(null);
    setDescError(false);
    // Algunos celulares no dicen el tipo de la foto: se deduce por la extensión
    const type = picked.type || guessPhotoMime(picked.name);
    const f = type === picked.type ? picked : new File([picked], picked.name, { type, lastModified: picked.lastModified });
    if (!ALLOWED_PHOTO_TYPES.includes(type)) {
      setError("Ese archivo no es una foto. Elige una foto de la pantalla.");
      toast.error("Ese archivo no es una foto. Elige una foto de la pantalla.", { id: "courier-issue" });
      return;
    }
    setBusy(true);
    const c = await compressImage(f);
    setBusy(false);
    if (c.size > maxUploadMb * 1024 * 1024) {
      setError(`La foto es muy pesada (más de ${maxUploadMb} MB). Elige otra.`);
      toast.error(`La foto es muy pesada (más de ${maxUploadMb} MB). Elige otra.`, { id: "courier-issue" });
      return;
    }
    setPhoto(c);
    onDirty?.(true);
  };

  const textRef = useRef<HTMLTextAreaElement>(null);
  const save = async () => {
    const invalidText = courierIssueError(description);
    if (invalidText) {
      setError(invalidText);
      toast.error(invalidText, { id: "courier-issue" });
      setDescError(true);
      textRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const e = await onSave({ id, description: description.trim(), photo });
    setBusy(false);
    if (e) {
      setError(e === OFFLINE ? "No hay internet. Conéctate y toca «" + saveLabel + "» otra vez." : e);
      toast.error(e === OFFLINE ? "No hay internet. Conéctate e inténtalo otra vez." : e, { id: "courier-issue", title: "No se pudo guardar" });
      if (lastFields.description) {
        setDescError(true);
        textRef.current?.focus();
      }
    }
  };

  return (
    <div className="animate-pop mt-4 rounded-2xl bg-slate-50 p-4 ring-2 ring-amber-300" data-testid="issue-editor">
      <label className="block">
        <span className="text-lg font-semibold">¿Qué pasó?</span>
        <span id={`${id}-help`} className="mt-0.5 block text-base text-slate-700">
          Cuéntanos en qué parte estabas, qué tocaste y qué pasó.
        </span>
        <textarea
          ref={textRef}
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            if (descError && !courierIssueError(e.target.value)) {
              setDescError(false);
              setError(null);
            }
            onDirty?.(Boolean(e.target.value.trim()) || Boolean(photo));
          }}
          rows={3}
          autoFocus
          required
          maxLength={COURIER_RULES.issue.max}
          placeholder="Ej. Toqué «Aceptar» y la pantalla se quedó en blanco."
          aria-invalid={descError}
          aria-describedby={descError && error ? `${id}-error` : `${id}-help`}
          className={`mt-2 w-full rounded-2xl border-0 bg-white px-4 py-3 text-lg ring-1 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 ${
            descError ? "ring-2 ring-rose-500" : "ring-slate-300"
          }`}
        />
        <Counter value={description} max={COURIER_RULES.issue.max} />
      </label>
      <p className="flex items-start gap-1.5 text-sm text-slate-500">
        <Mic aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /> Puedes usar el micrófono del teclado para dictar.
      </p>

      <div className="mt-4">
        {photo && preview ? (
          <div className="flex items-center gap-3">
            {brokenPreview === preview ? (
              <span
                role="img"
                aria-label="Foto adjunta (este celular no puede mostrarla, pero sí se envía)"
                className="flex h-28 w-20 flex-col items-center justify-center rounded-xl bg-slate-100 text-center text-xs text-slate-600 ring-1 ring-slate-300"
              >
                <Camera aria-hidden className="mb-1 h-8 w-8" />
                Foto adjunta
              </span>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={preview}
                alt="Foto de la pantalla"
                className="h-28 w-20 rounded-xl object-cover ring-1 ring-slate-300"
                onError={() => setBrokenPreview(preview)}
              />
            )}
            <div className="flex flex-col gap-2">
              <span className="inline-flex items-center gap-1.5 text-base font-medium text-emerald-700">
                <CircleCheck aria-hidden className="h-5 w-5" /> Foto lista
              </span>
              <button
                type="button"
                onClick={() => {
                  setPhoto(null);
                  onDirty?.(Boolean(description.trim()));
                }}
                className={`min-h-11 rounded-xl px-3 py-2 text-base font-semibold text-rose-700 ring-1 ring-rose-200 active:bg-rose-50 ${FOCUS}`}
              >
                Quitar foto
              </button>
            </div>
          </div>
        ) : (
          <label className="flex min-h-16 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-white px-4 text-lg font-bold text-brand-700 ring-2 ring-brand-500 active:scale-[0.98] has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-600">
            <Camera aria-hidden className="h-6 w-6 shrink-0" />
            <span className="py-2 text-left leading-tight">
              Agregar captura de pantalla <span className="font-semibold whitespace-nowrap">(opcional)</span>
            </span>
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              className="sr-only"
              data-testid="photo-input"
              onChange={(e) => void pick(e.target.files?.[0])}
            />
          </label>
        )}
        {!photo && <p className="mt-2 text-sm text-slate-600">Elígela de tu galería.</p>}
      </div>

      {error && (
        <p id={`${id}-error`} role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-base font-medium text-rose-800 ring-1 ring-rose-200">
          {error}
        </p>
      )}

      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className={`min-h-14 flex-1 rounded-2xl bg-white px-3 text-lg font-semibold text-slate-700 ring-1 ring-slate-300 active:scale-[0.98] ${FOCUS}`}
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className={`min-h-14 flex-[2] rounded-2xl bg-brand-500 px-3 text-lg font-bold text-white active:scale-[0.98] disabled:opacity-60 ${FOCUS}`}
        >
          {busy ? "Un momento…" : saveLabel}
        </button>
      </div>
      {saveNote && <p className="mt-2 text-center text-sm font-medium text-slate-700">{saveNote}</p>}
    </div>
  );
}

/** Pantalla final: gracias + reportar otro problema (se manda directo al servidor). */
function ThankYou({
  sent,
  maxUploadMb,
  onIssueSent,
  onAgain,
}: {
  sent: Sent;
  maxUploadMb: number;
  onIssueSent: () => void;
  /** Empieza otra encuesta; `carry`: problema que se lleva a la encuesta nueva. */
  onAgain: (carry?: NewIssue) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [lastOk, setLastOk] = useState(false);
  /** Se abrió una ronda nueva: esta encuesta ya no acepta problemas. Guarda el que se intentó mandar. */
  const [roundClosed, setRoundClosed] = useState<NewIssue | null>(null);
  const reduce = useReducedMotion();
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-4 pb-10 pt-10">
      <Confetti count={44} />
      <div className="animate-pop rounded-3xl bg-white p-6 text-center shadow-sm ring-1 ring-slate-200" data-testid="thanks">
        <motion.div
          className="relative inline-block"
          initial={reduce ? { opacity: 0 } : { scale: 0.2, rotate: -20, opacity: 0 }}
          animate={reduce ? { opacity: 1 } : { scale: [0.2, 1.15, 1], rotate: [-20, 8, 0], opacity: 1 }}
          transition={{ duration: 0.6, ease: "easeOut" }}
        >
          <HappyCat size={150} />
          <Sparkles count={12} radius={84} size={15} delay={0.2} />
        </motion.div>
        <h1 className="mt-3 text-3xl font-bold">¡Gracias, {sent.name.split(/\s+/)[0]}!</h1>
        <p className="mt-2 text-lg text-slate-700">Tus respuestas se enviaron. Nos ayudan a mejorar la app.</p>
        {sent.issues > 0 && (
          <p className="mt-2 text-base text-slate-600">
            Problemas enviados: <b>{sent.issues}</b>
          </p>
        )}
        {lastOk && (
          <p className="mt-3 flex items-center justify-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-base font-medium text-emerald-800">
            <CircleCheck aria-hidden className="h-5 w-5" /> Problema enviado. ¡Gracias!
          </p>
        )}
      </div>

      {editing ? (
        <div className="mt-5 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
          <h2 className="text-xl font-bold">Reportar otro problema</h2>
          <IssueEditor
            maxUploadMb={maxUploadMb}
            saveLabel="Enviar problema"
            onCancel={() => setEditing(false)}
            onSave={async (it) => {
              let error = await api(`/api/repartidor/${sent.id}/issues`, {
                method: "POST",
                headers: { "content-type": "application/json", "x-courier-token": sent.token },
                body: JSON.stringify({ id: it.id, description: it.description }),
              });
              // El id de la foto se deriva del problema: si se reintenta no se duplica
              if (!error && it.photo) error = await uploadPhoto(sent.id, sent.token, it.id, `${it.id}-f`, it.photo, it.photo.name);
              if (error && lastCode === ROUND_CLOSED) {
                // Se abrió una encuesta nueva: el problema va en la nueva, no en esta
                setEditing(false);
                setRoundClosed(it);
                return null;
              }
              if (error) return error;
              setEditing(false);
              setLastOk(true);
              onIssueSent();
              toast.success("Problema enviado");
              return null;
            }}
          />
        </div>
      ) : roundClosed ? (
        <div role="alert" className="mt-5 rounded-3xl bg-amber-50 p-5 ring-1 ring-amber-300" data-testid="round-closed">
          <p className="text-lg font-bold text-amber-900">Se abrió una nueva encuesta.</p>
          <p className="mt-1 text-base text-slate-800">
            Contesta la encuesta de nuevo para reportar este problema. Ya lo dejamos anotado en la encuesta nueva.
          </p>
          <button
            type="button"
            onClick={() => onAgain(roundClosed)}
            className={`mt-4 flex min-h-16 w-full items-center justify-center rounded-2xl bg-brand-500 px-4 text-lg font-bold text-white active:scale-[0.98] ${FOCUS}`}
          >
            Contestar la encuesta nueva
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setLastOk(false);
            setEditing(true);
          }}
          className={`mt-5 flex min-h-16 w-full items-center justify-center gap-2 rounded-2xl bg-amber-100 px-4 text-lg font-bold text-amber-900 ring-1 ring-amber-300 active:scale-[0.98] ${FOCUS}`}
        >
          <TriangleAlert aria-hidden className="h-6 w-6" /> Reportar otro problema
        </button>
      )}

      <div className="mt-4 grid gap-3">
        <button
          type="button"
          onClick={() => onAgain()}
          className={`min-h-14 rounded-2xl bg-white px-4 text-lg font-semibold text-slate-700 ring-1 ring-slate-300 active:scale-[0.98] ${FOCUS}`}
        >
          Llenar otra encuesta
        </button>
        <Link href="/" className="py-2 text-center text-base font-medium text-brand-600">
          Volver al inicio
        </Link>
      </div>
    </main>
  );
}
