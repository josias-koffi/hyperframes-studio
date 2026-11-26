#!/usr/bin/env node
// Ajoute des règles à la charte d'un client, depuis un fichier JSON : couleurs en plus, règles, logo, et règles
// importées à désactiver (par mots, ex. « logo » quand le client n'en veut pas en vidéo). Aucun appel à Claude.
// Par défaut le dossier de l'import réel (.data/desktop-real) ; `--data <dossier>` pour un autre.
//
//   node apps/desktop/scripts/scenario-regles-charte.mjs --client "Nom" --rules regles.json [--data dossier]
//
// regles.json : { "colors": [{ "name", "hex", "role" }], "rules": ["…"], "disableRulesMatching": ["logo"], "logo": null }
import { mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launchStudio } from "./desktop-test.mjs";

const arg = (name) => {
  const index = process.argv.indexOf(name);
  return index > 0 ? process.argv[index + 1] : undefined;
};
const CLIENT = arg("--client");
if (!CLIENT || !arg("--rules")) throw new Error('usage : --client "Nom" --rules regles.json [--data dossier]');
const dataDir = arg("--data") ? resolve(arg("--data")) : join(process.cwd(), ".data", "desktop-real");
const video = { colors: [], rules: [], disableRulesMatching: [], ...JSON.parse(readFileSync(resolve(arg("--rules")), "utf8")) };
const step = (text) => console.log(`[regles] ${text}`);

// L'agent n'est pas appelé : `realClaude` évite seulement le garde-fou de l'agent simulé sur ce dossier.
const { app, window } = await launchStudio({ dataDir, realClaude: true });
// Jamais de captures dans le dossier d'un vrai studio : elles vont dans .data/ du dépôt.
const shots = dataDir.includes(`${join(process.cwd(), ".data")}`) ? join(dataDir, "screenshots") : join(process.cwd(), ".data", "captures-studio-reel");
mkdirSync(shots, { recursive: true });

try {
  await window.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
  const projects = await window.evaluate(() => fetch("/api/projects").then((r) => r.json()));
  const client = projects.find((p) => p.name.trim().toLowerCase() === CLIENT.trim().toLowerCase());
  if (!client) throw new Error(`aucun client « ${CLIENT} » dans ${dataDir}`);
  const { charter } = await window.evaluate((id) => fetch(`/api/projects/${id}`).then((r) => r.json()), client.id);

  const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const at = new Date().toISOString();
  const source = `Ajoutée : ${arg("--rules").split("/").pop()}`;
  const colors = [...charter.colors, ...video.colors.filter((c) => !charter.colors.some((own) => same(own.hex, c.hex)))];
  // Seules les règles venues d'un import : celles de la personne (dont « Pas de logo… ») ne sont jamais désactivées.
  const off = (rule) => rule.source.startsWith("Importée") && video.disableRulesMatching.some((part) => rule.text.toLowerCase().includes(part.toLowerCase()));
  const rules = [
    ...charter.rules.map((rule) => (off(rule) ? { ...rule, enabled: false } : rule)),
    ...video.rules
      .filter((text) => !charter.rules.some((rule) => same(rule.text, text)))
      .map((text, index) => ({ id: `v${Date.parse(at).toString(36)}${index}`, text, enabled: true, source, at })),
  ];
  const next = { ...charter, colors, rules, ...("logo" in video ? { logo: video.logo } : {}) };
  const saved = await window.evaluate(
    ({ id, body }) => fetch(`/api/projects/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ charter: body }) }).then(async (r) => (r.ok ? r.json() : Promise.reject(new Error(await r.text())))),
    { id: client.id, body: next },
  );
  step(`couleurs : ${saved.charter.colors.map((c) => `${c.name} ${c.hex}`).join(" ; ")}`);
  step(`règles désactivées : ${saved.charter.rules.filter((r) => !r.enabled).map((r) => r.text).join(" | ") || "aucune"}`);
  step(`logo : ${saved.charter.logo ?? "aucun"}`);
  step(`règles actives : ${saved.charter.rules.filter((r) => r.enabled).length} (dont ${video.rules.length} du fichier)`);

  await window.goto(new URL(`/projects/${client.id}`, window.url()).href);
  await window.waitForLoadState("networkidle");
  if (video.rules[0]) await window.getByText(video.rules[0]).waitFor();
  await window.screenshot({ path: join(shots, "charte-regles.png"), fullPage: true });
  step("OK");
} catch (error) {
  console.error(`[regles] échec : ${error.message}`);
  process.exitCode = 1;
} finally {
  await app.close();
}
