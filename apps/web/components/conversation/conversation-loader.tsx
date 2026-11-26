"use client";

import dynamic from "next/dynamic";

/** Le rendu A2UI s'appuie sur des custom elements : il ne s'exécute que dans la fenêtre, jamais au rendu serveur. */
export const ConversationLoader = dynamic(() => import("./conversation-view").then((mod) => mod.ConversationView), {
  ssr: false,
  loading: () => <div className="min-h-0 flex-1 animate-pulse bg-muted/40" />,
});
