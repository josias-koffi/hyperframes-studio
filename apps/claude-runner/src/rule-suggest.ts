import { parseJsonAnswer, ruleSuggestJsonSchema, ruleSuggestSchema } from "@studio/shared";
import { structuredCall, type ModelCallContext } from "./structured";

export const RULE_SUGGEST_SYSTEM = [
  "Une personne vient de faire un retour sur une création (vidéo, carrousel ou image) pour un client. Tu repères s'il contient une préférence DURABLE du client, qui vaudra pour ses prochaines créations aussi : un goût, un interdit, une contrainte de marque (« jamais de cartoon », « textes de 28 px minimum », « pas de logo dans les vidéos de formation »).",
  "Tu réponds uniquement par un objet JSON conforme au schéma, sans texte autour.",
  "",
  "Règles :",
  "- Une correction propre à cette création (une faute, un mot à changer, une scène trop longue, « remplace la photo 3 ») n'est PAS une règle : réponds `{\"rules\": []}`. C'est le cas le plus fréquent.",
  "- Au plus 2 règles, chacune une phrase courte et impérative, applicable telle quelle, sans référence à cette création.",
  "- N'ajoute pas une règle que le client a déjà (liste fournie), même reformulée.",
  "- Écris en français.",
].join("\n");

/** Les règles durables d'un retour, à proposer à la personne. Une erreur ou un refus donne une liste vide. */
export async function suggestRules(
  ctx: ModelCallContext & { model: string },
  input: { client: string; feedback: string; known: readonly string[] },
): Promise<string[]> {
  const outcome = await structuredCall(ctx, {
    label: "Règles du client",
    name: "regles",
    schema: ruleSuggestJsonSchema(),
    model: ctx.model,
    messages: [
      { role: "system", content: RULE_SUGGEST_SYSTEM },
      {
        role: "user",
        content: [
          `Client : ${input.client}`,
          "",
          "Règles déjà connues :",
          ...(input.known.length ? input.known.map((rule) => `- ${rule}`) : ["(aucune)"]),
          "",
          "Le retour :",
          input.feedback.trim(),
        ].join("\n"),
      },
    ],
    check: async (content) => parseJsonAnswer(content, ruleSuggestSchema),
  }).catch(() => null);
  return outcome?.value?.rules ?? [];
}
