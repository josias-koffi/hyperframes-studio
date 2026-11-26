# Refonte du Studio : une conversation, un aperçu, une vidéo

Ouvrir les maquettes : `refonte/maquettes/index.html` dans Chrome. Le bandeau en bas d'écran passe d'un écran à l'autre.
La suite : [`PRODUIT.md`](PRODUIT.md) (ce qui manque, A2UI), [`STRATEGIE.md`](STRATEGIE.md) (marché, licence, revenus,
serveur S3) et [`spike-a2ui/`](spike-a2ui/README.md) (spike A2UI réussi).

## 1. Constat

En novembre, la série « Community Building » (6 épisodes et le film, puis la v2 conforme à la charte) et le résumé
de 1 h 35 ont été faits **dans une conversation au terminal, sans le Studio**. Ce qui a marché là-bas :

| Au terminal | Dans le Studio aujourd'hui |
| --- | --- |
| On décrit son idée en une phrase, avec ses fichiers | Un formulaire de brief (`new-creation-form.tsx`, 932 lignes) : type, cadre, durée, slides, audience, message, notes, famille de blocs… |
| Claude propose **3 pistes** (STORYLINES.md) et on choisit | Il faut choisir un moteur, une famille de blocs ou un template avant de voir quoi que ce soit |
| **Essai d'une minute** validé avant de tout produire | Le pipeline va jusqu'au build complet avant le premier aperçu |
| Les retours se disent en langage courant, sur un moment précis | Retours par étape (brief, storyboard, médias, build), chacune sur sa page |
| Les choix validés s'accumulent (`LECONS.md`, charte) et resservent | Rien ne se retient d'une création à l'autre, sauf le contexte du projet |
| Un seul fil, du début à la livraison | 29 pages, 8 entrées de menu, jusqu'à 14 sous-pages par création |

Le Studio est propre et puissant, mais il expose sa mécanique interne (étapes, moteurs, blocs, variables, modèles)
à quelqu'un qui veut juste une vidéo.

**Ce qu'on garde :** tout le moteur. Pipeline par étapes, blocs conformes à `check`, appels structurés, escalade de
modèle, templates à variables, rendus, éditeur. Ce cadre est ce qui permet à Claude de bien faire derrière ; il
quitte simplement l'avant-scène.

## 2. Principes

1. **La conversation est l'interface.** Un seul fil par création. Les étapes du pipeline deviennent des messages
   et des cartes dans ce fil, jamais des pages.
2. **Zéro formulaire.** Claude déduit le brief de la conversation et ne pose que les questions manquantes, avec des
   réponses à cliquer et une réponse conseillée présélectionnée.
3. **On voit tôt.** Le panneau de droite montre toujours quelque chose : le brief compris, puis l'essai, puis la vidéo.
4. **Essai d'abord.** 15 à 20 s produites pour valider style et voix avant la fabrication complète (moins cher, et
   c'est la leçon n°5 de la série).
5. **Ça apprend.** Un retour qui vaut au-delà de cette vidéo devient une règle de la **marque**, réutilisée ensuite.
6. **L'expert garde tout.** Un interrupteur « Mode expert » rend l'existant : éditeur, étapes détaillées, blocs,
   templates, modèles et coûts.

## 3. Le nouveau parcours (maquettes)

