"use client";

import dynamic from "next/dynamic";

/** Le rendu A2UI s'appuie sur des custom elements : il ne s'exécute que dans la fenêtre, jamais au rendu serveur. */
export const ConversationLoader = dynamic(() => import("./conversation-view").then((mod) => mod.ConversationView), {
  ssr: false,
  loading: () => <div className="h-[calc(100svh-14rem)] min-h-[520px] animate-pulse rounded-2xl border bg-card" />,
});
