// Les outils « studio-ui » côté serveur : le réalisateur choisit QUOI montrer (un appel, quelques arguments),
// ce module décide COMMENT, en messages A2UI v1.0 déterministes. Le modèle n'écrit jamais de JSON A2UI brut.

export const CATALOG_ID = "https://studio.local/catalogs/studio/v1.json";
const V = "1.0";

let seq = 0;
const nextId = (prefix) => `${prefix}-${++seq}`;

const surface = (surfaceId, components, dataModel) => [
  { version: V, createSurface: { surfaceId, catalogId: CATALOG_ID } },
  { version: V, updateComponents: { surfaceId, components } },
  ...(dataModel ? [{ version: V, updateDataModel: { surfaceId, path: "/", value: dataModel } }] : []),
];

const event = (name, context = {}) => ({ event: { name, context } });

/** Un message texte de l'agent, sans interaction. */
export function say(text) {
  const id = nextId("say");
  return { surfaceId: id, messages: surface(id, [{ id: "root", component: "AgentText", text }]) };
}

/** Questions à cliquer, avec une réponse conseillée présélectionnée. */
export function ask(intro, questions) {
  const id = nextId("ask");
  const answers = Object.fromEntries(questions.map((q) => [q.key, q.recommended]));
  const components = [
    { id: "root", component: "AgentCard", intro, children: questions.map((q) => `q_${q.key}`).concat("go") },
    ...questions.map((q) => ({
      id: `q_${q.key}`,
      component: "QuestionChips",
      label: q.label,
      options: q.options,
      recommended: q.recommended,
      value: { "@path": `/answers/${q.key}` },
    })),
    {
      id: "go",
      component: "PrimaryButton",
      label: "C'est bon",
      action: event("answers", Object.fromEntries(questions.map((q) => [q.key, { "@path": `/answers/${q.key}` }]))),
    },
  ];
  return { surfaceId: id, messages: surface(id, components, { answers }) };
}

/** Trois directions visuelles à choisir. */
export function proposeStyles(intro, styles) {
  const id = nextId("styles");
  const components = [
    { id: "root", component: "AgentCard", intro, children: ["picker"] },
    { id: "picker", component: "StylePicker", styles, action: event("style", { style: { "@path": "/picked" } }), picked: { "@path": "/picked" } },
  ];
  return { surfaceId: id, messages: surface(id, components, { picked: styles[0].key }) };
}

/** Le plan des scènes, à valider. */
export function showPlan(intro, scenes) {
  const id = nextId("plan");
  const components = [
    { id: "root", component: "AgentCard", intro, children: ["plan", "ok"] },
    { id: "plan", component: "ScenePlan", scenes },
    { id: "ok", component: "PrimaryButton", label: "Faire un essai de 20 s", action: event("plan-ok") },
  ];
  return { surfaceId: id, messages: surface(id, components) };
}

/** Une progression mise à jour par updateDataModel, sans redessiner la carte. */
export function progress(intro, steps) {
  const id = nextId("progress");
  const components = [
    { id: "root", component: "AgentCard", intro, children: ["p"] },
    { id: "p", component: "Progress", steps: { "@path": "/steps" }, percent: { "@path": "/percent" } },
  ];
  const data = { steps: steps.map((label) => ({ label, done: false })), percent: 0 };
  return {
    surfaceId: id,
    messages: surface(id, components, data),
    tick: (i, percent) => [
      { version: V, updateDataModel: { surfaceId: id, path: "/steps", value: data.steps.map((s, j) => ({ ...s, done: j <= i })) } },
      { version: V, updateDataModel: { surfaceId: id, path: "/percent", value: percent } },
    ],
  };
}

/** Le panneau de droite « ce que j'ai compris » : une seule surface, mise à jour champ par champ. */
export const BRIEF_ID = "brief";
export function briefSurface(brief) {
  return surface(BRIEF_ID, [{ id: "root", component: "BriefCard", fields: { "@path": "/fields" }, title: { "@path": "/title" } }], brief);
}
export function briefUpdate(path, value) {
  return [{ version: V, updateDataModel: { surfaceId: BRIEF_ID, path, value } }];
}
