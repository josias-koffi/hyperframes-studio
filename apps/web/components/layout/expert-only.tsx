"use client";

import { useExpertMode } from "@/lib/expert-mode";

/** N'affiche son contenu qu'en mode expert (étapes détaillées, outils de l'atelier). */
export function ExpertOnly({ children }: { children: React.ReactNode }) {
  const [expert] = useExpertMode();
  return expert ? <>{children}</> : null;
}
