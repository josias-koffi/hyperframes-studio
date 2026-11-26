"use client";

import { A2uiSurface } from "@a2ui/react";
import { MessageProcessor } from "@a2ui/web_core";
import { ArrowUpIcon, LoaderIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { clientApi } from "@/lib/api";
import { approveBody } from "@/lib/approve-body";
import { cn } from "@/lib/utils";
import { ConversationContext, studioCatalog } from "./catalog";

type Item =
  | { kind: "user"; id: string; text: string; at: string }
  | { kind: "agent"; id: string; surfaceId: string; messages: unknown[]; at: string };

type Surface = React.ComponentProps<typeof A2uiSurface>["surface"];

type Conversation = {
  items: Item[];
  composer: "feedback" | "edit" | "busy" | "idle";
  liveJobId: string | null;
  preview: { kind: "video" | "image"; src: string; caption: string } | null;
};

const PLACEHOLDER: Record<Conversation["composer"], string> = {
  feedback: "Ce qu'il faut changer à cette étape…",
  edit: "Une retouche ? Décris-la…",
  busy: "Claude travaille, attends la fin de l'étape…",
  idle: "Utilise les boutons du fil pour continuer.",
};

/**
 * La création en conversation : à gauche le fil (la demande, chaque étape en carte A2UI, les retours), à droite
 * l'aperçu. Les cartes viennent de `GET /creations/:id/conversation` ; leurs actions appellent les routes existantes.
 */
export function ConversationView({ creationId }: { creationId: string }) {
  const router = useRouter();
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const threadRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    try {
      setConversation(await clientApi<Conversation>(`/creations/${creationId}/conversation`));
      // L'en-tête (état, étapes) suit.
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    }
  }, [creationId, router]);

  // Premier chargement : l'état arrive dans le rappel de la requête, pas pendant l'effet.
  useEffect(() => {
    let alive = true;
    clientApi<Conversation>(`/creations/${creationId}/conversation`)
      .then((loaded) => alive && setConversation(loaded))
      .catch((error: Error) => toast.error(error.message));
    return () => {
      alive = false;
    };
  }, [creationId]);

  const act = useCallback(
    async (name: string, context: Record<string, unknown>) => {
      if (name === "open" && typeof context.href === "string") return router.push(context.href);
      if (name !== "approve" && name !== "generate") return;
      try {
        await clientApi(`/creations/${creationId}/${name}`, { method: "POST", body: name === "approve" ? JSON.stringify(approveBody(context)) : undefined });
        await refresh();
      } catch (error) {
        toast.error((error as Error).message);
      }
    },
    [creationId, refresh, router],
  );

  // Un processeur par version du fil : les surfaces sont reconstruites à chaque rechargement (elles sont petites).
  const surfaces = useMemo(() => {
    if (!conversation) return new Map<string, Surface>();
    const processor = new MessageProcessor([studioCatalog], (action) => act(action.name, action.context), {
      version: "v1.0",
      reportErrorsOnly: true,
      errorHandler: (error) => console.error("[a2ui]", error),
    });
    processor.processMessages(conversation.items.flatMap((item) => (item.kind === "agent" ? item.messages : [])) as never);
    return new Map(Array.from(processor.model.surfacesMap.values()).map((s) => [s.id, s as unknown as Surface]));
  }, [conversation, act]);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight, behavior: "smooth" });
  }, [conversation]);

  async function send() {
    if (!conversation || !text.trim()) return;
    const path = conversation.composer === "feedback" ? "feedback" : conversation.composer === "edit" ? "edit-request" : null;
    if (!path) return;
    setSending(true);
    try {
      await clientApi(`/creations/${creationId}/${path}`, { method: "POST", body: JSON.stringify({ text: text.trim() }) });
      setText("");
      await refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSending(false);
    }
  }

  const canSend = !!conversation && (conversation.composer === "feedback" || conversation.composer === "edit");

  return (
    <ConversationContext.Provider value={{ refresh }}>
      <div className="grid h-[calc(100svh-14rem)] min-h-[520px] overflow-hidden rounded-2xl border bg-card shadow-surface lg:grid-cols-[minmax(380px,1fr)_minmax(420px,1.1fr)]">
        <section className="flex min-h-0 flex-col border-b lg:border-r lg:border-b-0">
          <div ref={threadRef} className="flex flex-1 flex-col gap-5 overflow-y-auto p-5">
            {!conversation && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <LoaderIcon className="size-4 animate-spin" />
                Chargement de la conversation…
              </p>
            )}
            {conversation?.items.map((item) =>
              item.kind === "user" ? (
                <div key={item.id} className="max-w-[85%] self-end rounded-[18px] rounded-br-md bg-primary px-4 py-2.5 text-[14px] whitespace-pre-line text-primary-foreground">
                  {item.text}
                </div>
              ) : (
                <div key={item.id} className="grid grid-cols-[28px_minmax(0,1fr)] gap-3">
                  <span aria-hidden className="mt-0.5 flex size-7 items-center justify-center rounded-[9px] bg-primary">
                    <span className="ml-0.5 border-y-[5px] border-l-8 border-y-transparent border-l-rec" />
                  </span>
                  {surfaces.get(item.surfaceId) ? <A2uiSurface surface={surfaces.get(item.surfaceId)!} /> : null}
                </div>
              ),
            )}
          </div>
          <div className="border-t p-3">
            <div className="rounded-2xl border bg-background p-3">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                disabled={!canSend || sending}
                rows={2}
                maxLength={4000}
                aria-label="Ton message"
                placeholder={conversation ? PLACEHOLDER[conversation.composer] : ""}
                className="w-full resize-none bg-transparent text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={send}
                  disabled={!canSend || sending || !text.trim()}
                  aria-label="Envoyer"
                  className="flex size-8 items-center justify-center rounded-[10px] bg-rec text-rec-foreground transition-opacity disabled:opacity-40"
                >
                  {sending ? <LoaderIcon className="size-4 animate-spin" /> : <ArrowUpIcon className="size-4" />}
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="flex min-h-0 flex-col bg-muted/40">
          <div className="border-b px-5 py-3 text-sm font-semibold">Aperçu</div>
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-6">
            {conversation?.preview ? (
              // Contenu en hauteur : une vidéo verticale (9:16) tient dans le panneau sans le faire défiler.
              <figure className="flex h-full max-w-2xl flex-col items-center justify-center gap-2">
                {conversation.preview.kind === "video" ? (
                  <video src={conversation.preview.src} controls className="min-h-0 max-w-full flex-1 rounded-xl border bg-black object-contain shadow-raised" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- fichier de la création, servi par l'API
                  <img src={conversation.preview.src} alt={conversation.preview.caption} className="min-h-0 max-w-full rounded-xl border object-contain shadow-raised" />
                )}
                <figcaption className="text-center text-xs text-muted-foreground">{conversation.preview.caption}</figcaption>
              </figure>
            ) : (
              <p className={cn("max-w-xs text-center text-sm text-muted-foreground")}>L&apos;aperçu apparaîtra ici dès que la composition sera prête.</p>
            )}
          </div>
        </section>
      </div>
    </ConversationContext.Provider>
  );
}
