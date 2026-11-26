"use client";

import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext } from "react";
import { useExpertMode } from "@/lib/expert-mode";

/** Ce que la conversation affiche en haut de son aperçu : l'éditeur et le menu de la création (renommer, supprimer…). */
const CreationChrome = createContext<React.ReactNode>(null);
export const useCreationActions = () => useContext(CreationChrome);

/**
 * La mise en page d'une création, selon l'écran :
 * - la conversation (sa page d'accueil) prend toute la place, sans en-tête : ses actions passent en haut de l'aperçu ;
 * - une page d'étape, en mode expert : l'en-tête complet et le rail des étapes, comme avant ;
 * - une page d'étape, en mode simple : une barre fine pour revenir à la conversation.
 */
export function CreationFrame({
  base,
  name,
  header,
  rail,
  actions,
  children,
}: {
  base: string;
  name: string;
  header: React.ReactNode;
  rail: React.ReactNode;
  actions: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [expert] = useExpertMode();

  if (pathname === base) {
    return (
      <div data-fullbleed className="flex min-h-0 flex-1 flex-col">
        <CreationChrome.Provider value={actions}>{children}</CreationChrome.Provider>
      </div>
    );
  }

  if (!expert) {
    return (
      <>
        <div className="flex items-center gap-3 px-4 lg:px-6">
          <Link href={base} className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
            <ArrowLeftIcon className="size-4" />
            Retour à la conversation
          </Link>
          <span className="truncate text-sm font-medium">{name}</span>
          <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>
        </div>
        <div className="min-w-0 px-4 lg:px-6">{children}</div>
      </>
    );
  }

  return (
    <>
      {header}
      <div className="flex flex-col gap-4 px-4 lg:flex-row lg:gap-8 lg:px-6">
        {rail}
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </>
  );
}
