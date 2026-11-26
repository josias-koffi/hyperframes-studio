#!/usr/bin/env node
// Scénario : la charte d'un client. Une couleur, une police, une règle, puis ce que l'API a enregistré et la capture
// de la page. Agent simulé et dossier de test (voir desktop-test.mjs). Aucun job n'est lancé.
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
