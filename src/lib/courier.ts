/** Encuesta para repartidores: preguntas, caritas y calificación 0–10 (compartido entre cliente y servidor). */

/**
 * Pregunta de caritas 1–5. `faces`: etiqueta de cada opción (1 = peor … 5 = mejor) que responde a lo que
 * se pregunta. `orders`: la pregunta depende de haber tenido un pedido; si el repartidor dice que no le
 * asignaron ninguno (COURIER_ORDERS = "0") se salta y se guarda COURIER_NA (no cuenta en los promedios).
 * Solo estas preguntas entran al promedio de caritas (informativo, no decide el veredicto).
 */
export type CourierQuestion = {
  id: string;
  label: string;
  short: string;
  faces: [string, string, string, string, string];
  orders?: boolean;
  /** @deprecated Encuestas viejas: «No me tocó» por pregunta. Hoy se usa `orders`. */
  na?: boolean;
};

/** Tono de una opción de pregunta de opción (para colorear el panel). */
export type ChoiceTone = "good" | "mid" | "bad" | "neutral";
/** Pregunta de opción: una de varias respuestas con su propia palabra (Sí / No / No me fijé…). */
/** Pregunta que se abre al elegir una respuesta negativa («¿Por qué…?»). Se guarda en `<id>_detalle`. */
export type CourierAsk = { label: string; placeholder: string };
export type CourierChoice = {
  id: string;
  label: string;
  short: string;
  options: { value: string; label: string; tone: ChoiceTone; ask?: CourierAsk }[];
  orders?: boolean;
  /** Opciones en una fila de botones cuadrados (números), en lugar de una lista. */
  grid?: boolean;
};
/** Pregunta abierta y opcional. */
export type CourierText = { id: string; label: string; short: string; placeholder: string; hint?: string };

/** Valor guardado cuando la pregunta no aplica (no le asignaron pedidos). */
export const COURIER_NA = "na";
export const COURIER_NA_LABEL = "No le asignaron pedidos";
/** Respuesta guardada: carita 1–5, calificación 0–10, opción, texto o «no aplica». */
export type CourierAnswer = number | string;

const EASY: CourierQuestion["faces"] = ["Muy difícil", "Difícil", "Regular", "Fácil", "Muy fácil"];

/** Pregunta 1: cuántos pedidos le asignaron. Con "0" se saltan las preguntas marcadas con `orders`. */
export const COURIER_ORDERS: CourierChoice = {
  id: "pedidos",
  label: "¿Cuántos pedidos te asignaron durante la prueba?",
  short: "Pedidos asignados",
  grid: true,
  options: [
    { value: "0", label: "0", tone: "neutral" },
    { value: "1", label: "1", tone: "neutral" },
    { value: "2", label: "2", tone: "neutral" },
    { value: "3", label: "3 o más", tone: "neutral" },
  ],
};
/** Sin pedidos: se saltan las preguntas de pedidos. */
export const noOrders = (answers: Record<string, unknown>) => answers[COURIER_ORDERS.id] === "0";

/**
 * Preguntas de caritas (1–5). Los ids que ya existían no cambian («avisos», «direccion», «facil»,
 * «general»): sus respuestas se comparan entre rondas. «recoger» y «rapidez» son nuevas.
 */
