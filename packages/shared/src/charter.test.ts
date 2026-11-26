import { describe, expect, it } from "vitest";
import { addSuggestions, charterPrompt, charterVoice, clientContext, mergeCharterImport, parseCharter, settleSuggestion } from "./charter";

const charter = parseCharter({
  colors: [
    { name: "Vert principal", hex: "#00965a", role: "dominante" },
    { name: "Jaune", hex: "#F5C400" },
  ],
  fonts: [{ name: "Open Sans Bold", usage: "les titres" }],
  rules: [
    { id: "r1", text: "Pas de logo dans les vidéos de formation" },
    { id: "r2", text: "Jamais de cartoon", enabled: false },
  ],
  voice: { ttsModel: "google/gemini-tts", voice: "Algieba" },
  logo: "logo-nova.svg",
});

describe("charte du client", () => {
  it("se lit pour Claude : couleurs, polices, logo et règles actives seulement", () => {
    const text = charterPrompt(charter);
    expect(text).toContain("Vert principal #00965A (dominante) ; Jaune #F5C400");
    expect(text).toContain("Open Sans Bold pour les titres");
    expect(text).toContain("`assets/uploads/logo-nova.svg`");
    expect(text).toContain("  - Pas de logo dans les vidéos de formation");
    expect(text).not.toContain("cartoon");
  });

  it("ne dit rien quand elle est vide, et une valeur abîmée devient une charte vide", () => {
    expect(charterPrompt(parseCharter({}))).toBe("");
    expect(parseCharter({ colors: "rouge" })).toEqual(parseCharter({}));
    expect(clientContext({ name: "Nova", context: "  App de mobilité ", charter: null })).toBe("Nova\n\nApp de mobilité");
  });

  it("donne sa voix seulement pour le modèle de voix pour lequel elle a été choisie", () => {
    expect(charterVoice(charter, "google/gemini-tts")).toBe("Algieba");
    expect(charterVoice(charter, "openai/tts")).toBeUndefined();
  });

  it("s'ajoute au contexte du client", () => {
    expect(clientContext({ name: "Nova", context: "", charter })).toMatch(/^Nova\n\nCharte du client/);
  });
});

describe("import et règles apprises", () => {
  const at = "2026-11-26T10:00:00.000Z";

  it("un import remplace couleurs et polices quand il en trouve, et ajoute ses règles sans doublon", () => {
    const merged = mergeCharterImport(
      charter,
      { colors: [{ name: "Bleu", hex: "#1e3a8a", role: "" }], fonts: [], rules: ["pas de logo dans les vidéos de formation", "Logo sur fond blanc"], summary: "ok" },
      "Importée : charte.pdf",
      at,
    );
    expect(merged.colors.map((c) => c.name)).toEqual(["Bleu"]);
    expect(merged.fonts).toEqual(charter.fonts);
    expect(merged.rules.map((r) => r.text)).toEqual(["Pas de logo dans les vidéos de formation", "Jamais de cartoon", "Logo sur fond blanc"]);
    expect(merged.rules[2]).toMatchObject({ enabled: true, source: "Importée : charte.pdf" });
  });

  it("propose une règle repérée une seule fois, et jamais une règle déjà connue", () => {
    const from = { creationId: "c1", source: "Teaser Nova", at };
    const once = addSuggestions(charter, ["Textes de 28 px minimum", "textes de 28 px minimum", "Jamais de cartoon"], from);
    expect(once.suggestions.map((s) => s.text)).toEqual(["Textes de 28 px minimum"]);
    expect(addSuggestions(once, ["Textes de 28 px minimum"], from).suggestions).toHaveLength(1);
  });

  it("une suggestion retenue devient une règle, écartée elle disparaît", () => {
    const pending = addSuggestions(charter, ["Textes de 28 px minimum"], { creationId: "c1", source: "Teaser Nova", at });
    const id = pending.suggestions[0].id;
    const kept = settleSuggestion(pending, id, true);
    expect(kept.suggestions).toEqual([]);
    expect(kept.rules.at(-1)).toMatchObject({ text: "Textes de 28 px minimum", enabled: true, source: "Dit dans « Teaser Nova »" });
    const dropped = settleSuggestion(pending, id, false);
    expect(dropped.suggestions).toEqual([]);
    expect(dropped.rules).toEqual(charter.rules);
  });
});
