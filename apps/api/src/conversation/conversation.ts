import type { Cadrage, GenerationStep, JobStatus } from "@studio/shared";
import { bound, surface, ui, type A2uiMessage, type Component } from "./studio-ui";

/** Ce que la conversation montre de chaque étape. */
const STEP_LABEL: Record<GenerationStep, string> = {
  cadrage: "Le cadrage",
  brief: "Le brief",
  footage: "L'analyse des rushs",
  variables: "Les variables",
  storyboard: "Le plan",
  keyframes: "Les images clés",
  shots: "Les plans vidéo",
  media: "La voix et la musique",
  essai: "L'essai",
  build: "La composition",
};
/** « validé », accordé à l'étape. */
const VALIDATED: Record<GenerationStep, string> = {
  cadrage: "validé",
  brief: "validé",
  footage: "validée",
  variables: "validées",
  storyboard: "validé",
  keyframes: "validées",
  shots: "validés",
  media: "validées",
  essai: "validé",
  build: "validée",
};
const DOING: Record<GenerationStep, string> = {
  cadrage: "Je lis ta demande et je prépare quelques questions",
  brief: "Je rédige le brief à partir de ta demande",
  footage: "J'analyse la vidéo source",
  variables: "Je repère ce qui changera d'une version à l'autre",
  storyboard: "Je construis le plan, scène par scène",
  keyframes: "Je génère une image par plan",
  shots: "J'anime les plans",
  media: "J'enregistre la voix et je choisis la musique",
  essai: "Je fabrique un essai de 15 secondes",
  build: "Je compose la vidéo",
};

export type ConversationJob = {
  id: string;
  kind: "claude" | "render";
  step: GenerationStep;
  status: JobStatus;
  feedback: string | null;
  resultText: string | null;
  createdAt: string;
};

/** Les contenus d'une étape relue, lus dans le dossier de la création. */
export type StepFiles = {
  /** Le cadrage du réalisateur (`CADRAGE.json`), à relire. */
  cadrage?: Cadrage | null;
  markdown?: string | null;
  image?: string | null;
  /** L'essai rendu en brouillon. */
  video?: string | null;
  /** Une image par scène (`planche/`), pour relire le plan. */
  frames?: string[];
  /** Pas de voix off : la relecture parle de rythme et de textes, pas de voix. */
  silent?: boolean;
  audio?: { src: string; label: string }[];
};

export type ConversationInput = {
  creation: { id: string; projectId: string; type: string; brief: Record<string, unknown>; createdAt: string };
  /** Du plus ancien au plus récent. */
  jobs: ConversationJob[];
  /** Ce qu'il y a à montrer pour l'étape en relecture (le dernier job `waiting_review`). */
  review: StepFiles;
  /** La dernière vidéo ou image rendue, s'il y en a. */
  render: { src: string; kind: "video" | "image" } | null;
  /** Le dernier job de rendu (hors itérations) : le fil le suit jusqu'à la livraison. */
  renderJob?: { id: string; status: JobStatus } | null;
  /** Les règles que Claude a repérées dans les retours de cette création, en attente d'un oui ou d'un non. */
  suggestions?: { id: string; text: string; at: string }[];
  /** Le nom du client, pour la carte qui propose de retenir une règle. */
  client?: string;
};

export type ConversationItem =
  | { kind: "user"; id: string; text: string; at: string }
  | { kind: "agent"; id: string; surfaceId: string; messages: A2uiMessage[]; at: string };

export type Conversation = {
  items: ConversationItem[];
  /** Ce que la zone de saisie fera d'un message : un retour sur l'étape relue, une retouche, ou rien (Claude travaille). */
  composer: "feedback" | "edit" | "busy" | "idle";
  /** Le job à suivre en direct, s'il y en a un. */
  liveJobId: string | null;
  /** Ce que le panneau de droite montre : le dernier rendu, sinon la planche de la composition à relire. */
  preview: { kind: "video" | "image"; src: string; caption: string } | null;
  /** L'indicateur d'étapes en haut du fil : les cinq temps qu'une personne reconnaît, et celui où on en est. */
  progress: { steps: readonly string[]; current: number; finished: boolean };
};

