import { describe, expect, it } from "vitest";
import { buildConversation, type ConversationJob, type ConversationInput } from "./conversation";
import { audioClips } from "./conversation.service";

const creation = { id: "c1", projectId: "p1", type: "video", brief: { message: "Un teaser de 15 s" }, createdAt: "2026-11-26T10:00:00.000Z" };
const job = (over: Partial<ConversationJob>): ConversationJob => ({
  id: "j1",
  kind: "claude",
  step: "brief",
  status: "succeeded",
  feedback: null,
  resultText: null,
  createdAt: "2026-11-26T10:01:00.000Z",
  ...over,
});
const build = (over: Partial<ConversationInput> = {}) => buildConversation({ creation, jobs: [], review: {}, render: null, ...over });

/** Tous les composants envoyés pour un élément du fil. */
function components(item: ReturnType<typeof build>["items"][number]) {
  if (item.kind !== "agent") return [];
  return item.messages.flatMap((m) => ((m.updateComponents as { components?: Record<string, unknown>[] } | undefined)?.components ?? []));
}

describe("buildConversation", () => {
  it("commence par la demande, puis propose de démarrer quand rien n'a tourné", () => {
    const { items, composer } = build();
    expect(items.map((i) => i.kind)).toEqual(["user", "agent"]);
    expect(items[0]).toMatchObject({ kind: "user", text: "Un teaser de 15 s" });
    expect(components(items[1]).find((c) => c.component === "ActionButton")).toMatchObject({ action: { event: { name: "generate" } } });
    expect(composer).toBe("idle");
  });

  it("suit le job en cours et bloque la saisie", () => {
    const out = build({ jobs: [job({ status: "running" })] });
    expect(out.liveJobId).toBe("j1");
    expect(out.composer).toBe("busy");
    expect(components(out.items[1]).find((c) => c.component === "LiveJob")).toMatchObject({ jobId: "j1" });
  });

  it("fait relire l'étape avec son contenu et un bouton de validation", () => {
    const out = build({ jobs: [job({ status: "waiting_review" })], review: { markdown: "# Brief" } });
    const parts = components(out.items[1]);
    expect(parts.find((c) => c.component === "MarkdownBlock")).toMatchObject({ markdown: "# Brief" });
    expect(parts.find((c) => c.id === "approve")).toMatchObject({ action: { event: { name: "approve" } } });
    expect(parts.find((c) => c.id === "detail")).toMatchObject({ action: { event: { name: "open", context: { href: "/projects/p1/creations/c1/brief" } } } });
    expect(out.composer).toBe("feedback");
  });

  it("place les retours de la personne avant l'étape qu'ils ont relancée", () => {
    const out = build({ jobs: [job({ id: "a" }), job({ id: "b", step: "storyboard", feedback: "Plus court", status: "waiting_review" })] });
    expect(out.items.map((i) => (i.kind === "user" ? `user:${i.text}` : i.id))).toEqual(["user:Un teaser de 15 s", "job_a", "user:Plus court", "job_b"]);
  });

  it("résume la version revue à la demande, et tait les échecs suivis d'une relance", () => {
    const out = build({
      jobs: [
        job({ id: "a", step: "storyboard", status: "failed" }),
        job({ id: "b", step: "storyboard", status: "succeeded" }),
        job({ id: "c", step: "storyboard", status: "waiting_review", feedback: "Plus court" }),
      ],
    });
    expect(out.items.map((i) => i.id)).toEqual(["request", "job_b", "fb_c", "job_c"]);
    expect(components(out.items[1])[0]).toMatchObject({ text: "Le plan : une première version, revue à ta demande." });
  });

  it("propose de relancer une étape en échec, avec la raison", () => {
    const out = build({ jobs: [job({ status: "failed", resultText: "check a échoué" })] });
    const parts = components(out.items[1]);
    expect(parts.find((c) => c.id === "reason")).toMatchObject({ text: "check a échoué" });
    expect(parts.find((c) => c.id === "retry")).toMatchObject({ action: { event: { name: "generate" } } });
  });

  it("livre la vidéo quand la composition est validée, et passe en retouche", () => {
    const out = build({ jobs: [job({ step: "build", status: "succeeded" })], render: { src: "/files/x.mp4", kind: "video" } });
    const delivery = out.items.find((i) => i.id === "delivery")!;
    expect(components(delivery).find((c) => c.component === "VideoBlock")).toMatchObject({ src: "/files/x.mp4" });
    expect(out.composer).toBe("edit");
    expect(out.preview).toEqual({ kind: "video", src: "/files/x.mp4", caption: "La vidéo finale" });
  });

  it("place l'indicateur d'étapes sur le temps de la dernière étape, puis sur la livraison", () => {
    expect(build().progress).toMatchObject({ current: 0, finished: false });
    expect(build({ jobs: [job({ step: "storyboard", status: "waiting_review" })] }).progress.current).toBe(1);
    expect(build({ jobs: [job({ step: "essai", status: "running" })] }).progress.current).toBe(2);
    expect(build({ jobs: [job({ step: "build", status: "waiting_review" })] }).progress.current).toBe(3);
    expect(build({ jobs: [job({ step: "build" })], render: { src: "/files/x.mp4", kind: "video" } }).progress).toMatchObject({ current: 4, finished: true });
  });

  it("propose de retenir une règle repérée dans un retour, pour le client ou juste ici", () => {
    const out = build({ jobs: [job({ status: "running" })], suggestions: [{ id: "s1a0", text: "Jamais de cartoon", at: "2026-11-26T10:02:00.000Z" }], client: "Nova" });
    const card = out.items.find((i) => i.id === "rule_s1a0")!;
    const parts = components(card);
    expect(parts.find((c) => c.id === "root")).toMatchObject({ intro: expect.stringContaining("« Jamais de cartoon »") });
    expect(parts.find((c) => c.id === "keep")).toMatchObject({ label: "Retenir pour Nova", action: { event: { name: "remember", context: { projectId: "p1", suggestionId: "s1a0", accept: true } } } });
    expect(parts.find((c) => c.id === "skip")).toMatchObject({ action: { event: { context: { accept: false } } } });
  });

  it("n'utilise que des identifiants de composant sans tiret (A2UI)", () => {
    const out = build({ jobs: [job({ status: "waiting_review", step: "media" })], review: { audio: [{ src: "/a.mp3", label: "Musique" }] } });
    for (const item of out.items) for (const c of components(item)) expect(c.id).toMatch(/^[A-Za-z_][A-Za-z0-9_]*$/);
  });
});

