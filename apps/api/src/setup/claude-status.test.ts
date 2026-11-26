import { describe, expect, it } from "vitest";
import { claudeStatus } from "./claude-status";

const probe = (over: Partial<Parameters<typeof claudeStatus>[0] & object> = {}) => ({
  env: {},
  platform: "linux" as NodeJS.Platform,
  version: async () => "2.3.1 (Claude Code)\n",
  exists: () => false,
  home: "/home/u",
  ...over,
});

describe("claudeStatus", () => {
  it("dit que Claude Code manque quand la commande échoue", async () => {
    expect(await claudeStatus(probe({ version: async () => Promise.reject(new Error("ENOENT")) }))).toEqual({
      installed: false,
      version: null,
      loggedIn: null,
    });
  });

  it("lit la version et le jeton d'abonnement", async () => {
    expect(await claudeStatus(probe({ env: { CLAUDE_CODE_OAUTH_TOKEN: "t" } }))).toEqual({ installed: true, version: "2.3.1", loggedIn: true });
  });

  it("trouve le fichier d'identifiants, dans CLAUDE_CONFIG_DIR s'il est donné", async () => {
    const seen: string[] = [];
    const status = await claudeStatus(probe({ env: { CLAUDE_CONFIG_DIR: "/cfg" }, exists: (p) => (seen.push(p), p === "/cfg/.credentials.json") }));
    expect(status.loggedIn).toBe(true);
    expect(seen).toEqual(["/cfg/.credentials.json"]);
  });

  it("ne sait pas sur macOS sans jeton (trousseau), dit non ailleurs", async () => {
    expect((await claudeStatus(probe({ platform: "darwin" }))).loggedIn).toBeNull();
    expect((await claudeStatus(probe())).loggedIn).toBe(false);
  });

  it("utilise CLAUDE_BIN comme le claude-runner", async () => {
    let used = "";
    await claudeStatus(probe({ env: { CLAUDE_BIN: "/opt/claude" }, version: async (bin) => ((used = bin), "1.0") }));
    expect(used).toBe("/opt/claude");
  });
});
