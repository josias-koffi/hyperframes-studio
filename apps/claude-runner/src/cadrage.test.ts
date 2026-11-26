import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cadrageSystemPrompt, cadrageUserPrompt, checkCadrage, runCadrage, type FamilyOption } from "./cadrage";

const families: FamilyOption[] = [
  { id: "neutral", name: "Neutre", description: "Aplats francs." },
  { id: "editorial", name: "Éditorial", description: "Papier et empattements." },
];

const answer = {
  intro: "Un teaser de 15 secondes pour lancer l'app.",
  understood: { title: "Teaser Nova", audience: "Citadins 25-40 ans", message: "Tous tes trajets dans une app", tone: "Direct" },
  questions: [{ key: "voix", label: "Voix off ou texte seul ?", options: ["Voix off", "Texte et musique"], recommended: "Texte et musique" }],
  styles: [{ family: "neutral", name: "Aplats vifs", pitch: "De grands mots sur des couleurs franches." }],
};

describe("checkCadrage", () => {
  it("accepte une réponse conforme", () => {
    expect(checkCadrage(JSON.stringify(answer), families).value?.understood.title).toBe("Teaser Nova");
  });

  it("refuse une réponse conseillée absente des options", () => {
    const wrong = { ...answer, questions: [{ ...answer.questions[0], recommended: "Peut-être" }] };
    expect(checkCadrage(JSON.stringify(wrong), families).errors.join()).toContain("recommended");
  });

  it("refuse une famille inconnue, en rappelant les familles permises", () => {
    const wrong = { ...answer, styles: [{ family: "brutalist", name: "Brut", pitch: "Des blocs bruts et massifs." }] };
    expect(checkCadrage(JSON.stringify(wrong), families).errors[0]).toContain("neutral, editorial");
  });
});

describe("prompts du cadrage", () => {
  it("liste les familles et interdit les questions déjà tranchées", () => {
    const system = cadrageSystemPrompt(families);
    expect(system).toContain("`editorial` — Éditorial");
    expect(system).toContain("Jamais sur le format ni le client");
  });

  it("donne la demande, le client et ce qui est déjà choisi", () => {
    const user = cadrageUserPrompt({ campaign: "Nova\n\nApp de mobilité", brief: { message: "Un teaser de 15 s" }, type: "video", format: "1080×1920" });
    expect(user).toContain("Un teaser de 15 s");
    expect(user).toContain("App de mobilité");
    expect(user).toContain("une vidéo, 1080×1920");
  });
});

describe("runCadrage", () => {
  it("écrit CADRAGE.json quand la réponse passe", async () => {
    const dir = await mkdtemp(join(tmpdir(), "cadrage-"));
    const result = await runCadrage(
      {
        openrouter: null,
        chat: async () => ({ ok: true, content: JSON.stringify(answer), costUsd: 0 }),
        timeoutMs: 1000,
        onEvent: () => {},
        videoDir: dir,
        model: "sonnet",
      },
      { campaign: "Nova", brief: { message: "Un teaser" }, type: "video", format: "1080×1920" },
      families,
    );
    expect(result).toMatchObject({ ok: true, resultText: "Teaser Nova : 1 question(s), 1 direction(s)." });
    expect(JSON.parse(await readFile(join(dir, "CADRAGE.json"), "utf8")).styles[0].family).toBe("neutral");
  });
});
