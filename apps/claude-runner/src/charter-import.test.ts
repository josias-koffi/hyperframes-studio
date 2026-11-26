import { writeFile } from "node:fs/promises";
import { clientTaskChannel, type ResolvedAi } from "@studio/shared";
import { describe, expect, it, vi } from "vitest";
import { compactText, htmlText, processCharterImport, readCharterSource } from "./charter-import";
import { suggestRules } from "./rule-suggest";

const found = {
  colors: [{ name: "Vert principal", hex: "#1E3A8A", role: "dominante" }],
  fonts: [{ name: "Open Sans", usage: "textes" }],
  rules: ["Logo toujours sur fond blanc"],
  summary: "Deux couleurs et une règle.",
};
const ai: ResolvedAi = { backend: "claude-code", models: { cadrage: "sonnet" }, media: {}, prices: {} };
const noDownload = async () => {
  throw new Error("pas de fichier");
};

describe("lecture de la source", () => {
  it("garde le texte d'une page, sans scripts ni balises", () => {
    expect(htmlText("<html><style>p{}</style><body><h1>Charte</h1><p>Vert&nbsp;#1E3A8A &amp; jaune</p><script>x()</script></body></html>")).toBe("Charte\nVert #1E3A8A & jaune");
  });

  it("retire les blancs de mise en page d'un PDF, pour que ses dernières pages tiennent dans l'appel", () => {
    expect(compactText("   Couleurs\n\n\n      #1E3A8A        #F5C400   \n  \t \n Open Sans  ")).toBe("Couleurs\n#1E3A8A #F5C400\nOpen Sans");
  });

  it("récupère une page web en texte, et dit quand elle ne répond pas", async () => {
    const page = vi.fn(async () => new Response("<p>Couleur principale : vert #1E3A8A, police Open Sans.</p>", { headers: { "content-type": "text/html" } }));
    const read = await readCharterSource({ kind: "url", url: "https://nova.example/charte" }, noDownload, page as unknown as typeof fetch);
    expect(read.parts).toEqual([{ type: "text", text: "Couleur principale : vert #1E3A8A, police Open Sans." }]);
    const gone = vi.fn(async () => new Response("", { status: 404 }));
    await expect(readCharterSource({ kind: "url", url: "https://nova.example/x" }, noDownload, gone as unknown as typeof fetch)).rejects.toThrow("La page répond 404.");
  });

  it("envoie une image telle quelle et refuse un type de fichier illisible", async () => {
    const download = async (_key: string, target: string) => writeFile(target, Buffer.from("png"));
    const image = await readCharterSource({ kind: "file", storageKey: "k", contentType: "image/png", filename: "charte.png" }, download);
    expect(image.parts[0]).toEqual({ type: "image_url", image_url: { url: `data:image/png;base64,${Buffer.from("png").toString("base64")}` } });
    await expect(readCharterSource({ kind: "file", storageKey: "k", contentType: "video/mp4", filename: "film.mp4" }, download)).rejects.toThrow("ne se lit pas");
  });
});

describe("processCharterImport", () => {
  it("publie ce que le modèle a trouvé sur le canal de la tâche", async () => {
    const publish = vi.fn(async () => true);
    const chat = vi.fn(async () => ({ ok: true as const, content: JSON.stringify(found), costUsd: 0 }));
    const taskId = "6c2b0e1e-3b6f-4a51-9d0f-2f1f3c1d9a01";
    const result = await processCharterImport(
      { taskId, projectId: "6c2b0e1e-3b6f-4a51-9d0f-2f1f3c1d9a02", ai, source: { kind: "text", text: "Vert principal #1E3A8A, Open Sans pour les textes." } },
      { client: "Nova", download: noDownload, publish, chat, grant: () => null, timeoutMs: 1000 },
    );
    expect(result).toEqual({ ok: true, found });
    expect(publish).toHaveBeenCalledWith(clientTaskChannel(taskId), JSON.stringify(result));
    expect(chat.mock.calls[0][0]).toMatchObject({ model: "sonnet" });
  });

  it("publie une erreur lisible quand rien ne peut répondre", async () => {
    const publish = vi.fn(async () => true);
    const result = await processCharterImport(
      { taskId: "6c2b0e1e-3b6f-4a51-9d0f-2f1f3c1d9a03", projectId: "6c2b0e1e-3b6f-4a51-9d0f-2f1f3c1d9a02", ai: { ...ai, backend: "opencode" }, source: { kind: "text", text: "x".repeat(30) } },
      { client: "Nova", download: noDownload, publish, chat: null, grant: () => null, timeoutMs: 1000 },
    );
    expect(result).toEqual({ ok: false, error: "OpenRouter n'est pas configuré : ajoute sa clé, ou passe sur Claude Code." });
    expect(publish).toHaveBeenCalledOnce();
  });
});

describe("suggestRules", () => {
  const ctx = (content: string) => ({ model: "sonnet", openrouter: null, timeoutMs: 1000, onEvent: () => {}, chat: async () => ({ ok: true as const, content, costUsd: 0 }) });

  it("rend les règles durables d'un retour, en donnant au modèle celles déjà connues", async () => {
    const chat = vi.fn(async () => ({ ok: true as const, content: JSON.stringify({ rules: ["Jamais de personnages cartoon"] }), costUsd: 0 }));
    const rules = await suggestRules({ ...ctx(""), chat }, { client: "Nova", feedback: "Non, jamais de cartoon pour eux.", known: ["Textes de 28 px minimum"] });
    expect(rules).toEqual(["Jamais de personnages cartoon"]);
    const user = (chat.mock.calls[0] as unknown as [{ messages: { content: string }[] }])[0].messages[1].content;
    expect(user).toContain("- Textes de 28 px minimum");
    expect(user).toContain("Non, jamais de cartoon pour eux.");
  });

  it("rend une liste vide sur une réponse illisible", async () => {
    expect(await suggestRules(ctx("pas du JSON"), { client: "Nova", feedback: "Change la photo 3.", known: [] })).toEqual([]);
  });
});
