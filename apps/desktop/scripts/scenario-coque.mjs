#!/usr/bin/env node
// Captures de la coque, à comparer aux maquettes (refonte/maquettes) : accueil, conversation au cadrage, Mes créations,
// Clients et la page d'un client, en clair puis en sombre. Agent simulé et dossier de test (voir desktop-test.mjs).
//
//   node apps/desktop/scripts/scenario-coque.mjs
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { launchStudio } from "./desktop-test.mjs";

const { app, window, dataDir } = await launchStudio({ fresh: true });
const shots = join(dataDir, "screenshots");
mkdirSync(shots, { recursive: true });
const step = (text) => console.log(`[coque] ${text}`);

try {
  await window.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
  await window.getByRole("button", { name: "Utiliser mon abonnement Claude" }).click();
  await window.getByPlaceholder("Ex. : Nova").fill("Nova");
  await window.getByRole("button", { name: "Ajouter le client" }).click();
  await window.getByRole("link", { name: "Créer ma première vidéo" }).click();
  await window.getByLabel("Ta demande").fill("Un teaser de 15 secondes pour annoncer le lancement de notre app de mobilité.");
  await window.getByRole("button", { name: "Lancer la création" }).click();
  await window.getByRole("radiogroup", { name: "Direction visuelle" }).waitFor({ timeout: 60_000 });
  const creation = window.url();
  const [client] = await window.evaluate(() => fetch("/api/projects").then((r) => r.json()));
  step("cadrage affiché");

  const pages = [
    ["accueil", "/"],
    ["conversation", creation],
    ["creations", "/creations"],
    ["clients", "/projects"],
    ["client", `/projects/${client.id}`],
  ];
  for (const theme of ["light", "dark"]) {
    await window.evaluate((value) => localStorage.setItem("theme", value), theme);
    for (const [name, url] of pages) {
      await window.goto(new URL(url, window.url()).href);
      await window.waitForLoadState("networkidle");
      await window.waitForTimeout(600);
      await window.screenshot({ path: join(shots, `coque-${theme}-${name}.png`) });
    }
    step(`captures ${theme}`);
  }
  step(`OK : ${shots}`);
} catch (error) {
  await window.screenshot({ path: join(shots, "coque-echec.png") }).catch(() => {});
  console.error(`[coque] échec : ${error.message}`);
  process.exitCode = 1;
} finally {
  await app.close();
}