export const COURIER_QUESTIONS: CourierQuestion[] = [
  {
    id: "avisos",
    label: "Cuando te asignaron pedidos, ¿qué tan seguido te llegó el aviso al celular?",
    short: "Aviso de pedido",
    orders: true,
    faces: ["Nunca", "Pocas veces", "A veces", "Casi siempre", "Siempre"],
  },
  {
    id: "recoger",
    label: "¿Qué tan fácil fue llegar al establecimiento para recoger el pedido?",
    short: "Llegar a recoger",
    orders: true,
    faces: EASY,
  },
  {
    id: "direccion",
    label: "¿Qué tan fácil fue ver la dirección del cliente y llegar con el mapa?",
    short: "Dirección y mapa",
    orders: true,
    faces: EASY,
  },
  {
    id: "facil",
    label: "¿Qué tan fácil fue saber qué botón tocar en cada paso (aceptar, recoger, entregar)?",
    short: "Botones claros",
    orders: true,
    faces: EASY,
  },
  {
    id: "rapidez",
    label: "Cuando tocabas algo, ¿qué tan rápido respondía la app?",
    short: "Rapidez",
    faces: ["Muy lenta", "Lenta", "Regular", "Rápida", "Muy rápida"],
  },
  {
    id: "general",
    label: "En general, ¿qué te pareció la app?",
    short: "En general",
    faces: ["Muy mala", "Mala", "Regular", "Buena", "Muy buena"],
  },
];

/**
 * Preguntas de caritas de encuestas anteriores (antes del 7-dic-2026). Ya no se preguntan, pero se
 * muestran en el panel y en la exportación cuando la ronda tiene respuestas suyas.
 */
export const COURIER_LEGACY_QUESTIONS: CourierQuestion[] = [
  {
    id: "entregado",
    label: "Al entregar, ¿qué tan fácil fue poner el código del cliente y marcar «Entregado»? (encuesta anterior)",
    short: "Código y entregado",
    faces: EASY,
  },
  {
    id: "rapida",
    label: "¿La app respondió rápido, sin trabarse ni cerrarse sola? (encuesta anterior)",
    short: "Rápida, sin trabarse",
    faces: ["Muy lenta", "Lenta", "Regular", "Rápida", "Muy rápida"],
  },
];

/** Preguntas de opción (sin la de pedidos). Informativas: no entran al promedio de caritas. */
export const COURIER_CHOICES: CourierChoice[] = [
  {
    id: "entrar",
    label: "¿Pudiste entrar a la app con el correo y la contraseña temporal?",
    short: "Entrar a la app",
    options: [
      { value: "primera", label: "Sí, a la primera", tone: "good" },
      { value: "costo", label: "Sí, pero me costó", tone: "mid", ask: { label: "¿Qué se te complicó?", placeholder: "Ej. La contraseña temporal no funcionaba a la primera." } },
      { value: "no", label: "No pude entrar", tone: "bad", ask: { label: "¿Por qué no pudiste entrar?", placeholder: "Ej. Me decía que el usuario no existe." } },
    ],
  },
  {
    id: "aviso_bloqueado",
    label: "¿El aviso te llegó también con el celular bloqueado o usando otra app?",
    short: "Aviso con celular bloqueado",
    orders: true,
    options: [
      { value: "si", label: "Sí", tone: "good" },
      { value: "no", label: "No", tone: "bad" },
      { value: "nofije", label: "No me fijé", tone: "neutral" },
    ],
  },
  {
    id: "info_aceptar",
    label: "Antes de aceptar, ¿la app te mostró lo que necesitabas para decidir (dónde recoger, dónde entregar, qué tan lejos)?",
    short: "Datos antes de aceptar",
    orders: true,
    options: [
      { value: "todo", label: "Sí, todo", tone: "good" },
      { value: "falto", label: "Faltó algo", tone: "mid", ask: { label: "¿Qué no te mostró?", placeholder: "Ej. La distancia hasta el cliente." } },
      { value: "no", label: "No", tone: "bad", ask: { label: "¿Qué no te mostró?", placeholder: "Ej. No vi la dirección de entrega antes de aceptar." } },
    ],
  },
  {
    id: "codigo",
    label: "Al entregar, ¿el código del cliente funcionó a la primera?",
    short: "Código de entrega",
    orders: true,
    options: [
      { value: "si", label: "Sí", tone: "good" },
      { value: "varias", label: "Tuve que intentarlo varias veces", tone: "mid", ask: { label: "¿Por qué tuviste que intentarlo varias veces?", placeholder: "Ej. Decía que el código era incorrecto aunque lo escribí bien." } },
      { value: "no", label: "No funcionó", tone: "bad", ask: { label: "¿Por qué no funcionó?", placeholder: "Ej. El botón «Entregado» no hacía nada." } },
    ],
  },
  {
    id: "chat",
    label: "¿Usaste el chat para hablar con el cliente?",
    short: "Chat con el cliente",
    orders: true,
    options: [
      { value: "nouse", label: "No lo usé", tone: "neutral" },
      { value: "bien", label: "Sí, funcionó bien", tone: "good" },
      { value: "problemas", label: "Sí, pero tuve problemas", tone: "bad" },
    ],
  },
  {
    id: "trabo",
    label: "¿La app se trabó o se cerró sola?",
    short: "Se trabó o cerró",
    options: [
      { value: "nunca", label: "Nunca", tone: "good" },
      { value: "una", label: "Una vez", tone: "mid", ask: { label: "¿En qué momento se trabó o se cerró?", placeholder: "Ej. Al aceptar un pedido." } },
      { value: "varias", label: "Varias veces", tone: "bad", ask: { label: "¿En qué momentos se trabó o se cerró?", placeholder: "Ej. Al aceptar un pedido y al abrir el mapa." } },
    ],
  },
  {
    id: "bateria",
    label: "¿Notaste que la app gastara mucha batería?",
    short: "Batería",
    options: [
      { value: "no", label: "No", tone: "good" },
      { value: "poco", label: "Un poco", tone: "mid" },
      { value: "mucho", label: "Mucho", tone: "bad" },
      { value: "nofije", label: "No me fijé", tone: "neutral" },
    ],
  },
];

