# Du prototype au produit : ce qui manque, et la place d'A2UI

Suite de `README.md`. Les maquettes montrent le parcours idéal ; ce document liste ce qu'il faut autour pour qu'une
personne qui n'est pas développeur aille de « j'ai une idée » à « c'est publié » sans aide.

## Décisions (2026-11-26)

- **Cible : un produit à vendre, pour les équipes marketing** (et les agences qui produisent pour leurs clients).
- **Tout reste sur le poste pour l'instant** : pas de service en ligne. La relecture client passe par un fichier HTML
  autonome, et les retours reviennent par un petit fichier glissé dans Studio.
- Conséquences : premier lancement guidé, Windows, licence et essai, choix de l'IA (abonnement Claude, clé de
  l'entreprise, crédits Studio à tarifer), relecture à la marque de l'agence.
- Maquettes ajoutées : 9 Bienvenue, 10 Sources, 11 En cours, 12 Relecture, 13 Côté cliente, 14 Retouche directe.

## 1. La bonne question : que s'est-il passé au terminal qui n'est pas dans les maquettes ?

En refaisant la série Community Building pas à pas (notes de production de la série), une bonne moitié du
travail ne se voit pas dans les écrans actuels :

| Fait au terminal | Visible dans les maquettes ? |
| --- | --- |
| Transcrire 4 h d'enregistrement, découper la formation par thème (`CONTENU.md`) | Non : il manque les **sources** |
| Choisir une voix parmi 4 (Ash, Voxtral, Chatterbox, Gemini), avec son coût | En partie (carte voix) |
| Générer 20 personnages à 0,07 $ dans le style d'un visuel de référence | Non : il manque les **médias générés** et leur coût |
| Masquer les visages, retirer les noms des participants | Non : il manque la **confidentialité** |
| Contrôles : textes qui débordent, chevauchements, coupes de voix, durée des MP4, charte | Non : il manque le **contrôle qualité** visible |
| Rendus de 10 à 20 min par épisode, une gate à la fois, disque à 92 % | Non : il manque la **file de travail** et l'état du poste |
| Faire valider la cliente (« j'aime bien », « robotique ») | Non : il manque la **relecture par un tiers** |
| Transformer le style trouvé en skill réutilisable (`mur-atelier`) | Non : il manque **« enregistrer ce style »** |

Ce sont ces trous, plus que l'interface, qui séparent le prototype d'un produit.

## 2. Ce qui manque, par ordre d'importance

### Indispensable (sans ça, la personne reste bloquée)

1. **Premier lancement guidé.** Aujourd'hui il faut la commande `claude` installée et connectée, git, le réseau pour
   Chrome et la CLI HyperFrames. Il faut un assistant d'installation qui vérifie chaque point, propose « Se connecter
   à Claude » en un clic (OAuth), télécharge ce qui manque, puis lance une **vidéo d'exemple en 3 minutes**.
2. **Sources.** Un panneau par création : vidéos, enregistrements, PDF, diapos, liens, notes. Claude les transcrit
   (whisper local), les découpe et en tire le contenu, comme `CONTENU.md`. C'est le cœur des résumés de formation.
3. **Travail en arrière-plan.** Une vue « En cours » (rendus, générations), une estimation de durée, la reprise après
   fermeture, une notification à la fin. Une seule tâche lourde à la fois, et l'app refuse de lancer un rendu si le
   disque ou la mémoire manquent, en le disant simplement.
4. **Coût avant d'agir.** Chaque action payante annonce son prix (« 20 personnages ≈ 1,40 $ ») et propose l'option
   gratuite quand elle existe (voix Gemini, détourage local). Budget par création, déjà dans le code.
5. **Erreurs en langage courant.** Jamais de journal brut en mode simple : « La voix a coupé la fin de la scène 13, je
   la refais » plutôt qu'une trace de `check`. Le journal reste en mode expert.
6. **Windows.** Les équipes marketing sont sous Windows ; le workspace lance aujourd'hui des scripts `sh`. Sans ça,
   pas de diffusion au-delà de ton poste.

### Ce qui rend le produit vraiment simple

7. **Édition directe légère, sans l'agent.** Tout ne doit pas passer par la conversation : corriger une faute, changer
   un mot, décaler une scène d'une seconde doit se faire en cliquant sur l'aperçu, instantanément et gratuitement.
   L'agent sert aux changements de sens ; la main sert aux retouches. C'est ce qui manque le plus aux outils
   « tout en chat ».
8. **Contrôle qualité visible.** Une pastille sur chaque version : charte ✓, textes lisibles ✓, voix nette ✓, durée ✓.
   Les outils existent déjà en vrac (`verifier_charte.py`, `ajuster_textes.py`, `verifier_chevauchements.py`) : en
   faire une étape commune du pipeline, réglée par la marque.
9. **Relecture par un tiers.** Un **fichier de relecture** (page HTML autonome, aux couleurs de l'agence) où la
   cliente regarde et commente à un instant précis, sans compte ; elle renvoie un petit fichier de retours, glissé
   dans la conversation. Un lien en ligne viendra si un service est ajouté un jour.
10. **Mémoire à trois niveaux.** Toi (préférences : « solutions gratuites d'abord »), la marque (charte, voix, règles),
    le dossier (sources, contenu, décisions). C'est l'équivalent produit de `LECONS.md` et de la mémoire de Claude.
11. **Enregistrer ce style.** Quand une direction a marché, « Enregistrer comme style maison » en fait un style
    réutilisable : règles visuelles, gabarit, voix, musique. C'est exactement ce qu'est devenu `mur-atelier`.
12. **Recettes.** Les skills HyperFrames déjà présents (`faceless-explainer`, `talking-head-recut`,
    `embedded-captions`, `music-to-video`, `product-launch-video`, `style-sampling`, `reverse-any-video`…) sont les
    « types de vidéo » du produit. L'Accueil les propose comme idées ; le réalisateur choisit la bonne recette.
    Une recette « Résumé de formation » est à écrire à partir de la série.

### Ce qui le rend complet

13. **Séries et déclinaisons** : plusieurs épisodes dans une création, déclinaisons de format, de langue (traduction et
    doublage), d'audience.
14. **Confidentialité** : floutage des visages, retrait des noms, indication claire de ce qui part dans le cloud (voix,
    images générées) et de ce qui reste sur le poste.
15. **Publication** : texte de post, miniature, sous-titres ; publication directe plus tard (non-objectif actuel).
16. **Mises à jour automatiques, licence, sauvegarde** des créations.

## 3. A2UI : oui, et voici où il se place

### Ce que c'est (version 1.0 stable depuis le 11 novembre 2026)

Un protocole ouvert (Apache-2.0, lancé par Google) : l'agent n'envoie pas de HTML mais une **description JSON
d'interface**, que l'application dessine avec **ses propres composants**, pris dans un catalogue qu'elle déclare.
Quatre messages principaux : `createSurface`, `updateComponents`, `updateDataModel` (mise à jour par chemin JSON
Pointer, idéal pour une progression), `deleteSurface`. Les clics remontent à l'agent sous forme d'`action`, avec le
modèle de données. La 1.0 ajoute des appels de fonctions dans les deux sens (`callRendererFunction`,
`callAgentFunction`). Transports : AG-UI, A2A, MCP, SSE. Rendus : React, Angular, Lit, Flutter, SwiftUI.

Côté npm : `@a2ui/react` et `@a2ui/web_core` en 0.16.1, `@a2ui/agent` en 0.2.1, `@a2ui/catalog-mcp` en 0.1.1
(tous publiés le 23 novembre 2026). La spec est stable, les bibliothèques sont encore jeunes.

### Pourquoi ça colle à la refonte

Les « cartes typées » prévues dans `README.md` §5 (questions, pistes, plan, progression, avant/après…) sont
exactement ce qu'A2UI standardise. Au lieu d'inventer notre format :

- **Notre catalogue = nos cartes.** Un catalogue `studio` déclare `QuestionChips`, `StylePicker`, `ScenePlan`,
  `VoicePicker`, `ShotGrid`, `Progress`, `BeforeAfter`, `QualityReport`, `DeliverySheet`, `BrandRule`, plus le
  catalogue de base (`Text`, `Button`, `Card`, `Row`…). Le rendu React les dessine avec nos composants shadcn :
  le look des maquettes ne dépend pas de l'agent.
- **Sûr par construction.** L'agent ne peut afficher que ce qui est dans le catalogue, jamais exécuter de code dans
  l'interface. Les fonctions sensibles (ouvrir un dossier, lancer un rendu payant) sont déclarées
  `requiresUserActivation` : seul un clic les déclenche.
- **Le streaming est natif.** Une carte `Progress` se met à jour par `updateDataModel` sur `/progress`, sans
  redessiner le fil. Les jobs SSE actuels deviennent des mises à jour de modèle.
- **Fonctions côté app.** `seekPreview(t)`, `captureFrame(t)` (le commentaire minuté), `openEditor(sceneId)`,
  `pickFiles()` : l'agent les appelle, l'app les exécute.
- **Le Studio devient utilisable depuis Claude.** A2UI se rend aussi dans les MCP Apps (Claude et Gemini sont cités
  comme hôtes). Si le réalisateur est exposé comme serveur MCP, les mêmes cartes apparaissent dans Claude Desktop :
  la conversation que tu as eue au terminal, mais avec les cartes, l'aperçu et les rendus du Studio. C'est un vrai
  atout produit, à garder pour plus tard.

### Ce qu'A2UI ne fait pas

- **Il ne rend pas l'app agentique à lui seul.** C'est un format d'affichage. L'agentique, c'est la boucle du
  réalisateur : comprendre, décider, appeler les étapes, travailler en arrière-plan, revenir avec une question.
- **Il ne dessine pas la vidéo.** L'aperçu (lecteur, commentaires sur l'image, édition directe) reste notre composant ;
  A2UI l'encadre (`VideoPreview` dans le catalogue) sans le remplacer.

### Comment l'agent produit l'A2UI

Faire écrire le JSON A2UI brut par le modèle est verbeux et fragile, surtout pour un modèle bon marché. Proposition :

```
Conversation ──▶ Réalisateur (Claude Code, session reprise)
                     │  outils MCP « studio-ui » de haut niveau :
                     │    ask(questions[]) · propose_styles(n) · show_plan() · show_preview(version)
                     │    run_step(brief|storyboard|media|build, scenes?) · render(formats) · remember(rule)
                     ▼
              serveur MCP du Studio ──▶ génère les messages A2UI (déterministes, validés par schéma)
                     │
                     ▼  SSE (transport existant)
              Front : @a2ui/react + catalogue « studio »  ──actions──▶ API ──▶ message utilisateur au réalisateur
```

Le modèle choisit **quoi** montrer (un outil, quelques arguments) ; le serveur décide **comment**, en A2UI propre.
Pour un cas imprévu, le réalisateur peut composer une surface libre avec le catalogue de base. C'est la même logique
que le moteur blocs : un modèle bon marché suffit, la forme est garantie par le code.

### Risques

- Bibliothèques en 0.x : figer les versions, isoler le rendu derrière un composant `<AgentSurface>` pour pouvoir
  changer de moteur.
- Un format de plus à maîtriser. Le surcoût par rapport à des cartes maison est faible, puisqu'il faut de toute façon
  un schéma de cartes ; le gain est l'interopérabilité (MCP Apps, autres hôtes) et un modèle de sécurité tout fait.
- À vérifier par un spike avant d'engager le lot 2 : catalogue personnalisé en React, mise à jour de modèle en
  streaming, action qui revient au réalisateur, rendu dans le thème shadcn.

## 4. Plan revu

| Lot | Contenu |
| --- | --- |
| 0 | Maquettes ✓, y compris premier lancement, sources, en cours, relecture et retouche directe. |
| 0 bis | **Spike A2UI** (2 à 3 jours) : `@a2ui/react` + 3 composants du catalogue + une action aller-retour avec `fake-claude`. Décision : on adopte, ou cartes maison au même schéma. |
| 1 | Nouvelle coque, menu à 3 entrées, mode expert, Accueil. **Premier lancement guidé.** |
| 2 | Réalisateur + outils MCP `studio-ui` + fil A2UI + aperçu. Les checkpoints actuels deviennent des cartes. |
| 3 | Sources (transcription, découpe), cadrage intelligent, recettes. |
| 4 | Essai d'abord, coût avant d'agir, file « En cours », contrôle qualité visible. |
| 5 | Marques, mémoire à trois niveaux, « enregistrer ce style ». |
| 6 | Édition directe légère, commentaires minutés, versions, livraison et déclinaisons. |
| 7 | Relecture par un tiers, séries, confidentialité, Windows. |
| Plus tard | Le Studio comme serveur MCP utilisable depuis Claude Desktop (MCP Apps + A2UI). |

## 5. Questions ouvertes

1. Modèle de vente : licence par poste, abonnement par équipe, ou crédits inclus ?
2. Les marques se partagent-elles dans une équipe (fichier de marque exporté et importé) ?
3. On lance le spike A2UI après validation de ces maquettes ?
