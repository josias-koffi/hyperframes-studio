#!/usr/bin/env node
// Import RÉEL d'une charte graphique avec le vrai Claude Code (abonnement de la personne), à lancer seulement avec
// son accord : un client, le PDF de sa charte (et son logo) dans ses fichiers, puis l'import du PDF.
// Par défaut un dossier de données à part (.data/desktop-real), clés payantes vidées.
//
//   node apps/desktop/scripts/scenario-import-charte.mjs --client "Nom" --pdf charte.pdf [--logo logo.png]
//   node apps/desktop/scripts/scenario-import-charte.mjs --client "Nom" --pdf charte.pdf --data ~/.config/Framesmith [--passer-claude-code]
//
// Sur un studio existant (`--data`, fermé et sauvegardé) : pas de premier lancement, le client est repris s'il existe,
// seul le PDF est ajouté, et le moteur doit être Claude Code (sinon l'import passerait par OpenRouter).
import { mkdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { launchStudio } from "./desktop-test.mjs";

const arg = (name) => {
  const index = process.argv.indexOf(name);
  return index > 0 ? process.argv[index + 1] : undefined;
};
const CLIENT = arg("--client");
const PDF = arg("--pdf") && resolve(arg("--pdf"));
const LOGO = arg("--logo") && resolve(arg("--logo"));
if (!CLIENT || !PDF) throw new Error('usage : --client "Nom" --pdf charte.pdf [--logo logo.png] [--data dossier] [--passer-claude-code]');
const PDF_NAME = basename(PDF);
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const started = Date.now();
const step = (text) => console.log(`[charte ${Math.round((Date.now() - started) / 1000)} s] ${text}`);
const existing = arg("--data") ? resolve(arg("--data")) : null;
const { app, window, dataDir, setup } = await launchStudio({ dataDir: existing ?? join(process.cwd(), ".data", "desktop-real"), fresh: !existing, realClaude: true });
if (setup.claude?.version?.includes("fake-claude")) throw new Error("agent simulé détecté : ce scénario veut le vrai Claude");
// Jamais de captures dans le dossier d'un vrai studio : elles vont dans .data/ du dépôt.
const shots = dataDir.includes(`${join(process.cwd(), ".data")}`) ? join(dataDir, "screenshots") : join(process.cwd(), ".data", "captures-studio-reel");
mkdirSync(shots, { recursive: true });
const shot = (name) => window.screenshot({ path: join(shots, `charte-${name}.png`) });

try {
  await window.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
  step(`Claude Code ${setup.claude?.version} · connecté : ${setup.claude?.loggedIn}`);
  let client;
  if (existing) {
    const settings = await window.evaluate(() => fetch("/api/me/ai-settings").then((r) => r.json()));
    if (settings.agentBackend !== "claude-code") {
      // Seulement si la personne l'a demandé : la même route que « Utiliser mon abonnement Claude » (préférences gardées).
      if (!process.argv.includes("--passer-claude-code"))
        throw new Error(`moteur ${settings.agentBackend} : l'import passerait par OpenRouter. Passe sur Claude Code (réglages IA, ou --passer-claude-code).`);
      const status = await window.evaluate(() => fetch("/api/setup/claude-code", { method: "POST" }).then((r) => r.status));
      if (status >= 300) throw new Error(`passage sur Claude Code refusé (${status})`);
      step("moteur passé de OpenCode à Claude Code");
    }
    const projects = await window.evaluate(() => fetch("/api/projects").then((r) => r.json()));
    client =
      projects.find((p) => p.name.trim().toLowerCase() === CLIENT.trim().toLowerCase()) ??
      (await window.evaluate(
        (name) => fetch("/api/projects", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, context: "" }) }).then((r) => r.json()),
        CLIENT,
      ));
    step(`client : ${client.name} (${projects.some((p) => p.id === client.id) ? "existant" : "créé"})`);
  } else {
    await window.getByRole("button", { name: "Utiliser mon abonnement Claude" }).click();
    await window.getByPlaceholder("Ex. : Nova").fill(CLIENT);
    await window.getByRole("button", { name: "Ajouter le client" }).click();
    await window.getByRole("link", { name: "Créer ma première vidéo" }).waitFor();
    [client] = await window.evaluate(() => fetch("/api/projects").then((r) => r.json()));
  }
  const base = new URL(`/projects/${client.id}`, window.url()).href;

  // Les fichiers du client : le PDF de la charte (et le logo s'il est donné), s'ils n'y sont pas déjà.
  const files = await window.evaluate((id) => fetch(`/api/assets?projectId=${id}`).then((r) => r.json()), client.id);
  const missing = [PDF, ...(LOGO ? [LOGO] : [])].filter((path) => !files.some((f) => path.endsWith(f.filename)));
  if (missing.length) {
    await window.goto(`${base}/assets`);
    await window.waitForLoadState("networkidle");
    await window.locator('input[type="file"]').first().setInputFiles(missing);
    await window.getByText(PDF_NAME).first().waitFor({ timeout: 120_000 });
  }
  step("PDF dans les fichiers du client");

  await window.goto(base);
  await window.waitForLoadState("networkidle");
  if (LOGO) {
    await window.getByRole("button", { name: `Utiliser ${basename(LOGO)} comme logo` }).click();
    step("logo choisi");
  }

  await window.getByRole("button", { name: "Choisir" }).click();
  await window.getByRole("tab", { name: "Fichier du client" }).click();
  await window.getByRole("button", { name: new RegExp(escape(PDF_NAME)) }).click();
  await window.getByRole("button", { name: "Lancer l'import" }).click();
  step("import lancé (vrai Claude)");
  await window.getByRole("button", { name: "Appliquer à la charte" }).waitFor({ timeout: 6 * 60_000 });
  await shot("1-trouve");
  step(`trouvé : ${await window.getByRole("dialog").innerText()}`);
  await window.getByRole("button", { name: "Appliquer à la charte" }).click();
  await window.getByRole("dialog").waitFor({ state: "detached" });

  await window.reload();
  await window.waitForLoadState("networkidle");
  await shot("2-charte");
  const project = await window.evaluate((id) => fetch(`/api/projects/${id}`).then((r) => r.json()), client.id);
  step(`charte enregistrée : ${JSON.stringify(project.charter, null, 1)}`);
  step("OK");
} catch (error) {
  await shot("echec").catch(() => {});
  console.error(`[charte] échec : ${error.message}`);
  process.exitCode = 1;
} finally {
  await app.close();
}