/** Preguntas abiertas y opcionales del final. */
export const COURIER_TEXTS: CourierText[] = [
  {
    id: "dificil",
    label: "¿Qué fue lo más difícil o confuso?",
    short: "Lo más difícil",
    placeholder: "Ej. No encontraba el botón para marcar que ya recogí el pedido.",
    hint: "Las fallas cuéntalas abajo, en «¿Algo falló?».",
  },
  {
    id: "mejoras",
    label: "¿Qué le agregarías o cambiarías a la app?",
    short: "Qué cambiaría",
    placeholder: "Ej. Que el aviso suene más fuerte.",
  },
];

/**
 * Calificación de 0 a 10 al final de la encuesta («¿la recomendarías?»). Se guarda en `answers` con
 * este id, pero NO es parte de COURIER_QUESTIONS: no entra al promedio de caritas ni al veredicto.
 */
export const COURIER_RATING = {
  id: "recomienda",
  label: "Del 0 al 10, ¿qué tanto le recomendarías esta app a otro repartidor?",
  short: "Recomendaría (0–10)",
  low: "Nada",
  high: "Muchísimo",
  min: 0,
  max: 10,
  /** Con 5 o menos se pregunta por qué no la recomendaría (en `recomienda_detalle`). */
  askMax: 5,
  ask: { label: "¿Por qué no la recomendarías?", placeholder: "Ej. Los avisos de pedido no me llegaban." },
} as const;

const CHOICE = (id: string) => COURIER_CHOICES.find((c) => c.id === id)!;
const FACE = (id: string) => COURIER_QUESTIONS.find((q) => q.id === id)!;

/** Una pregunta de la encuesta en el orden en que se muestra (Pregunta 1, 2, …). */
export type CourierItem =
  | { kind: "choice"; q: CourierChoice }
  | { kind: "faces"; q: CourierQuestion }
  | { kind: "rating" }
  | { kind: "text"; q: CourierText };

/**
 * Orden de la encuesta: sigue el recorrido del pedido (entrar → aviso → aceptar → recoger → llevar →
 * entregar → chat) y luego la app en general. Todas obligatorias salvo las abiertas del final.
 */
