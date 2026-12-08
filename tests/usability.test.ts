import { describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { computeVerdict } from "@/lib/verdict";
import { computeUsability, courierUsability, GLOSSARY, susGrade } from "@/lib/usability";
import { addRun, readyScenario, setActivity } from "./helpers/seed";

const group = (u: ReturnType<typeof computeUsability>, a: string) => u.groups.find((g) => g.audience === a)!;

describe("sección Usabilidad (ISO 9241-11 + ISO/IEC 25010)", () => {
  it("nota SUS con la escala curva de Sauro y Lewis", () => {
    expect(susGrade(90)).toBe("A+");
    expect(susGrade(68)).toBe("C");
    expect(susGrade(40)).toBe("F");
  });

  it("todo bien y UMUX-Lite alto: usabilidad Buena, informativa y sin cambiar el veredicto", () => {
    const { round } = readyScenario();
    const v = computeVerdict(round);
    const u = computeUsability(v, round);
    const cli = group(u, "clientes");
    expect(u.informative).toBe(true);
    expect(cli.effectiveness.rate).toBe(1);
    expect(cli.satisfaction.grade).toBe("A+");
    expect(cli.rating).toBe("buena");
    expect(cli.plain).not.toMatch(/\b[CE]\d{2}\b/);
    expect(cli.iso25010.map((r) => r.sub)).toContain("Protección contra errores");
    expect(v.ready).toBe(true);
  });

  it("UMUX-Lite bajo con todo completado: Aceptable", () => {
    const { round } = readyScenario();
    getDb().prepare("DELETE FROM survey_responses WHERE run_id IN (SELECT id FROM runs WHERE guide_id = 'cliente')").run();
    getDb().prepare("DELETE FROM runs WHERE guide_id = 'cliente'").run();
    addRun({ guideId: "cliente", umux: [2, 2] });
    const g = group(computeUsability(computeVerdict(round), round), "clientes");
    expect(g.satisfaction.score!).toBeLessThan(68);
    expect(g.rating).toBe("aceptable");
  });

  it("SEQ por actividad entra en la eficiencia del establecimiento", () => {
    const { round, est } = readyScenario();
    setActivity(est, "E01", "ok", { seq: "6" });
    const g = group(computeUsability(computeVerdict(round), round), "establecimientos");
    expect(g.efficiency.seq).toEqual({ n: 1, avg: 6 });
  });

  it("repartidores: efectividad de entrar y código, caritas a 0–100", () => {
    const g = courierUsability([
      { pedidos: "1", entrar: "primera", codigo: "si", trabo: "nunca", general: 5, facil: 5, recomienda: 9 },
      { pedidos: "1", entrar: "costo", codigo: "no", trabo: "una", general: 3, facil: 3 },
    ]);
    expect(g.effectiveness).toMatchObject({ done: 3, total: 4 });
    expect(g.efficiency.firstTry).toMatchObject({ x: 3, n: 6 });
    expect(g.satisfaction.score).toBe(75);
    expect(g.rating).toBe("aceptable");
    expect(g.standard).toBe(false);
  });

  it("el glosario explica SUS", () => {
    expect(GLOSSARY.find((g) => g.term === "SUS")?.meaning).toMatch(/System Usability Scale/);
  });
});

describe("aviso sobre normas", () => {
  it("dice que se toman como referencia y que no hay acreditación", async () => {
    const { STANDARDS_NOTE } = await import("@/components/admin/StandardsNote");
    expect(STANDARDS_NOTE).toMatch(/referencia/);
    expect(STANDARDS_NOTE).toMatch(/acreditaci/);
    expect(STANDARDS_NOTE).toMatch(/no es una implementación formal/i);
  });
});