| # | Écran | Ce qu'on y fait |
| --- | --- | --- |
| 1 | **Accueil** | Une zone de saisie « Qu'est-ce qu'on crée aujourd'hui ? », fichiers et dictée, marque choisie, idées à cliquer, créations en cours. |
| 2 | **Cadrage** | Claude résume ce qu'il a compris (à droite, modifiable en un clic) et pose 2 ou 3 questions à cliquer : où sera vue la vidéo, durée, voix. Puis 3 pistes de style. |
| 3 | **Plan et essai** | Le plan des scènes dans le fil, modifiable en parlant. L'essai de 20 s à droite : « C'est ça, produis » ou « Autre voix ». |
| 4 | **Retouches** | La vidéo à droite (épisodes en onglets). On clique sur l'image à un instant : le commentaire part avec son minutage. Avant/après et retour arrière dans le fil. |
| 5 | **Livraison** | Une fenêtre : quoi, formats (avec recadrage intelligent 9:16 / 1:1), sous-titres, miniatures, texte de publication, dossier de destination. |
| 6 | **Mes créations** | Toutes les créations, rangées par dossier (l'ancien « projet »), filtres par type, « Décliner » sur un modèle. |
| 7 | **Marques** | Couleurs, polices, logo, voix par défaut, règles apprises (activables), import d'une charte PDF. |
| 8 | **Réglages** | Assistant connecté, qualité (Rapide / Équilibrée / Maximale), budget, dossier de livraison, et le **mode expert**. |

Menu : **Accueil, Mes créations, Marques**, plus Réglages. Huit entrées aujourd'hui, trois demain.

## 4. Correspondance avec l'existant

| Aujourd'hui | Demain (mode simple) | Code concerné |
| --- | --- | --- |
| Projet = campagne | **Dossier** facultatif ; son contexte passe dans la marque ou la conversation | `projects` reste, renommé dans l'UI |
| Formulaire de nouvelle création | Premier message + questions à cliquer ; Claude remplit `BRIEF.json` par appel structuré | `new-creation-form.tsx` → mode expert |
| Type (vidéo, carrousel, image, réaliste) | Déduit de la demande, confirmé par une question si besoin | `creations.type` inchangé |
| Moteur / famille de blocs | Choisi par Claude ; les « 3 pistes » sont des familles ou des styles de la bibliothèque | `family-choice.tsx` → mode expert |
| Étape brief ✓ | Carte « Ce que j'ai compris » (panneau droit) | `prompts/brief.md`, `blocks.ts` |
| Étape variables ✓ (template) | « Décliner » après coup : Claude repère ce qui varie | `variables` et `iterations` inchangés |
| Étape storyboard ✓ | Carte « Plan » dans le fil | `STORYBOARD.json` |
| Médias (voix, musique) | Carte voix à écouter, réglée une fois dans la marque | `scripts/audio.mjs` |
| Images clés / plans (réaliste) | Carte de plans avec le coût affiché, budget des réglages | `shots.mjs`, budget existant |
| Build ✓ + `check` | **Essai court** puis vidéo complète ; `check` reste invisible sauf échec persistant | nouveau : build partiel des N premières scènes |
| Retours par étape (`feedback.md`) | Message dans le fil, avec minutage s'il vient de l'aperçu | `edit-request` existe déjà (`assistant-panel.tsx`) |
| Exports | Fenêtre Livraison | `renders-panel.tsx`, render-worker |
| Templates, Blocs, Assets | Mode expert ; les fichiers glissés dans le fil vont dans les assets de la création | pages conservées |
| Modèles IA, catalogue, usage | Réglages : « Qualité » choisit le jeu de modèles ; le détail en mode expert | `settings/ai`, `admin/*` |
| Éditeur | Bouton « Éditeur avancé » sur l'aperçu | `editor-shell.tsx` inchangé |
| — | **Marques** (nouveau) : charte, voix, règles apprises | nouvelle table `brands` |

## 5. Architecture fonctionnelle

- **Une conversation par création.** Nouvelle table `messages` (création, rôle, texte, `card` typée en JSON,
  minutage facultatif). Les cartes sont typées : `questions`, `pistes`, `brief`, `plan`, `progress`, `preview`,
  `diff`, `render`. L'UI ne fait qu'afficher ces cartes et renvoyer les clics comme des messages.
- **Un « réalisateur » devant le pipeline.** Un tour d'agent (Claude Code, session reprise) lit la conversation et
  décide de la suite : poser une question, lancer une étape existante, appliquer un retour. Les étapes restent des
  jobs de la file actuelle ; le réalisateur les appelle comme des outils (`brief`, `storyboard`, `media`,
  `build --scenes 1-2`, `build`, `render`). Les checkpoints actuels deviennent des cartes au lieu de pages.
- **Brief déduit.** Un appel structuré extrait `BRIEF.json` de la conversation, avec la liste des champs manquants :
  c'est elle qui génère les questions à cliquer. Les défauts conseillés viennent de la marque et du canal.
- **Marques.** Table `brands` (couleurs, polices, logo, voix, `rules[]` avec leur origine). Injectées dans chaque
  prompt (nouveau partial `brand.md`) et dans le contrôle avant rendu (généralisation de `verifier_charte.py`).
  Quand un retour vaut « pour toutes les vidéos », le réalisateur propose de l'ajouter aux règles.
- **Essai court.** Build et rendu limités aux premières scènes, en brouillon ; la validation lance le reste.
- **SSE existant** pour pousser messages et cartes ; un job en cours s'affiche comme une carte `progress`.

## 6. Plan de réalisation

| Lot | Contenu | Livre |
| --- | --- | --- |
| **0. Maquettes** | Ce dossier. Validation des visuels, ajustements. | Accord sur la direction |
| **1. Nouvelle coque** | Thème (couleurs, Inter + Instrument Serif), menu à 3 entrées, interrupteur mode expert qui range l'existant, Accueil avec zone de saisie (elle crée la création et ouvre l'ancien parcours). | L'app paraît neuve, rien ne casse |
| **2. Conversation** | Table `messages`, écran fil + aperçu, cartes branchées sur les checkpoints actuels (brief, plan, aperçu du build, retours). Le formulaire n'est plus nécessaire. | Une vidéo de bout en bout sans quitter le fil |
| **3. Cadrage intelligent** | Brief déduit, questions à cliquer, 3 pistes de style tirées des familles de blocs. | Démarrage en une phrase |
| **4. Essai d'abord** | Build et rendu partiels, choix de la voix sur l'essai. | Premier aperçu en quelques minutes |
| **5. Marques** | Table `brands`, écran Marques, règles apprises, import de charte PDF, contrôle avant rendu. | Le Studio se souvient |
| **6. Retouches et livraison** | Commentaires minutés sur l'aperçu, avant/après, versions, fenêtre Livraison avec déclinaisons de format. | Fin du parcours |

Chaque lot est livrable seul ; après le lot 1 l'ancien parcours reste accessible en mode expert jusqu'au bout.

## 7. Risques

- **Le réalisateur coûte des tours d'agent.** Garder les étapes en appels structurés bon marché ; le réalisateur ne
  fait que router. Mesurer le coût d'une création type avant et après.
- **Les séries** (plusieurs épisodes dans une création) n'existent pas dans le modèle : soit une création « série »
  qui contient des épisodes, soit un dossier par série. À trancher au lot 2.
- **Questions à cliquer trop nombreuses** : plafonner à 3 par message, toujours avec une réponse conseillée.
- **Tests** : le fil se teste avec `fake-claude.mjs`, comme aujourd'hui.

## 8. À valider de ton côté

1. La direction visuelle : fond clair chaud, accent orange, titres en Instrument Serif. On garde, ou plus sobre ?
2. Le panneau de droite toujours visible (brief, puis essai, puis vidéo), ou plein écran pour le fil au début ?
3. « Dossier » à la place de « Projet / campagne » : d'accord ?
4. Marques : une marque par client, choisie sur l'Accueil. Suffisant ?
5. Mode expert : un interrupteur global, ou un lien « Éditeur avancé » seulement ?
6. Les séries d'épisodes : à prévoir dès le lot 2 ?