/** Les cinq temps de l'indicateur ; chaque étape du pipeline tombe dans l'un d'eux. */
export const PROGRESS_STEPS = ["Idée", "Plan", "Essai", "Vidéo", "Livraison"] as const;
const PROGRESS_OF: Record<GenerationStep, number> = {
  cadrage: 0,
  brief: 0,
  footage: 1,
  variables: 1,
  storyboard: 1,
  keyframes: 1,
  essai: 2,
  shots: 2,
  media: 2,
  build: 3,
};

const SEGMENT: Record<GenerationStep, string> = {
  cadrage: "",
  brief: "brief",
  footage: "footage",
  variables: "variables",
  storyboard: "storyboard",
  keyframes: "keyframes",
  shots: "shots",
  media: "media",
  essai: "",
  build: "build",
};

const MAX_MARKDOWN = 6000;
const clip = (text: string) => (text.length > MAX_MARKDOWN ? `${text.slice(0, MAX_MARKDOWN).trimEnd()}\n\n…` : text);

/**
 * Le fil d'une création, tiré de ses jobs : la demande, puis pour chaque étape ce que Claude fait, ce qu'il montre à
 * relire, et les retours de la personne. Les checkpoints d'hier deviennent des cartes ; les actions (valider, relancer)
 * appellent les routes existantes.
 */
