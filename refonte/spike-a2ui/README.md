# Spike A2UI (2026-11-26) : verdict, on adopte

Objectif (voir `../PRODUIT.md` §3) : vérifier qu'A2UI peut porter les cartes de la conversation du Studio avec nos
propres composants, en streaming, avec des actions qui reviennent à l'agent. Agent simulé, aucun appel d'IA.

```bash
cd refonte/spike-a2ui && npm install && npm run dev   # http://localhost:5190
```

## Ce qui est construit

| Fichier | Rôle |
| --- | --- |
| `server/studio-ui.js` | Les outils « studio-ui » : `say`, `ask`, `proposeStyles`, `showPlan`, `progress`, `briefSurface`. Ils produisent les messages A2UI v1.0. Le modèle choisira l'outil et ses arguments ; il n'écrira jamais de JSON A2UI. |
| `server/director.js` | Réalisateur scripté : il reçoit le texte et les actions, appelle les outils. Dans le Studio, ce sera Claude Code avec un serveur MCP `studio-ui`. |
| `vite.config.js` | Le pont : flux SSE agent → interface, `POST /agent/message` et `POST /agent/outbound` interface → agent. Dans le Studio : l'API NestJS et le SSE des jobs. |
| `src/catalog.jsx` | Le catalogue « studio » : `AgentText`, `AgentCard`, `QuestionChips`, `PrimaryButton`, `StylePicker`, `ScenePlan`, `Progress`, `BriefCard`, dessinés avec les styles des maquettes. |
| `src/App.jsx` | Le fil (texte de la personne + surfaces de l'agent) et l'aperçu (surface `brief`). |

## Résultats, testés dans Chrome

| Point à vérifier | Résultat |
| --- | --- |
| Catalogue personnalisé en React, dans notre thème | ✓ Aucun style A2UI imposé : les cartes sont identiques aux maquettes. |
| Streaming par SSE, une surface par message de l'agent | ✓ |
| Liaison dans les deux sens | ✓ Un clic sur « Stories · 9:16 » écrit `/answers/format` sur le poste, sans aller-retour réseau. |
| Action renvoyée à l'agent avec son contexte | ✓ `{"name":"answers","context":{"format":"Stories · 9:16","duree":"2 à 3 min",…}}` |
| Mise à jour en direct d'une autre surface | ✓ Le brief à droite se remplit à chaque réponse. |
| Progression sans redessiner la carte | ✓ La barre et les étapes avancent par `updateDataModel`. |
| Sécurité : l'agent ne peut sortir du catalogue | ✓ Un message mal formé est rejeté **et l'erreur repart vers l'agent** (`VALIDATION_FAILED`), ce qui lui permet de se corriger. |

## Pièges trouvés

1. **Les identifiants de composant doivent être des identifiants UAX #31** : `q_format`, jamais `q-format`. Les
   identifiants de surface acceptent le tiret.
2. **Écrire un sous-chemin ne redessine pas un composant lié au parent** : écrire `/fields/1` ne met pas à jour un
   `BriefCard` lié à `/fields` (propriété `DynamicValue`, `@a2ui/react` 0.16.1). Il faut renvoyer la valeur entière,
   ou lier chaque composant à une feuille du modèle. À signaler en amont si ça se confirme.
3. Le paquet est lourd (≈ 620 ko minifiés, Lit inclus) : sans importance sur le poste, à surveiller pour la page de
   relecture en ligne.
4. Bibliothèques en 0.x : versions figées (`0.16.1`), rendu isolé derrière notre propre composant.

## Suite

1. Dans `apps/web` : un composant client `<AgentSurface>` et le catalogue « studio » en shadcn (relire
   `apps/web/node_modules/next/dist/docs/` avant, Next.js 16 diffère).
2. Le serveur MCP `studio-ui` exposé à Claude Code (les mêmes outils que `studio-ui.js`), puis le réalisateur dans le
   claude-runner, testé avec `fake-claude.mjs`.
3. Table `messages` et SSE existant pour transporter les messages A2UI.