export const COURIER_FORM: CourierItem[] = [
  { kind: "choice", q: COURIER_ORDERS },
  { kind: "choice", q: CHOICE("entrar") },
  { kind: "faces", q: FACE("avisos") },
  { kind: "choice", q: CHOICE("aviso_bloqueado") },
  { kind: "choice", q: CHOICE("info_aceptar") },
  { kind: "faces", q: FACE("recoger") },
  { kind: "faces", q: FACE("direccion") },
  { kind: "faces", q: FACE("facil") },
  { kind: "choice", q: CHOICE("codigo") },
  { kind: "choice", q: CHOICE("chat") },
  { kind: "faces", q: FACE("rapidez") },
  { kind: "choice", q: CHOICE("trabo") },
  { kind: "choice", q: CHOICE("bateria") },
  { kind: "faces", q: FACE("general") },
  { kind: "rating" },
  { kind: "text", q: COURIER_TEXTS[0] },
  { kind: "text", q: COURIER_TEXTS[1] },
];

/** Id de la respuesta de una pregunta de COURIER_FORM. */
export const itemId = (it: CourierItem) => (it.kind === "rating" ? COURIER_RATING.id : it.q.id);
/** La pregunta se salta cuando no hubo pedidos. */
export const itemNeedsOrders = (it: CourierItem) => it.kind !== "rating" && it.kind !== "text" && !!it.q.orders;
/** Llave donde se guarda el «¿por qué?» de una pregunta. */
export const detailKey = (id: string) => `${id}_detalle`;
/** Preguntas que pueden pedir «¿por qué?». */
const ASKING = [...COURIER_CHOICES.filter((q) => q.options.some((o) => o.ask)).map((q) => q.id), COURIER_RATING.id];

/**
 * «¿Por qué…?» que toca contestar con la respuesta dada (opción negativa o calificación de 5 o menos),
 * o null. Ojo: una pregunta saltada por falta de pedidos guarda "na" y no pide nada.
 */
export function courierAsk(id: string, value: unknown): CourierAsk | null {
  if (id === COURIER_RATING.id) return typeof value === "number" && value <= COURIER_RATING.askMax ? COURIER_RATING.ask : null;
  return COURIER_CHOICES.find((q) => q.id === id)?.options.find((o) => o.value === value)?.ask ?? null;
}

/** Todos los ids que acepta `answers` (con los «¿por qué?»). */
export const COURIER_ANSWER_IDS = new Set([...COURIER_FORM.map(itemId), ...ASKING.map(detailKey)]);
/** Para el panel y el CSV: preguntas con «¿por qué?», en orden. */
export const COURIER_ASKING = ASKING;

/** Valor 1 (peor) a 5 (mejor). El dibujo de cada carita está en src/components/courier/FaceIcon.tsx. */
export const FACES = [
  { value: 1, label: "Muy mal" },
  { value: 2, label: "Mal" },
  { value: 3, label: "Regular" },
  { value: 4, label: "Bien" },
  { value: 5, label: "Muy bien" },
] as const;

/**
 * Código de error (409, `{ error, code }`) cuando la encuesta es de una ronda que ya no está activa:
 * ya no se edita ni se le agregan problemas o fotos.
 */
export const ROUND_CLOSED = "round_closed";
export const ROUND_CLOSED_MESSAGE = "Se abrió una nueva encuesta. Esta ya no se puede cambiar.";

/** Ids que genera el navegador para la encuesta, los problemas y las fotos. */
export const COURIER_ID_RE = /^[A-Za-z0-9-]{8,64}$/;

/** Tipos de foto que acepta la encuesta (subconjunto de imágenes de ALLOWED_MIME). */
export const ALLOWED_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif"];

/** Tipo de una foto por su extensión, para cuando el navegador deja `File.type` vacío (algunos Android y HEIC). */
export function guessPhotoMime(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
    heic: "image/heic",
    heif: "image/heif",
  };
  return map[ext] ?? "";
}
