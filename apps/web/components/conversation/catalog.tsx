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
import { cn } from "@/lib/utils";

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
      <video src={props.src} controls className="mx-auto max-h-96 w-auto max-w-full rounded-xl border bg-black" />
      <figcaption className="text-xs text-muted-foreground">{props.caption}</figcaption>
    </figure>
  ),
);

/** La planche du plan : une vignette par scène, dans l'ordre. */
const FrameStrip = createComponentImplementation(
  { name: "FrameStrip", schema: z.object({ srcs: z.array(z.string()), caption: S.DynamicString }) },
  ({ props }) => (
    <figure className="space-y-1.5">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {props.srcs.map((src: string, index: number) => (
          // eslint-disable-next-line @next/next/no-img-element -- image du plan, servie par l'API
          <img key={src} src={src} alt={`Scène ${index + 1}`} className="h-40 w-auto shrink-0 rounded-lg border" />
        ))}
      </div>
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

/** Une question du réalisateur : des réponses à cliquer, la conseillée signalée ; le choix s'écrit dans le modèle. */
const QuestionChips = createComponentImplementation(
  {
    name: "QuestionChips",
    schema: z.object({ label: S.DynamicString, options: z.array(z.string()), recommended: z.string().optional(), value: S.DynamicString }),
  },
  ({ props }) => (
    <div className="space-y-2 border-t pt-3 first:border-t-0 first:pt-0">
      <p className="text-[12.5px] text-muted-foreground">{props.label}</p>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={props.label}>
        {props.options.map((option: string) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={props.value === option}
            onClick={() => props.setValue(option)}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-full border px-3.5 text-[13px] transition-colors",
              props.value === option ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {option}
            {option === props.recommended && <span className={cn("text-[10.5px] font-semibold", props.value === option ? "text-rec-foreground/80" : "text-rec")}>conseillé</span>}
          </button>
        ))}
      </div>
    </div>
  ),
);

/** Les directions visuelles proposées ; la choisie est encadrée. */
const StylePicker = createComponentImplementation(
  {
    name: "StylePicker",
    schema: z.object({ styles: z.array(z.object({ family: z.string(), name: z.string(), pitch: z.string() })), value: S.DynamicString }),
  },
  ({ props }) => (
    <div className="space-y-2 border-t pt-3">
      <p className="text-[12.5px] text-muted-foreground">Quelle direction te parle ?</p>
      <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Direction visuelle">
        {props.styles.map((style: { family: string; name: string; pitch: string }, index: number) => (
          <button
            key={style.family}
            type="button"
            role="radio"
            aria-checked={props.value === style.family}
            onClick={() => props.setValue(style.family)}
            className={cn(
              "rounded-xl border-[1.5px] bg-card p-1.5 text-left transition-shadow",
              props.value === style.family ? "border-primary shadow-raised" : "hover:border-input",
            )}
          >
            <span className={cn("block aspect-[16/10] rounded-lg", STYLE_TONES[index % STYLE_TONES.length])} />
            <span className="block px-1 pt-2 text-[13px] font-semibold">{style.name}</span>
            <span className="block px-1 pb-1 text-[11.5px] leading-snug text-muted-foreground">{style.pitch}</span>
          </button>
        ))}
      </div>
    </div>
  ),
);

/** Des vignettes de couleur pour distinguer les directions, en attendant leurs aperçus réels. */
const STYLE_TONES = ["bg-linear-to-br from-amber-100 to-amber-300", "bg-linear-to-br from-emerald-900 to-emerald-400", "bg-linear-to-br from-violet-300 to-indigo-900"];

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
  FrameStrip,
  AudioBlock,
  LiveJob,
  QuestionChips,
  StylePicker,
  ActionRow,
  ActionButton,
]);