describe("audioClips", () => {
  it("lit la musique puis les voix, et ignore un fichier illisible", () => {
    expect(audioClips(JSON.stringify({ bgm: { path: "assets/bgm.mp3" }, voices: [{ path: "assets/v1.mp3", text: "Bonjour" }] }))).toEqual([
      { path: "assets/bgm.mp3", label: "Musique" },
      { path: "assets/v1.mp3", label: "Voix : « Bonjour »" },
    ]);
    expect(audioClips("{pas du json")).toEqual([]);
  });
});

describe("carte du cadrage", () => {
  const cadrage = {
    intro: "Un teaser pour lancer l'app.",
    understood: { title: "Teaser Nova", audience: "Citadins", message: "Une app pour tout", tone: "Direct" },
    questions: [{ key: "voix", label: "Voix off ?", options: ["Oui", "Non"], recommended: "Non" }],
    styles: [
      { family: "neutral", name: "Aplats", pitch: "Des couleurs franches." },
      { family: "editorial", name: "Magazine", pitch: "Papier et italiques." },
    ],
  };

  it("pose les questions, propose les directions et préremplit les choix conseillés", () => {
    const out = build({ jobs: [job({ step: "cadrage", status: "waiting_review" })], review: { cadrage } });
    const item = out.items[1];
    const parts = components(item);
    expect(parts.find((c) => c.component === "QuestionChips")).toMatchObject({ id: "q_voix", value: { "@path": "/answers/voix" } });
    expect(parts.find((c) => c.component === "StylePicker")).toMatchObject({ value: { "@path": "/family" } });
    expect(parts.find((c) => c.id === "go")).toMatchObject({
      action: { event: { name: "approve", context: { family: { "@path": "/family" }, a_voix: { "@path": "/answers/voix" } } } },
    });
    const data = item.kind === "agent" ? item.messages.find((m) => m.updateDataModel) : undefined;
    expect(data?.updateDataModel).toMatchObject({ value: { answers: { voix: "Non" }, family: "neutral" } });
    expect(out.composer).toBe("feedback");
  });
});

describe("carte de l'essai", () => {
  it("montre la vidéo de l'essai, dans le fil et dans l'aperçu, avec la validation", () => {
    const out = build({ jobs: [job({ step: "essai", status: "waiting_review", resultText: "Essai de 15 s." })], review: { video: "/api/creations/c1/files/essai/essai.mp4?v=j1" } });
    const parts = components(out.items[1]);
    expect(parts.find((c) => c.component === "VideoBlock")).toMatchObject({ src: "/api/creations/c1/files/essai/essai.mp4?v=j1" });
    expect(parts.find((c) => c.id === "approve")).toMatchObject({ label: "C'est ça, produis la vidéo", action: { event: { name: "approve" } } });
    expect(out.preview).toMatchObject({ kind: "video", caption: "L'essai, en qualité brouillon" });
    expect(out.composer).toBe("feedback");
  });
});

describe("après la composition", () => {
  it("suit le rendu final en cours, puis la saisie attend", () => {
    const out = build({ jobs: [job({ step: "build", status: "succeeded" })], renderJob: { id: "r1", status: "running" } });
    const delivery = out.items.find((i) => i.id === "delivery")!;
    expect(components(delivery).find((c) => c.component === "LiveJob")).toMatchObject({ jobId: "r1" });
    expect(out.liveJobId).toBe("r1");
    expect(out.composer).toBe("busy");
  });

  it("dit pourquoi une étape a été sautée, au lieu de « validée »", () => {
    const out = build({ jobs: [job({ step: "media", status: "succeeded", resultText: "Vidéo muette : aucun média à produire." })] });
    expect(components(out.items[1])[0]).toMatchObject({ text: "Vidéo muette : aucun média à produire." });
  });

  it("montre la planche du plan, et parle de rythme pour une vidéo muette", () => {
    const plan = build({ jobs: [job({ step: "storyboard", status: "waiting_review" })], review: { frames: ["/p/s1.png", "/p/s2.png"] } });
    expect(components(plan.items[1]).find((c) => c.component === "FrameStrip")).toMatchObject({ srcs: ["/p/s1.png", "/p/s2.png"] });
    const trial = build({ jobs: [job({ step: "essai", status: "waiting_review" })], review: { video: "/e.mp4", silent: true } });
    expect(components(trial.items[1])[0].intro).toContain("le rythme et la lisibilité des textes");
  });
});
