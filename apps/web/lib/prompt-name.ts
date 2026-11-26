/** Un nom lisible tiré d'une demande en langage courant : ses premiers mots, sous la limite de l'API (120). */
export function nameFromPrompt(text: string): string {
  const words = text.replace(/\s+/g, " ").trim().split(" ").slice(0, 7).join(" ");
  const clipped = words.length > 60 ? `${words.slice(0, 59).trimEnd()}…` : words;
  return clipped.charAt(0).toUpperCase() + clipped.slice(1);
}
