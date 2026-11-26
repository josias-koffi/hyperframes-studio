"use client";

// Le catalogue « studio » : les seuls composants qu'une carte de l'agent peut afficher (voir apps/api/src/conversation/
// studio-ui.ts, qui les produit). Le rendu est le nôtre, en shadcn ; l'agent ne fournit que des données et des actions.
import { createComponentImplementation } from "@a2ui/react";
import { Catalog } from "@a2ui/web_core";
import { CommonSchemas as S } from "@a2ui/web_core/v1_0";
import { LoaderIcon } from "lucide-react";
import { createContext, useContext, useEffect, useState } from "react";
// A2UI s'appuie sur zod 3 ; l'app est en zod 4. L'alias partage l'instance d'A2UI.
import { z } from "zod3";
import { Markdown } from "@/components/project/markdown";
import { Button } from "@/components/ui/button";
import type { JobStreamMessage } from "@/lib/api";

export const STUDIO_CATALOG_ID = "https://studio.local/catalogs/studio/v1.json";

/** Ce que la vue offre aux composants : recharger le fil quand un job se termine. */
export const ConversationContext = createContext<{ refresh: () => void }>({ refresh: () => {} });

type Child = string | { id: string; basePath?: string };
const childId = (c: Child) => (typeof c === "string" ? c : c.id);
const childBase = (c: Child) => (typeof c === "string" ? undefined : c.basePath);

const AgentText = createComponentImplementation({ name: "AgentText", schema: z.object({ text: S.DynamicString }) }, ({ props }) => (
  <p className="pt-1 text-[14.5px] leading-relaxed whitespace-pre-line">{props.text}</p>
));

const AgentCard = createComponentImplementation(
  { name: "AgentCard", schema: z.object({ intro: S.DynamicString, children: S.ChildList }) },
  ({ props, buildChild }) => (
    <div className="space-y-3 pt-1">
      {props.intro && <p className="text-[14.5px] leading-relaxed">{props.intro}</p>}
      <div className="space-y-3 rounded-2xl border bg-card p-4 shadow-surface">
        {(props.children ?? []).map((c: Child) => (
          <div key={childId(c)}>{buildChild(childId(c), childBase(c))}</div>
        ))}
      </div>
    </div>
  ),
);

const MarkdownBlock = createComponentImplementation({ name: "MarkdownBlock", schema: z.object({ markdown: S.DynamicString }) }, ({ props }) => (
  <div className="max-h-96 overflow-y-auto rounded-xl bg-muted/50 p-3 text-sm">
    <Markdown source={props.markdown ?? ""} />
  </div>
));

const ImageBlock = createComponentImplementation(
  { name: "ImageBlock", schema: z.object({ src: S.DynamicString, caption: S.DynamicString }) },
  ({ props }) => (
    <figure className="space-y-1.5">
      {/* eslint-disable-next-line @next/next/no-img-element -- fichier du dossier de la création, servi par l'API */}
      <img src={props.src} alt={props.caption} className="w-full rounded-xl border" />
      <figcaption className="text-xs text-muted-foreground">{props.caption}</figcaption>
    </figure>
  ),
);

const VideoBlock = createComponentImplementation(
  { name: "VideoBlock", schema: z.object({ src: S.DynamicString, caption: S.DynamicString }) },
  ({ props }) => (
    <figure className="space-y-1.5">
      <video src={props.src} controls className="w-full rounded-xl border bg-black" />
      <figcaption className="text-xs text-muted-foreground">{props.caption}</figcaption>
    </figure>
  ),
);

const AudioBlock = createComponentImplementation(
  { name: "AudioBlock", schema: z.object({ src: S.DynamicString, label: S.DynamicString }) },
  ({ props }) => (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">{props.label}</p>
      <audio src={props.src} controls className="w-full" />
    </div>
  ),
);

/** Le travail en cours : la dernière chose que Claude dit ou fait, en direct, puis le fil se recharge à la fin. */
const LiveJob = createComponentImplementation(
  { name: "LiveJob", schema: z.object({ jobId: S.DynamicString, label: S.DynamicString }) },
  ({ props }) => {
    const { refresh } = useContext(ConversationContext);
    const [line, setLine] = useState<string | null>(null);
    useEffect(() => {
      if (!props.jobId) return;
      const source = new EventSource(`/api/jobs/${props.jobId}/events`);
      source.onmessage = (message) => {
        const data = JSON.parse(message.data) as JobStreamMessage;
        const event = data.event;
        if (event?.kind === "text" && event.text.trim()) setLine(event.text.trim().split("\n")[0].slice(0, 160));
        else if (event?.kind === "tool") setLine(event.summary);
        if (data.status && data.status !== "running" && data.status !== "queued") {
          source.close();
          refresh();
        }
      };
      return () => source.close();
    }, [props.jobId, refresh]);
    return (
      <div className="flex items-start gap-2.5 text-sm text-muted-foreground">
        <LoaderIcon className="mt-0.5 size-4 shrink-0 animate-spin text-rec" />
        <span className="min-w-0 truncate">{line ?? "Ça démarre…"}</span>
      </div>
    );
  },
);

const ActionRow = createComponentImplementation(
  { name: "ActionRow", schema: z.object({ children: S.ChildList }) },
  ({ props, buildChild }) => (
    <div className="flex flex-wrap gap-2 pt-1">
      {(props.children ?? []).map((c: Child) => (
        <span key={childId(c)}>{buildChild(childId(c), childBase(c))}</span>
      ))}
    </div>
  ),
);

const ActionButton = createComponentImplementation(
  { name: "ActionButton", schema: z.object({ label: S.DynamicString, tone: z.enum(["primary", "secondary"]).optional(), action: S.Action }) },
  ({ props }) => (
    <Button size="sm" variant={props.tone === "secondary" ? "outline" : "default"} onClick={() => props.action()}>
      {props.label}
    </Button>
  ),
);

export const studioCatalog = new Catalog(STUDIO_CATALOG_ID, "1.0", [
  AgentText,
  AgentCard,
  MarkdownBlock,
  ImageBlock,
  VideoBlock,
  AudioBlock,
  LiveJob,
  ActionRow,
  ActionButton,
]);
