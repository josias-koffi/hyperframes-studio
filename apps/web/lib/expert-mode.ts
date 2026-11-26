"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Le mode expert range l'existant (templates, blocs, assets, modèles, formulaire complet) derrière un interrupteur.
 * Préférence du poste, gardée dans le navigateur de la fenêtre : pas de compte, pas d'aller-retour serveur.
 */
const KEY = "studio.expert";
const EVENT = "studio:expert-mode";

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  // Une autre fenêtre de l'app a changé la préférence.
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

const read = () => window.localStorage.getItem(KEY) === "1";

export function useExpertMode(): [boolean, (on: boolean) => void] {
  // Côté serveur, le mode simple : la barre latérale se complète à l'hydratation si le mode expert est actif.
  const expert = useSyncExternalStore(subscribe, read, () => false);
  const setExpert = useCallback((on: boolean) => {
    window.localStorage.setItem(KEY, on ? "1" : "0");
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [expert, setExpert];
}
