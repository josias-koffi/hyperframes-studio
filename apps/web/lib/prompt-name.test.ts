import { describe, expect, it } from "vitest";
import { nameFromPrompt } from "./prompt-name";

describe("nameFromPrompt", () => {
  it("garde les sept premiers mots, avec une majuscule", () => {
    expect(nameFromPrompt("un teaser de 15 secondes pour annoncer le lancement de Nova")).toBe("Un teaser de 15 secondes pour annoncer");
  });

  it("aplatit les espaces et les retours à la ligne", () => {
    expect(nameFromPrompt("  carrousel\n\nLinkedIn   5 conseils ")).toBe("Carrousel LinkedIn 5 conseils");
  });

  it("coupe un nom trop long à 60 caractères", () => {
    const name = nameFromPrompt("anticonstitutionnellement ".repeat(4));
    expect(name.length).toBeLessThanOrEqual(60);
    expect(name.endsWith("…")).toBe(true);
  });
});
