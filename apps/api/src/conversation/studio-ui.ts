/**
 * Les outils « studio-ui » : le code choisit QUOI montrer, ce module écrit COMMENT, en messages A2UI v1.0. Aucun modèle
 * n'écrit de JSON A2UI : la forme est garantie ici, et le rendu (catalogue « studio » de l'app web) reste le nôtre.
 * Voir refonte/spike-a2ui/README.md : identifiants de composant sans tiret (UAX #31).
 */
export const STUDIO_CATALOG_ID = "https://studio.local/catalogs/studio/v1.json";
const VERSION = "1.0";

export type A2uiMessage = Record<string, unknown> & { version: typeof VERSION };
export type Component = Record<string, unknown> & { id: string; component: string };

/** Une action renvoyée par l'interface : son nom et ses paramètres. */
export type StudioAction = "approve" | "generate" | "open" | "remember";
const event = (name: StudioAction, context: Record<string, unknown> = {}) => ({ event: { name, context } });
/** Une valeur lue dans le modèle de données de la surface au moment du clic. */
export const bound = (path: string) => ({ "@path": path });

/** Une surface complète : création, composants, et son modèle de données s'il y en a un. */
export function surface(surfaceId: string, components: Component[], dataModel?: Record<string, unknown>): A2uiMessage[] {
  return [
    { version: VERSION, createSurface: { surfaceId, catalogId: STUDIO_CATALOG_ID } },
    { version: VERSION, updateComponents: { surfaceId, components } },
    ...(dataModel ? [{ version: VERSION, updateDataModel: { surfaceId, path: "/", value: dataModel } } as A2uiMessage] : []),
  ];
}

/** Les briques, chacune un composant du catalogue « studio ». */
export const ui = {
  /** Le message de l'agent, en texte. */
  text: (id: string, text: string): Component => ({ id, component: "AgentText", text }),
  /** Une carte : une phrase d'introduction, puis ses blocs. */
  card: (id: string, intro: string, children: string[]): Component => ({ id, component: "AgentCard", intro, children }),
  markdown: (id: string, markdown: string): Component => ({ id, component: "MarkdownBlock", markdown }),
  image: (id: string, src: string, caption: string): Component => ({ id, component: "ImageBlock", src, caption }),
  video: (id: string, src: string, caption: string): Component => ({ id, component: "VideoBlock", src, caption }),
  /** Une rangée d'images (la planche du plan : une image par scène). */
  frames: (id: string, srcs: string[], caption: string): Component => ({ id, component: "FrameStrip", srcs, caption }),
  audio: (id: string, src: string, label: string): Component => ({ id, component: "AudioBlock", src, label }),
  /** Le travail en cours d'un job : l'interface suit son flux d'événements. */
  live: (id: string, jobId: string, label: string): Component => ({ id, component: "LiveJob", jobId, label }),
  /** Une rangée de boutons. */
  actions: (id: string, children: string[]): Component => ({ id, component: "ActionRow", children }),
  /** Une question à cliquer : sa réponse s'écrit dans le modèle de données, à `path`. */
  question: (id: string, label: string, options: string[], recommended: string, path: string): Component => ({
    id,
    component: "QuestionChips",
    label,
    options,
    recommended,
    value: { "@path": path },
  }),
  /** Les directions visuelles ; le choix s'écrit à `path`. */
  styles: (id: string, styles: { family: string; name: string; pitch: string }[], path: string): Component => ({
    id,
    component: "StylePicker",
    styles,
    value: { "@path": path },
  }),
  button: (id: string, label: string, action: StudioAction, context: Record<string, unknown> = {}, tone: "primary" | "secondary" = "primary"): Component => ({
    id,
    component: "ActionButton",
    label,
    tone,
    action: event(action, context),
  }),
};
