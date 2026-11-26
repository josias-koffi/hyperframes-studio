import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type ClaudeStatus = {
  /** La commande `claude` répond sur ce poste. */
  installed: boolean;
  version: string | null;
  /**
   * Connectée à un abonnement : vrai avec un jeton (`CLAUDE_CODE_OAUTH_TOKEN`) ou le fichier d'identifiants,
   * `null` quand on ne peut pas le savoir (macOS garde les identifiants dans le trousseau).
   */
  loggedIn: boolean | null;
};

type Probe = {
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  /** Lance `<bin> --version` ; rejette si la commande manque ou échoue. */
  version: (bin: string) => Promise<string>;
  exists: (path: string) => boolean;
  home: string;
};

const defaultProbe = (): Probe => ({
  env: process.env,
  platform: process.platform,
  version: (bin) =>
    new Promise((resolve, reject) => {
      execFile(bin, ["--version"], { timeout: 8000 }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
    }),
  exists: existsSync,
  home: homedir(),
});

/** Ce que l'écran de bienvenue dit de Claude Code : installé, quelle version, connecté. */
export async function claudeStatus(probe: Probe = defaultProbe()): Promise<ClaudeStatus> {
  // Le même binaire que le claude-runner.
  const bin = probe.env.CLAUDE_BIN?.trim() || "claude";
  let version: string | null = null;
  try {
    // « 2.1.332 (Claude Code) » : le numéro suffit, l'écran dit déjà de quoi il s'agit.
    version = (await probe.version(bin)).trim().split("\n")[0]?.replace(/\s*\(Claude Code\)\s*$/, "") || null;
  } catch {
    return { installed: false, version: null, loggedIn: null };
  }
  if (probe.env.CLAUDE_CODE_OAUTH_TOKEN?.trim()) return { installed: true, version, loggedIn: true };
  const configDir = probe.env.CLAUDE_CONFIG_DIR?.trim() || join(probe.home, ".claude");
  if (probe.exists(join(configDir, ".credentials.json"))) return { installed: true, version, loggedIn: true };
  return { installed: true, version, loggedIn: probe.platform === "darwin" ? null : false };
}
