// Réalisateur simulé : il joue le rôle de l'agent (Claude Code + outils MCP « studio-ui ») de façon scriptée,
// pour tester le protocole sans consommer de quota. Il reçoit les messages et les actions, renvoie de l'A2UI.
import { ask, briefSurface, briefUpdate, progress, proposeStyles, say, showPlan } from "./studio-ui.js";

const FIELDS = ["Pour qui", "Format", "Durée", "Voix", "Style"];

export function createDirector(send) {
  const state = { step: "idle" };
  const emit = (built) => send(built.messages);
  // A2UI 0.16 : un composant lié à /fields ne se redessine pas quand on écrit /fields/1. On renvoie le tableau.
  let fields = [];
  const setField = (label, value) => {
    fields = fields.map((f) => (f.label === label ? { label, value, fresh: true } : f));
    send(briefUpdate("/fields", fields));
  };

  return {
    async onUserText(text) {
      if (state.step !== "idle") {
        emit(say(`Noté : « ${text} ». Je l'applique à la suite.`));
        return;
      }
      state.step = "cadrage";
      fields = FIELDS.map((label) => ({ label, value: label === "Pour qui" ? "Les participants" : "…", fresh: false }));
      send(briefSurface({ title: "Résumé animé de la formation", fields }));
      await wait(500);
      emit(say("J'ai lu ta demande : une série courte, un épisode par thème. Trois réglages avant de commencer."));
      await wait(400);
      emit(
        ask("J'ai présélectionné ce qui me semble le mieux :", [
          { key: "format", label: "Où sera-t-elle vue ?", options: ["LinkedIn · 16:9", "Stories · 9:16", "Fil · 1:1"], recommended: "LinkedIn · 16:9" },
          { key: "duree", label: "Durée par épisode", options: ["1 min", "2 à 3 min", "Un film de 15 min"], recommended: "2 à 3 min" },
          { key: "voix", label: "Voix", options: ["Voix off chaleureuse", "Sous-titres seuls", "Ma propre voix"], recommended: "Voix off chaleureuse" },
        ]),
      );
    },

    async onAction(action) {
      const ctx = action.context ?? {};
      if (action.name === "answers") {
        setField("Format", ctx.format);
        setField("Durée", ctx.duree);
        setField("Voix", ctx.voix);
        await wait(500);
        emit(
          proposeStyles("Trois directions visuelles, dans les couleurs de ta marque. Laquelle te parle ?", [
            { key: "atelier", name: "Mur d'atelier", desc: "Post-its, feutre, fait main", tone: "c" },
            { key: "edito", name: "Éditorial", desc: "Grands chiffres, typo nette", tone: "d" },
            { key: "perso", name: "Personnages", desc: "Illustrations, scènes de vie", tone: "f" },
          ]),
        );
      } else if (action.name === "style") {
        const names = { atelier: "Mur d'atelier", edito: "Éditorial", perso: "Personnages" };
        setField("Style", names[ctx.style] ?? ctx.style);
        await wait(600);
        emit(
          showPlan("Voici le plan de l'épisode 1. Le texte de la voix vient de la formation.", [
            { title: "Accroche : « Et si on arrêtait de parler à nos clients ? »", seconds: 12 },
            { title: "Audience ou communauté : le tableau", seconds: 24 },
            { title: "Les 3 signes d'une vraie communauté", seconds: 28 },
            { title: "Quiz : vrai ou faux ?", seconds: 18 },
          ]),
        );
      } else if (action.name === "plan-ok") {
        const p = progress("Je fabrique l'essai de 20 s :", ["Voix enregistrée", "Animations calées sur les mots", "Contrôle qualité", "Rendu de l'essai"]);
        emit(p);
        for (let i = 0; i < 4; i++) {
          await wait(900);
          send(p.tick(i, Math.round(((i + 1) / 4) * 100)));
        }
        emit(say("L'essai est prêt. (Dans le vrai Studio, il s'affiche à droite, dans le lecteur.)"));
      }
    },
  };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
