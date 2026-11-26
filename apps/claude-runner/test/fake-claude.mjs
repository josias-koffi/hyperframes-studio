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
