/** Queue names shared by the API (producer) and the workers (consumers). */
export const QUEUES = {
  /** Generation steps run by the Claude Code session of the server. One job at a time. */
  claude: "studio-claude",
  /** Deterministic HyperFrames renders and snapshots: no Claude involved. */
  render: "studio-render",
  /** Les tâches d'un client hors création : l'import d'une charte. */
  client: "studio-client",
} as const;

/** Canal où une tâche de client publie son résultat (une seule fois, à la fin). */
export function clientTaskChannel(taskId: string): string {
  return `studio:client-task:${taskId}`;
}

/** Channel carrying the live events of one job. */
export function jobEventsChannel(jobId: string): string {
  return `studio:job:${jobId}:events`;
}
