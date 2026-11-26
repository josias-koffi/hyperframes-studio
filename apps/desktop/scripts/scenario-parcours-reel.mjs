#!/usr/bin/env node
// Parcours complet avec le VRAI Claude Code (abonnement de la personne), à lancer seulement avec son accord :
// accueil → cadrage → brief → plan → essai → composition → rendu final, sur une vidéo muette (aucun appel OpenRouter :
// les clés payantes sont vidées). Dossier de données à part : .data/desktop-real. Captures dans son dossier screenshots.
//
//   node apps/desktop/scripts/scenario-parcours-reel.mjs
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { launchStudio } from "./desktop-test.mjs";

const MIN = 60_000;
const started = Date.now();
const elapsed = () => `${Math.round((Date.now() - started) / 1000)} s`;
const { app, window, dataDir, setup } = await launchStudio({ dataDir: join(process.cwd(), ".data", "desktop-real"), fresh: true, realClaude: true });
if (setup.claude?.version?.includes("fake-claude")) throw new Error("agent simulé détecté : ce scénario veut le vrai Claude");
const shots = join(dataDir, "screenshots");
mkdirSync(shots, { recursive: true });
const shot = (name) => window.screenshot({ path: join(shots, `${name}.png`) });
const step = (text) => console.log(`[parcours ${elapsed()}] ${text}`);

try {
  step(`Claude Code ${setup.claude?.version} · connecté : ${setup.claude?.loggedIn}`);
  await window.getByRole("button", { name: "Utiliser mon abonnement Claude" }).click();
  await window.getByPlaceholder("Ex. : Nova").fill("Nova (test)");
  await window.getByLabel(/Contexte/).fill("Application de mobilité urbaine pour les 25-40 ans. Ton direct et positif. Couleurs : orange et noir.");
  await window.getByRole("button", { name: "Ajouter le client" }).click();
  await window.getByRole("link", { name: "Créer ma première vidéo" }).click();

  await window
    .getByLabel("Ta demande")
    .fill("Un teaser vertical muet de 15 secondes, sans voix off ni musique, pour annoncer le lancement de l'application Nova : une accroche, le bénéfice principal, puis « Télécharge Nova ».");
  await window.getByRole("button", { name: "Lancer la création" }).click();
  step("demande envoyée");

  await window.getByRole("radiogroup", { name: "Direction visuelle" }).waitFor({ timeout: 4 * MIN });
  await shot("1-cadrage");
  step("cadrage reçu");
  await window.getByRole("button", { name: "C'est parti" }).click();

  await window.getByRole("button", { name: "C'est bon, on continue" }).waitFor({ timeout: 8 * MIN });
  await shot("2-plan");
  step("plan à relire");
  await window.getByRole("button", { name: "C'est bon, on continue" }).click();

  // Une vidéo longue passe par l'essai ; une vidéo courte (qui y tiendrait entière) va droit à la composition.
  const trial = window.getByRole("button", { name: "C'est ça, produis la vidéo" });
  const composition = window.getByRole("button", { name: "Valider la composition" });
  await trial.or(composition).first().waitFor({ timeout: 15 * MIN });
  if (await trial.isVisible()) {
    await shot("3-essai");
    step("essai prêt");
    await trial.click();
  } else {
    await shot("3-essai-saute");
    step("essai sauté (vidéo courte)");
  }

  await composition.waitFor({ timeout: 15 * MIN });
  await shot("4-composition");
  step("composition à relire");
  await window.getByRole("button", { name: "Valider la composition" }).click();

  await window.getByText("Je fais le rendu final").waitFor({ timeout: 2 * MIN }).then(() => step("rendu final suivi dans le fil"), () => {});
  await window.getByRole("button", { name: "Formats et téléchargement" }).waitFor({ timeout: 15 * MIN });
  await window.locator("video").first().waitFor({ timeout: 5 * MIN });
  await shot("5-livraison");
  step("vidéo finale livrée");

  const creationId = new URL(window.url()).pathname.split("/").pop();
  const jobs = await window.evaluate((id) => fetch(`/api/creations/${id}/jobs`).then((r) => r.json()), creationId);
  for (const job of [...jobs].reverse()) step(`  ${job.kind}/${job.step ?? "-"} : ${job.status}${job.model ? ` (${job.model})` : ""}`);
  step("OK");
} catch (error) {
  await shot("echec").catch(() => {});
  console.error(`[parcours ${elapsed()}] échec : ${error.message}`);
  process.exitCode = 1;
} finally {
  await app.close();
}
