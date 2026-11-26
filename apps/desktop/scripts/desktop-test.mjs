#!/usr/bin/env node
// Lance l'app de bureau en mode test et la pilote avec Playwright :
// - dossier de données à part (STUDIO_DATA_DIR), jamais celui de la personne ;
// - agent simulé (fake-claude), et toutes les clés payantes vidées : aucun appel facturé ;
// - le studio doit répondre avec l'agent simulé, sinon le script s'arrête avant toute action.
//
//   pnpm desktop:test                 accueil (ou bienvenue) en capture, puis fermeture
//   pnpm desktop:test --fresh         repart d'un dossier de test vide
//   pnpm desktop:test --keep          garde la fenêtre ouverte (débogage), port CDP 9333
//
// Prérequis : `pnpm build` (l'app lit apps/desktop/dist, le moteur et le build standalone du front).
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";

const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repo = resolve(desktopDir, "../..");
const require = createRequire(import.meta.url);

/** Les clés qui coûtent : vidées pour le test. `.env` ne réécrit jamais une variable déjà posée, même vide. */
const PAID_KEYS = ["OPENROUTER_API_KEY", "GEMINI_API_KEY", "FAL_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "POSTIZ_API_KEY", "ANTHROPIC_API_KEY"];

/**
 * Démarre l'app de test et rend la fenêtre une fois connectée au studio.
 * `realClaude` : le vrai Claude Code de la personne (son abonnement), seulement quand elle l'a accepté ; les clés
 * payantes restent vidées quoi qu'il arrive.
 * @param {{ dataDir?: string, fresh?: boolean, debugPort?: number, realClaude?: boolean }} [options]
 */
export async function launchStudio({ dataDir = join(repo, ".data", "desktop-test"), fresh = false, debugPort, realClaude = false } = {}) {
  for (const file of ["apps/desktop/dist/main.js", "apps/desktop/dist/core.js", "apps/hf-studio/dist/main.js", "apps/web/.next/standalone/apps/web/server.js"]) {
    if (!existsSync(join(repo, file))) throw new Error(`${file} manque : lance \`pnpm build\` d'abord.`);
  }
  if (fresh) rmSync(dataDir, { recursive: true, force: true });
  mkdirSync(dataDir, { recursive: true });

  const env = {
    ...process.env,
    STUDIO_DATA_DIR: dataDir,
    ...(realClaude ? {} : { CLAUDE_BIN: join(repo, "apps/claude-runner/test/fake-claude.mjs") }),
    ...Object.fromEntries(PAID_KEYS.map((key) => [key, ""])),
  };
  const app = await electron.launch({
    executablePath: require("electron"),
    args: [desktopDir, ...(debugPort ? [`--remote-debugging-port=${debugPort}`] : [])],
    cwd: desktopDir,
    env,
    timeout: 120_000,
  });
  const window = await app.firstWindow();
  // L'app ouvre la connexion automatique puis l'accueil, servis par le front local.
  await window.waitForURL((url) => url.hostname === "127.0.0.1" && !url.pathname.startsWith("/api/"), { timeout: 120_000 });
  await window.waitForLoadState("networkidle");

  // Garde-fou : le studio doit voir l'agent simulé (« 0.0.0 (fake-claude) »), sinon on arrête avant toute action.
  const setup = await window.evaluate(() => fetch("/api/setup").then((response) => response.json()));
  if (!realClaude && !setup.claude?.version?.includes("fake-claude")) {
    await app.close();
    throw new Error(`Le studio ne voit pas l'agent simulé (version : ${setup.claude?.version ?? "aucune"}) : test arrêté avant toute action.`);
  }
  return { app, window, dataDir, setup };
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const keep = args.has("--keep");
  const { app, window, dataDir, setup } = await launchStudio({ fresh: args.has("--fresh"), debugPort: keep ? 9333 : undefined });
  const shots = join(dataDir, "screenshots");
  mkdirSync(shots, { recursive: true });
  const name = new URL(window.url()).pathname.replace(/\W+/g, "-").replace(/^-|-$/g, "") || "accueil";
  const path = join(shots, `${name}.png`);
  await window.screenshot({ path });
  console.log(`[desktop:test] ${window.url()}`);
  console.log(`[desktop:test] agent simulé vu par le studio : ${setup.claude?.installed ? "oui" : "non"} · modèles prêts : ${setup.models?.ready ? "oui" : "non"}`);
  console.log(`[desktop:test] capture : ${path}`);
  if (keep) {
    console.log("[desktop:test] fenêtre gardée ouverte (CDP sur le port 9333) ; ferme-la pour terminer.");
    await new Promise((resolveClose) => app.on("close", resolveClose));
  } else {
    await app.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`[desktop:test] ${error.message}`);
    process.exit(1);
  });
}