export function buildConversation({ creation, jobs, review, render, renderJob = null, suggestions = [], client = "ce client" }: ConversationInput): Conversation {
  const base = `/projects/${creation.projectId}/creations/${creation.id}`;
  const items: ConversationItem[] = [];
  const message = typeof creation.brief.message === "string" ? creation.brief.message.trim() : "";
  if (message) items.push({ kind: "user", id: "request", text: message, at: creation.createdAt });

  const agent = (id: string, components: Component[], at: string, data?: Record<string, unknown>) =>
    items.push({ kind: "agent", id, surfaceId: id, messages: surface(id, components, data), at });
  const claudeJobs = jobs.filter((job) => job.kind === "claude" && job.status !== "cancelled");
  const last = claudeJobs.at(-1);

  for (const [index, job] of claudeJobs.entries()) {
    const next = claudeJobs[index + 1];
    // Une étape refaite (relance après échec, ou retour de la personne) : la version d'avant se résume en une ligne.
    const redone = next?.step === job.step;
    if (job.feedback) items.push({ kind: "user", id: `fb_${job.id}`, text: job.feedback, at: job.createdAt });
    const surfaceId = `job_${job.id}`;
    const label = STEP_LABEL[job.step];
    const detail = ui.button("detail", "Voir le détail", "open", { href: SEGMENT[job.step] ? `${base}/${SEGMENT[job.step]}` : base }, "secondary");

    if (job.status === "queued" || job.status === "running") {
      agent(surfaceId, [ui.card("root", `${DOING[job.step]}…`, ["live"]), ui.live("live", job.id, label)], job.createdAt);
    } else if (job.status === "waiting_review" && job === last && job.step === "cadrage" && review.cadrage) {
      const { components, data } = cadrageCard(review.cadrage);
      agent(surfaceId, components, job.createdAt, data);
    } else if (job.status === "waiting_review" && job === last && job.step === "essai" && review.video) {
      agent(
        surfaceId,
        [
          ui.card(
            "root",
            `${job.resultText?.trim() || "L'essai est prêt."} Regarde-le, surtout ${review.silent ? "le rythme et la lisibilité des textes" : "la voix et le rythme"} : s'il te va, je compose toute la vidéo ; sinon, dis-moi ce qu'il faut changer.`,
            ["trial", "row"],
          ),
          ui.video("trial", review.video, "Essai, en qualité brouillon"),
          ui.actions("row", ["approve"]),
          ui.button("approve", "C'est ça, produis la vidéo", "approve"),
        ],
        job.createdAt,
      );
    } else if (job.status === "waiting_review" && job === last) {
      const blocks: Component[] = [];
      if (review.frames?.length) blocks.push(ui.frames("frames", review.frames, "Une image par scène"));
      if (review.markdown) blocks.push(ui.markdown("content", clip(review.markdown)));
      if (review.image) blocks.push(ui.image("visual", review.image, "Planche de la composition"));
      for (const [i, clipItem] of (review.audio ?? []).entries()) blocks.push(ui.audio(`audio_${i}`, clipItem.src, clipItem.label));
      const approve = ui.button("approve", job.step === "build" ? "Valider la composition" : "C'est bon, on continue", "approve");
      agent(
        surfaceId,
        [
          ui.card("root", `À relire : ${label.charAt(0).toLowerCase()}${label.slice(1)}. Valide pour continuer, ou écris-moi ce qu'il faut changer.`, [...blocks.map((b) => b.id), "row"]),
          ...blocks,
          ui.actions("row", ["approve", "detail"]),
          approve,
          detail,
        ],
        job.createdAt,
      );
    } else if (job.status === "failed" && job === last) {
      // La première phrase seulement : le journal complet (sortie de `check`…) reste dans « Voir le détail ».
      const first = job.resultText?.split("\n").map((line) => line.trim()).find(Boolean);
      const reason = first ? first.slice(0, 300) : "L'étape s'est arrêtée sans explication.";
      agent(
        surfaceId,
        [
          ui.card("root", `${label} : l'étape n'a pas abouti.`, ["reason", "row"]),
          ui.text("reason", reason),
          ui.actions("row", ["retry", "detail"]),
          ui.button("retry", "Relancer", "generate"),
          detail,
        ],
        job.createdAt,
      );
    } else if ((job.status === "succeeded" || job.status === "waiting_review") && redone && next.feedback) {
      agent(surfaceId, [ui.text("root", `${label} : une première version, revue à ta demande.`)], job.createdAt);
    } else if (job.status === "succeeded" && /^Vidéo (courte|muette)/.test(job.resultText ?? "")) {
      // Une étape sautée d'office (vidéo muette, essai d'une vidéo courte) dit pourquoi, au lieu de « validée ».
      agent(surfaceId, [ui.text("root", job.resultText!.trim())], job.createdAt);
    } else if (job.status === "succeeded" || job.status === "waiting_review") {
      agent(surfaceId, [ui.text("root", `✓ ${label} ${VALIDATED[job.step]}.`)], job.createdAt);
    } else if (job.status === "failed" && !redone) {
      agent(surfaceId, [ui.text("root", `${label} : échec.`)], job.createdAt);
    }
  }

  const done = last?.step === "build" && last.status === "succeeded";
  const rendering = done && !render && (renderJob?.status === "queued" || renderJob?.status === "running");
  if (rendering) {
    // Le rendu final tourne : le fil le suit et se recharge à la fin, pour montrer la vidéo.
    agent("delivery", [ui.card("root", "La composition est validée. Je fais le rendu final…", ["live"]), ui.live("live", renderJob!.id, "Rendu final")], last.createdAt);
  } else if (done && !render && renderJob?.status === "failed") {
    agent(
      "delivery",
      [
        ui.card("root", "Le rendu final n'a pas abouti. Tu peux le relancer depuis les formats et téléchargements.", ["row"]),
        ui.actions("row", ["exports"]),
        ui.button("exports", "Formats et téléchargement", "open", { href: `${base}/exports` }),
      ],
      last.createdAt,
    );
  } else if (done) {
    const blocks: Component[] = render
      ? [render.kind === "video" ? ui.video("final", render.src, "La vidéo finale") : ui.image("final", render.src, "Le rendu final")]
      : [];
    agent(
      "delivery",
      [
        ui.card("root", render ? "C'est prêt. Pour une retouche, écris-moi ce qu'il faut changer." : "La composition est validée : le rendu final se prépare.", [
          ...blocks.map((b) => b.id),
          "row",
        ]),
        ...blocks,
        ui.actions("row", ["exports"]),
        ui.button("exports", "Formats et téléchargement", "open", { href: `${base}/exports` }, "secondary"),
      ],
      last.createdAt,
    );
  }

  // Une préférence durable dite dans un retour : la retenir pour le client, ou la garder pour cette création seulement.
  for (const suggestion of suggestions) {
    const context = { projectId: creation.projectId, suggestionId: suggestion.id };
    agent(
      `rule_${suggestion.id.replace(/\W/g, "")}`,
      [
        ui.card("root", `Je retiens ça pour ${client}, pour ses prochaines créations aussi ? « ${suggestion.text} »`, ["row"]),
        ui.actions("row", ["keep", "skip"]),
        ui.button("keep", `Retenir pour ${client}`, "remember", { ...context, accept: true }),
        ui.button("skip", "Non, juste ici", "remember", { ...context, accept: false }, "secondary"),
      ],
      suggestion.at,
    );
  }

  if (!last) {
    agent(
      "start",
      [ui.card("root", "Tout est prêt. Je commence par rédiger le brief à partir de ta demande.", ["row"]), ui.actions("row", ["start"]), ui.button("start", "Commencer", "generate")],
      creation.createdAt,
    );
  }

  const live = claudeJobs.find((job) => job.status === "queued" || job.status === "running") ?? (rendering ? renderJob : null);
  const composer: Conversation["composer"] = live ? "busy" : last?.status === "waiting_review" ? "feedback" : done ? "edit" : "idle";
  const preview: Conversation["preview"] = render
    ? { ...render, caption: render.kind === "video" ? "La vidéo finale" : "Le rendu final" }
    : review.video
      ? { kind: "video", src: review.video, caption: "L'essai, en qualité brouillon" }
      : review.image
        ? { kind: "image", src: review.image, caption: "Planche de la composition, à relire" }
        : null;
  const progress = { steps: PROGRESS_STEPS, current: done ? 4 : last ? PROGRESS_OF[last.step] : 0, finished: done && !!render };
  return { items, composer, liveJobId: live?.id ?? null, preview, progress };
}

