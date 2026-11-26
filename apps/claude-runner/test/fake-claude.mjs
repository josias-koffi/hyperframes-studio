#!/usr/bin/env node
// Stand-in for the `claude` binary: prints a canned stream-json session.
// FAKE_CLAUDE_MODE=fail exits non-zero after an error result; =linger never exits after its result.
// `--version` : le nom qui permet aux tests (pnpm desktop:test, écran de bienvenue) de savoir qu'ils tournent sans Claude.
if (process.argv.includes("--version")) {
  process.stdout.write("0.0.0 (fake-claude)\n");
  process.exit(0);
}
// Un appel structuré du cadrage (`--json-schema` avec `understood`) : une réponse type, pour tester la carte sans quota.
const schemaIndex = process.argv.indexOf("--json-schema");
if (schemaIndex >= 0 && process.argv[schemaIndex + 1]?.includes("understood")) {
  const cadrage = {
    intro: "Réponse simulée : un teaser court et rythmé, je te propose deux réglages et deux directions.",
    understood: { title: "Teaser (simulé)", audience: "Le public du client", message: "Le message clé de la demande", tone: "Direct et positif" },
    questions: [
      { key: "voix", label: "Voix off ou texte seul ?", options: ["Voix off", "Texte et musique"], recommended: "Texte et musique" },
      { key: "duree", label: "Durée", options: ["10 s", "15 s", "30 s"], recommended: "15 s" },
    ],
    styles: [
      { family: "neutral", name: "Aplats vifs", pitch: "De grands mots sur des couleurs franches." },
      { family: "editorial", name: "Magazine", pitch: "Papier, empattements et mouvements posés." },
    ],
  };
  process.stdout.write(`${JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "", structured_output: cadrage, total_cost_usd: 0 })}\n`);
  process.exit(0);
}
// L'import d'une charte (schéma avec `summary`) et le repérage des règles d'un retour (schéma avec seulement `rules`).
const schema = schemaIndex >= 0 ? process.argv[schemaIndex + 1] : "";
const structured = (output) => {
  process.stdout.write(`${JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "", structured_output: output, total_cost_usd: 0 })}\n`);
  process.exit(0);
};
if (schema.includes("summary") && schema.includes("fonts")) {
  structured({
    colors: [
      { name: "Vert principal", hex: "#00965A", role: "dominante" },
      { name: "Jaune", hex: "#F5C400", role: "accents" },
    ],
    fonts: [{ name: "Open Sans", usage: "textes" }],
    rules: ["Logo toujours sur fond blanc"],
    summary: "Réponse simulée : deux couleurs, une police et une règle.",
  });
}
// Le brief du moteur blocs (schéma avec `keyMessage`) : de quoi atteindre sa relecture et y laisser un retour.
if (schema.includes("keyMessage")) {
  structured({
    title: "Teaser (simulé)",
    objective: "Annoncer le lancement.",
    audience: "Le public du client.",
    keyMessage: "Le message clé de la demande.",
    points: ["Une accroche", "Le bénéfice principal"],
    callToAction: "Télécharge l'app",
    tone: "Direct et positif",
    audio: { voice: false, music: null },
    assumptions: [],
  });
}
if (schema.includes("rules") && !schema.includes("summary")) {
  // Simulé : une règle quand le retour dit « jamais » ou « toujours », aucune sinon.
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  structured({ rules: /jamais|toujours/i.test(input) ? ["Jamais de personnages cartoon"] : [] });
}
const mode = process.env.FAKE_CLAUDE_MODE ?? "ok";
const lines = [
  { type: "system", subtype: "init", session_id: "sess-1", model: "fake" },
  { type: "assistant", message: { content: [{ type: "text", text: `args:${process.argv.slice(2).join(" ")}` }] } },
  { type: "assistant", message: { content: [{ type: "tool_use", name: "Write", input: { file_path: "BRIEF.md" } }] } },
  mode !== "fail"
    ? { type: "result", subtype: "success", is_error: false, session_id: "sess-1", result: "Brief écrit", num_turns: 2 }
    : { type: "result", subtype: "error_during_execution", is_error: true, session_id: "sess-1" },
];
for (const line of lines) process.stdout.write(`${JSON.stringify(line)}\n`);
if (mode === "fail") {
  process.stderr.write("boom\n");
  process.exit(1);
}
if (mode === "linger") setInterval(() => {}, 1000);
