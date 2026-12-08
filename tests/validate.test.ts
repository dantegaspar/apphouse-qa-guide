import { describe, expect, it } from "vitest";
import { courierAnswerError, courierAnswersCheck, courierRatingError, emailError, fieldDefError, parseOrders, surveyAnswerError, textError } from "@/lib/validate";
import type { FieldDef, SurveyQuestion } from "@/lib/types";

describe("datos del tester", () => {
  it("nombre: obligatorio, con mínimo y máximo de letras", () => {
    const opts = { min: 2, max: 10, required: true, label: "tu nombre" };
    expect(textError("", opts)).toBe("Escribe tu nombre.");
    expect(textError(" A ", opts)).toMatch(/al menos 2 letras/);
    expect(textError("Ana", opts)).toBeNull();
    expect(textError("Nombre muy largo", opts)).toMatch(/máximo 10 caracteres/);
  });

  it("correo: acepta nombre@dominio y rechaza lo demás", () => {
    expect(emailError("ana@example.com", { required: true })).toBeNull();
    expect(emailError("ana@", { required: true })).toMatch(/nombre@correo\.com/);
    expect(emailError("", { required: true })).toBe("Escribe tu correo.");
    expect(emailError("")).toBeNull();
  });
});

describe("hoja de pedidos", () => {
  const def = { id: "orderSheet", label: "Hoja de pedidos", type: "orders", required: true } as FieldDef;

  it("acepta un arreglo o el JSON de un arreglo", () => {
    expect(parseOrders([{ folio: "1" }])).toHaveLength(1);
    expect(parseOrders('[{"folio":"1"}]')).toHaveLength(1);
    expect(parseOrders("no es json")).toBeNull();
    expect(parseOrders('{"folio":"1"}')).toBeNull();
  });

  it("exige al menos un pedido con folio y estados de la lista", () => {
    expect(fieldDefError(def, [{ folio: "#261126-0001", status: "Entregado" }])).toBeNull();
    expect(fieldDefError(def, [{ folio: "", status: "Entregado" }])).toMatch(/al menos un pedido con su folio/);
    expect(fieldDefError(def, [{ folio: "1", status: "Perdido" }])).toMatch(/elige el estado/);
    expect(fieldDefError(def, [{ folio: "1", otro: "x" }])).toMatch(/dato desconocido/);
  });
});

describe("encuesta final", () => {
  const scale = { id: "umux1", type: "scale", label: "x", min: 1, max: 7, required: true } as SurveyQuestion;
  const choice = { id: "logistica", type: "choice", label: "x", options: ["Sí", "No"], required: true } as SurveyQuestion;

  it("escala: dentro del rango", () => {
    expect(surveyAnswerError(scale, 7)).toBeNull();
    expect(surveyAnswerError(scale, 8)).not.toBeNull();
    expect(surveyAnswerError(scale, "")).toBe("Contesta esta pregunta.");
    expect(surveyAnswerError(scale, "", { partial: true })).toBeNull();
  });

  it("opción: solo de la lista", () => {
    expect(surveyAnswerError(choice, "Sí")).toBeNull();
    expect(surveyAnswerError(choice, "Tal vez")).toBe("Elige una de las opciones.");
  });
});

describe("encuesta de repartidores", () => {
  it("encuesta completa: sin pedidos se saltan las preguntas de pedidos; abiertas opcionales", () => {
    const base = { entrar: "primera", rapidez: 4, trabo: "nunca", bateria: "no", general: 5, recomienda: 9 };
    const none = courierAnswersCheck({ pedidos: "0", ...base, avisos: 2 }, true);
    expect(none.errors).toEqual({});
    expect(none.clean.avisos).toBe("na");
    expect(none.clean.codigo).toBe("na");
    expect(none.clean.dificil).toBeUndefined();

    const some = courierAnswersCheck({ pedidos: "2", ...base, dificil: "  el mapa  " }, true);
    expect(some.errors["answers.avisos"]).toBe("Elige una opción.");
    expect(some.errors["answers.codigo"]).toBe("Elige una opción.");
    expect(some.errors["answers.entrar"]).toBeUndefined();
    expect(some.clean.dificil).toBe("el mapa");

    // Respuestas negativas y calificación ≤5 piden «¿por qué?»
    const why = courierAnswersCheck({ pedidos: "0", ...base, entrar: "no", trabo: "una", recomienda: 4 }, true);
    expect(why.errors["answers.entrar_detalle"]).toBeTruthy();
    expect(why.errors["answers.trabo_detalle"]).toBeTruthy();
    expect(why.errors["answers.recomienda_detalle"]).toBeTruthy();
    const ok = courierAnswersCheck({ pedidos: "0", ...base, entrar: "no", entrar_detalle: " usuario no existe ", recomienda: 6, recomienda_detalle: "x" }, true);
    expect(ok.errors).toEqual({});
    expect(ok.clean.entrar_detalle).toBe("usuario no existe");
    expect(ok.clean.recomienda_detalle).toBeUndefined();
    expect(courierAnswersCheck({ pedidos: "0", ...base, info_aceptar: "no" }).errors["answers.info_aceptar_detalle"]).toBeUndefined();

    expect(courierAnswersCheck({ pedidos: "1", ...base, codigo: "quizas" }).errors["answers.codigo"]).toBe("Elige una opción.");
    expect(courierAnswersCheck({ ...base, rapida: 3 }, true).errors["answers.rapida"]).toBe("Esta pregunta no existe.");
    expect(courierAnswersCheck({ ...base, rapida: 3 }).errors["answers.rapida"]).toBeUndefined();
  });

  it("caritas 1–5 y «No me tocó» solo donde se permite", () => {
    expect(courierAnswerError(3)).toBeNull();
    expect(courierAnswerError(0)).toBe("Elige una opción.");
    expect(courierAnswerError("na")).toBe("Elige una opción.");
    expect(courierAnswerError("na", true)).toBeNull();
  });

  it("calificación: entero del 0 al 10, obligatoria", () => {
    expect(courierRatingError(0)).toBeNull();
    expect(courierRatingError(10)).toBeNull();
    expect(courierRatingError(11)).toMatch(/0 al 10/);
    expect(courierRatingError(7.5)).toMatch(/0 al 10/);
    expect(courierRatingError(undefined)).toMatch(/0 al 10/);
  });
});
