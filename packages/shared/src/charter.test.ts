import { describe, expect, it } from "vitest";
import { charterPrompt, charterVoice, clientContext, parseCharter } from "./charter";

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