/**
 * La carte du cadrage : ce que le réalisateur a compris, ses questions (réponse conseillée cochée) et ses directions
 * (la première choisie). « C'est parti » renvoie le tout : chaque réponse sous `a_<clé>`, la direction sous `family`.
 */
export function cadrageCard(cadrage: Cadrage): { components: Component[]; data: Record<string, unknown> } {
  const { understood } = cadrage;
  const summary = [`**${understood.title}**`, "", `- Pour qui : ${understood.audience}`, `- Message : ${understood.message}`, `- Ton : ${understood.tone}`].join("\n");
  const questions = cadrage.questions.map((q) => ui.question(`q_${q.key}`, q.label, q.options, q.recommended, `/answers/${q.key}`));
  const context: Record<string, unknown> = { family: bound("/family") };
  for (const q of cadrage.questions) context[`a_${q.key}`] = bound(`/answers/${q.key}`);
  const components: Component[] = [
    ui.card("root", cadrage.intro, ["understood", ...questions.map((q) => q.id), "styles", "row"]),
    ui.markdown("understood", summary),
    ...questions,
    ui.styles("styles", cadrage.styles, "/family"),
    ui.actions("row", ["go"]),
    ui.button("go", "C'est parti", "approve", context),
  ];
  return {
    components,
    data: { answers: Object.fromEntries(cadrage.questions.map((q) => [q.key, q.recommended])), family: cadrage.styles[0]?.family ?? "" },
  };
}
