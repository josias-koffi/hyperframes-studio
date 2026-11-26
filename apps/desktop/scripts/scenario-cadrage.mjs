#!/usr/bin/env node
// Scénario : une phrase sur l'accueil → la carte du réalisateur (cadrage) → « C'est parti » → le brief démarre.
// Agent simulé et dossier de test (voir desktop-test.mjs). Captures dans .data/desktop-test/screenshots/.
//
//   node apps/desktop/scripts/scenario-cadrage.mjs
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { launchStudio } from "./desktop-test.mjs";

const { app, window, dataDir } = await launchStudio({ fresh: true });
const shots = join(dataDir, "screenshots");
mkdirSync(shots, { recursive: true });
const shot = (name) => window.screenshot({ path: join(shots, `cadrage-${name}.png`) });
const step = (text) => console.log(`[scénario] ${text}`);

try {
  // Premier lancement : Claude Code (simulé) en un clic, puis un client.
  await window.getByRole("button", { name: "Utiliser mon abonnement Claude" }).click();
  await window.getByPlaceholder("Ex. : Nova").fill("Nova");
  await window.getByRole("button", { name: "Ajouter le client" }).click();
  await window.getByRole("link", { name: "Créer ma première vidéo" }).click();
  step("premier lancement fait");

  // Une phrase sur l'accueil.
  await window.getByLabel("Ta demande").fill("Un teaser de 15 secondes pour annoncer le lancement de notre app de mobilité.");
  await window.getByRole("button", { name: "Lancer la création" }).click();
  await window.getByRole("radiogroup", { name: "Direction visuelle" }).waitFor({ timeout: 60_000 });
  await shot("carte");
  step("carte du cadrage affichée");

  // Changer une réponse et la direction, puis valider.
  await window.getByRole("radio", { name: /Voix off/ }).first().click();
  await window.getByRole("radio", { name: /Magazine/ }).click();
  await window.getByRole("button", { name: "C'est parti" }).click();
  await window.getByText("✓ Le cadrage validé.").waitFor({ timeout: 30_000 });
  await shot("valide");

  // Ce que le studio a retenu : le brief porte la direction et les réponses.
  const creationId = new URL(window.url()).pathname.split("/").pop();
  const creation = await window.evaluate((id) => fetch(`/api/creations/${id}`).then((r) => r.json()), creationId);
  step(`brief : famille=${creation.brief.family}, moteur=${creation.brief.engine}, réponses=${JSON.stringify(creation.brief.cadrageAnswers)}`);
  if (creation.brief.family !== "editorial" || creation.brief.cadrageAnswers?.["Voix off ou texte seul ?"] !== "Voix off") throw new Error("le choix n'a pas été enregistré");
  step("OK");
} catch (error) {
  await shot("echec").catch(() => {});
  console.error(`[scénario] échec : ${error.message}`);
  process.exitCode = 1;
} finally {
  await app.close();
}
