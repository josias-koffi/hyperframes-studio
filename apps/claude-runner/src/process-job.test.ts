import { parseCharter } from "@studio/shared";
import { describe, expect, it, vi } from "vitest";
import { rememberRules } from "./process-job";

/** Une base réduite à ce que `rememberRules` lit et écrit : la charte d'un client. */
function fakeDb(charter: unknown) {
  const saved: unknown[] = [];
  const db = {
    select: () => ({ from: () => ({ where: async () => [{ charter }] }) }),
    update: () => ({ set: (values: { charter: unknown }) => ({ where: async () => void saved.push(values.charter) }) }),
  };
  return { db: db as never, saved };
}

const ctx = (rules: string[]) => ({
  model: "sonnet",
  openrouter: null,
  timeoutMs: 1000,
  onEvent: vi.fn(),
  chat: vi.fn(async () => ({ ok: true as const, content: JSON.stringify({ rules }), costUsd: 0 })),
});

describe("rememberRules", () => {
  it("ajoute la règle repérée aux suggestions de la charte, avec la création où elle a été dite", async () => {
    const { db, saved } = fakeDb({ rules: [{ id: "r1", text: "Textes de 28 px minimum" }] });
    const call = ctx(["Jamais de personnages cartoon"]);
    await rememberRules({ db }, "p1", "Nova", { id: "c1", name: "Teaser Nova" }, "Jamais de cartoon pour eux.", call);
    const charter = parseCharter(saved[0]);
    expect(charter.suggestions).toMatchObject([{ text: "Jamais de personnages cartoon", creationId: "c1", source: "Teaser Nova" }]);
    expect(charter.rules).toHaveLength(1);
    expect(call.onEvent).toHaveBeenCalledWith(expect.objectContaining({ text: "Règle proposée pour Nova : Jamais de personnages cartoon" }));
  });

  it("n'écrit rien quand le retour ne dit rien de durable, ni sans moyen d'appeler un modèle", async () => {
    const { db, saved } = fakeDb({});
    await rememberRules({ db }, "p1", "Nova", { id: "c1", name: "Teaser" }, "Change la photo 3.", ctx([]));
    await rememberRules({ db }, "p1", "Nova", { id: "c1", name: "Teaser" }, "Jamais de cartoon.", { ...ctx(["x"]), chat: null });
    expect(saved).toEqual([]);
  });
});
