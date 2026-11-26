/** Le corps de « approve » : après le cadrage, la direction (`family`) et chaque réponse (`a_<clé>`). */
export function approveBody(context: Record<string, unknown>): Record<string, unknown> {
  if (typeof context.family !== "string" || !context.family) return {};
  const answers = Object.fromEntries(
    Object.entries(context).flatMap(([key, value]) => (key.startsWith("a_") && typeof value === "string" ? [[key.slice(2), value]] : [])),
  );
  return { cadrage: { family: context.family, answers } };
}
