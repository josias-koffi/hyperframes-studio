import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BLOCK_FAMILIES, cadrageJsonSchema, cadrageSchema, parseJsonAnswer, type Cadrage, type CreationType, type TokenUsage } from "@studio/shared";
import { structuredCall, type Escalation, type ModelCallContext } from "./structured";

/** Une famille de blocs telle que le réalisateur la propose : son id, son nom, ce qu'elle donne à voir. */
export type FamilyOption = { id: string; name: string; description: string };

export const FAMILY_OPTIONS: FamilyOption[] = Object.entries(BLOCK_FAMILIES).map(([id, family]) => ({ id, ...family }));

const TYPE_NOUN: Record<CreationType, string> = { video: "une vidéo", carousel: "un carrousel", image: "une image", realistic: "une vidéo réaliste" };

export function cadrageSystemPrompt(families: readonly FamilyOption[]): string {
  return [
    "Tu es le réalisateur d'un studio de contenus pour les agences et les équipes marketing. Une personne vient de décrire sa demande en une phrase. Avant d'écrire le brief, tu la cadres avec elle, comme un collègue : tu dis ce que tu as compris, tu poses seulement les questions qui changent vraiment le résultat, et tu proposes des directions visuelles.",
    "Tu réponds uniquement par un objet JSON conforme au schéma, sans texte autour.",
    "",
    "Règles :",
    "- `intro` : une ou deux phrases chaleureuses et concrètes, au tutoiement, qui reformulent la demande. Pas de flatterie, pas d'emoji.",
    "- `understood` : le titre de travail, le public, le message à retenir et le ton, tirés de la demande et du contexte du client. N'invente aucun fait, chiffre ni promesse.",
    "- `questions` : 0 à 3 questions, seulement sur ce que la demande ne dit pas et qui change le résultat (durée, voix off ou sous-titres, appel à l'action, public…). Jamais sur le format ni le client : ils sont déjà choisis. 2 à 4 réponses courtes à cliquer, et `recommended` est celle que tu conseilles, recopiée à l'identique de `options`. `key` en minuscules (ex. `duree`, `voix`).",
    "- `styles` : 1 à 3 directions, une par famille de blocs ci-dessous, la plus adaptée en premier. `family` est l'id exact de la famille ; `name` un nom court et parlant ; `pitch` une phrase sur ce que cette direction donnera pour cette demande précise.",
    "- Écris en français naturel.",
    "",
    "# Familles de blocs disponibles",
    "",
    ...families.map((family) => `- \`${family.id}\` — ${family.name} : ${family.description}`),
    "",
    "# Forme de la réponse",
    "",
    "```json",
    JSON.stringify({
      intro: "Un teaser de 15 secondes pour lancer l'app, rythmé : je vois une accroche forte, puis le produit, puis l'appel à télécharger.",
      understood: { title: "Teaser de lancement Nova", audience: "Citadins de 25 à 40 ans", message: "Tous tes trajets dans une seule app", tone: "Direct et positif" },
      questions: [{ key: "voix", label: "Voix off ou texte seul ?", options: ["Voix off", "Texte et musique"], recommended: "Texte et musique" }],
      styles: [{ family: families[0]?.id ?? "neutral", name: "Aplats vifs", pitch: "De grands mots qui claquent sur des couleurs franches." }],
    }),
    "```",
  ].join("\n");
}

export function cadrageUserPrompt({ campaign, brief, type, format }: { campaign: string; brief: Record<string, unknown>; type: CreationType; format: string }): string {
  const request = typeof brief.message === "string" ? brief.message.trim() : JSON.stringify(brief);
  return [
    "## Client et contexte",
    "",
    campaign.trim() || "(pas de contexte)",
    "",
    "## Demande",
    "",
    request,
    "",
    `## Déjà choisi\n\n${TYPE_NOUN[type]}, ${format}.`,
    "",
    "Cadre cette demande.",
  ].join("\n");
}

/** Vérifie la réponse : le schéma, puis des familles qui existent. */
export function checkCadrage(content: string, families: readonly FamilyOption[]): { value: Cadrage | null; errors: string[] } {
  const parsed = parseJsonAnswer(content, cadrageSchema);
  if (!parsed.value) return parsed;
  const known = new Set(families.map((family) => family.id));
  const unknown = parsed.value.styles.filter((style) => !known.has(style.family)).map((style) => style.family);
  if (unknown.length) return { value: null, errors: [`styles : famille inconnue (${unknown.join(", ")}). Utilise seulement : ${[...known].join(", ")}.`] };
  return parsed;
}

export type CadrageResult = { ok: boolean; resultText: string; usage?: TokenUsage; costUsd?: number; escalation?: Escalation };

/** L'étape cadrage : un appel structuré, puis `CADRAGE.json` dans le dossier de la création. */
export async function runCadrage(
  ctx: ModelCallContext & { videoDir: string; model: string; escalationModel?: string | null },
  input: { campaign: string; brief: Record<string, unknown>; type: CreationType; format: string },
  families: readonly FamilyOption[] = FAMILY_OPTIONS,
): Promise<CadrageResult> {
  const outcome = await structuredCall(ctx, {
    label: "Cadrage",
    name: "cadrage",
    schema: cadrageJsonSchema(),
    model: ctx.model,
    escalationModel: ctx.escalationModel,
    messages: [
      { role: "system", content: cadrageSystemPrompt(families) },
      { role: "user", content: cadrageUserPrompt(input) },
    ],
    check: async (content) => checkCadrage(content, families),
  });
  if (!outcome.value) return { ok: false, resultText: `Cadrage refusé :\n- ${outcome.errors.join("\n- ")}`, usage: outcome.usage, costUsd: outcome.costUsd, escalation: outcome.escalation };
  await writeFile(join(ctx.videoDir, "CADRAGE.json"), `${JSON.stringify(outcome.value, null, 2)}\n`);
  return {
    ok: true,
    resultText: `${outcome.value.understood.title} : ${outcome.value.questions.length} question(s), ${outcome.value.styles.length} direction(s).`,
    usage: outcome.usage,
    costUsd: outcome.costUsd,
    escalation: outcome.escalation,
  };
}
