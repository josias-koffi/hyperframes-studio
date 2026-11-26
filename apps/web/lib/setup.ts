/** Réponse de `GET /setup` : ce qui manque pour qu'une première création démarre. */
export type SetupStatus = {
  claude: { installed: boolean; version: string | null; loggedIn: boolean | null };
  openrouter: boolean;
  models: { ready: boolean; backend: "opencode" | "claude-code" | null; problem: string | null };
  clients: number;
  ready: boolean;
};
