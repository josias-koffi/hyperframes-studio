#!/usr/bin/env node
// Scénario : la charte d'un client. Une couleur, une police, une règle, puis un import de texte relu et appliqué.
// (La règle apprise dans un retour demande une étape en relecture : l'agent simulé n'en produit pas, elle est testée
// dans process-job.test.ts.) Agent simulé et dossier de test (voir desktop-test.mjs) : aucun appel réel.
//
//   node apps/desktop/scripts/scenario-charte.mjs
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { launchStudio } from "./desktop-test.mjs";

const { app, window, dataDir } = await launchStudio({ fresh: true });
const shots = join(dataDir, "screenshots");
mkdirSync(shots, { recursive: true });
const shot = (name) => window.screenshot({ path: join(shots, `charte-${name}.png`) });
const step = (text) => console.log(`[charte] ${text}`);

try {
  await window.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
  await window.getByRole("button", { name: "Utiliser mon abonnement Claude" }).click();
  await window.getByPlaceholder("Ex. : Nova").fill("Nova");
  await window.getByRole("button", { name: "Ajouter le client" }).click();
  await window.getByRole("link", { name: "Créer ma première vidéo" }).waitFor();
  const [client] = await window.evaluate(() => fetch("/api/projects").then((r) => r.json()));
  await window.goto(new URL(`/projects/${client.id}`, window.url()).href);
  await window.waitForLoadState("networkidle");
  await shot("vide");

  // Couleurs : la première ligne proposée, renommée, puis enregistrée.
  const colors = window.locator("section", { has: window.getByRole("heading", { name: "Couleurs" }) });
  await colors.getByRole("button", { name: "Modifier" }).click();
  await colors.getByLabel("Nom").fill("Vert principal");
  await colors.getByLabel(/^Couleur /).fill("#00965a");
  await colors.getByRole("button", { name: "Enregistrer" }).click();
  await colors.getByText("#00965A").waitFor();
  step("couleur enregistrée");

  const fonts = window.locator("section", { has: window.getByRole("heading", { name: "Typographie" }) });
  await fonts.getByRole("button", { name: "Modifier" }).click();
  await fonts.getByLabel("Police").fill("Open Sans Bold");
  await fonts.getByRole("button", { name: "Enregistrer" }).click();
  await fonts.getByText("Open Sans Bold").waitFor();
  step("police enregistrée");

  await window.getByLabel("Nouvelle règle").fill("Textes de 28 px minimum");
  await window.getByRole("button", { name: "Ajouter", exact: true }).click();
  await window.getByText("Textes de 28 px minimum").waitFor();
  step("règle ajoutée");

  // Rechargée, la page relit ce que l'API a gardé.
  await window.reload();
  await window.waitForLoadState("networkidle");
  await window.getByText("Textes de 28 px minimum").waitFor();
  await shot("remplie");
  const project = await window.evaluate((id) => fetch(`/api/projects/${id}`).then((r) => r.json()), client.id);
  step(`charte : ${JSON.stringify({ colors: project.charter.colors, fonts: project.charter.fonts, rules: project.charter.rules.map((r) => r.text) })}`);
  if (project.charter.colors[0]?.hex !== "#00965a" || project.charter.rules[0]?.text !== "Textes de 28 px minimum") throw new Error("la charte n'a pas été enregistrée");

  // Import : du texte collé, lu par l'agent simulé, relu puis appliqué.
  await window.getByRole("button", { name: "Choisir" }).click();
  await window.getByRole("tab", { name: "Texte" }).click();
  await window.getByLabel("Texte de la charte").fill("Charte Nova : vert principal #00965A, jaune #F5C400 pour les accents, Open Sans pour les textes. Logo toujours sur fond blanc.");
  await window.getByRole("button", { name: "Lancer l'import" }).click();
  await window.getByRole("button", { name: "Appliquer à la charte" }).waitFor({ timeout: 60_000 });
  await shot("import");
  await window.getByRole("button", { name: "Appliquer à la charte" }).click();
  await window.getByRole("dialog").waitFor({ state: "detached" });
  await window.locator("li p", { hasText: /^Logo toujours sur fond blanc$/ }).waitFor();
  step("import appliqué");

  await window.goto(new URL(`/projects/${client.id}`, window.url()).href);
  await window.waitForLoadState("networkidle");
  await shot("apres");
  await window.evaluate(() => localStorage.setItem("theme", "dark"));
  await window.reload();
  await window.waitForLoadState("networkidle");
  await shot("sombre");
  step("OK");
} catch (error) {
  await shot("echec").catch(() => {});
  console.error(`[charte] échec : ${error.message}`);
  process.exitCode = 1;
} finally {
  await app.close();
}
