"use client";

import { ASPECTS_BY_TYPE, type Aspect, type CreationType } from "@studio/shared/browser";
import { ArrowUpIcon, LoaderIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { CREATION_TYPE_META } from "@/components/studio/labels";
import { clientApi, type Creation, type Project } from "@/lib/api";
import { creationHref } from "@/lib/creation-state";
import { nameFromPrompt } from "@/lib/prompt-name";
import { cn } from "@/lib/utils";

/** Les types proposés sur l'accueil ; la vidéo réaliste (plans payants) reste dans le formulaire complet. */
const TYPES = ["video", "carousel", "image"] as const satisfies readonly CreationType[];

const IDEAS: { label: string; type: (typeof TYPES)[number]; text: string }[] = [
  { label: "🎬 Teaser produit 15 s", type: "video", text: "Un teaser de 15 secondes pour annoncer le lancement de notre nouveau produit, rythmé, avec une phrase d'accroche forte." },
  { label: "🎓 Résumé de formation", type: "video", text: "Un résumé vidéo de 2 minutes de notre formation, pour les participants, ton chaleureux." },
  { label: "🖼️ Carrousel LinkedIn", type: "carousel", text: "Un carrousel LinkedIn de 5 conseils concrets pour notre audience, avec une slide de conclusion et un appel à l'action." },
  { label: "📣 Annonce d'événement", type: "image", text: "Un visuel pour annoncer notre prochain webinar : titre, date, heure et inscription." },
];

const NEW_CLIENT = "__new__";

/**
 * La porte d'entrée du mode simple : une phrase, un client, un type. La création part avec le brief en langage
 * courant, puis on ouvre son parcours (brief, plan, composition) comme aujourd'hui.
 */
export function HomeComposer({
  clients,
  initialType,
  initialClient,
}: {
  clients: { id: string; name: string }[];
  initialType?: CreationType;
  /** Le client présélectionné (« Nouvelle pour ce client »), s'il existe. */
  initialClient?: string;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [type, setType] = useState<(typeof TYPES)[number]>(TYPES.find((t) => t === initialType) ?? "video");
  const [aspect, setAspect] = useState<Aspect>(ASPECTS_BY_TYPE[type][0]);
  const [clientId, setClientId] = useState(clients.find((c) => c.id === initialClient)?.id ?? clients[0]?.id ?? NEW_CLIENT);
  const [clientName, setClientName] = useState("");
  const [pending, setPending] = useState<string | null>(null);

  const ready = text.trim().length > 0 && (clientId !== NEW_CLIENT || clientName.trim().length > 0) && !pending;

  function pickType(value: (typeof TYPES)[number]) {
    setType(value);
    if (!ASPECTS_BY_TYPE[value].includes(aspect)) setAspect(ASPECTS_BY_TYPE[value][0]);
  }

  async function start() {
    if (!ready) return;
    try {
      let projectId = clientId;
      if (projectId === NEW_CLIENT) {
        setPending("Ajout du client…");
        const project = await clientApi<Project>("/projects", { method: "POST", body: JSON.stringify({ name: clientName.trim(), context: "" }) });
        projectId = project.id;
      }
      setPending("C'est parti…");
      const creation = await clientApi<Creation>(`/projects/${projectId}/creations`, {
        method: "POST",
        body: JSON.stringify({ name: nameFromPrompt(text), type, kind: "oneshot", aspect, brief: { message: text.trim(), language: "fr", cadrage: true } }),
      });
      // Le mode simple ne demande pas de cliquer « Lancer » : la demande est faite, le brief démarre. S'il ne peut pas
      // démarrer (aucun modèle configuré…), la création existe : on l'ouvre quand même, avec la raison.
      await clientApi(`/creations/${creation.id}/generate`, { method: "POST" }).catch((error: Error) =>
        toast.warning("La création est prête, mais le brief n'a pas pu démarrer", { description: error.message }),
      );
      router.push(creationHref(creation));
    } catch (error) {
      toast.error((error as Error).message);
      setPending(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-[20px] border bg-card p-4 pb-3 shadow-overlay">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) start();
          }}
          rows={3}
          maxLength={4000}
          aria-label="Ta demande"
          placeholder="Ex. : « Un résumé vidéo de 2 minutes de la formation de mon client, à partir de l'enregistrement, pour LinkedIn »"
          className="w-full resize-none bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div className="flex rounded-[10px] border bg-muted p-0.5" role="radiogroup" aria-label="Type">
            {TYPES.map((value) => {
              const { icon: Icon, label } = CREATION_TYPE_META[value];
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={type === value}
                  onClick={() => pickType(value)}
                  className={cn(
                    "flex h-7 items-center gap-1.5 rounded-[8px] px-2.5 text-xs text-muted-foreground transition-colors",
                    type === value && "bg-card font-medium text-foreground shadow-surface",
                  )}
                >
                  <Icon className="size-3.5" />
                  {label}
                </button>
              );
            })}
          </div>
          <select
            value={aspect}
            onChange={(e) => setAspect(e.target.value as Aspect)}
            aria-label="Format"
            className="h-8 rounded-[10px] border bg-muted px-2 text-xs text-muted-foreground outline-none"
          >
            {ASPECTS_BY_TYPE[type].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
          <select
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            aria-label="Client"
            className="h-8 max-w-48 rounded-[10px] border bg-muted px-2 text-xs text-muted-foreground outline-none"
          >
            {clients.map((client) => (
              <option key={client.id} value={client.id}>
                Client : {client.name}
              </option>
            ))}
            <option value={NEW_CLIENT}>+ Nouveau client…</option>
          </select>
          {clientId === NEW_CLIENT && (
            <input
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              maxLength={120}
              aria-label="Nom du nouveau client"
              placeholder="Nom du client"
              className="h-8 w-40 rounded-[10px] border bg-card px-2 text-xs outline-none focus:border-ring"
            />
          )}
          <span className="flex-1" />
          {pending && <span className="text-xs text-muted-foreground">{pending}</span>}
          <button
            type="button"
            onClick={start}
            disabled={!ready}
            aria-label="Lancer la création"
            className="flex size-9 items-center justify-center rounded-[11px] bg-rec text-rec-foreground transition-opacity disabled:opacity-40"
          >
            {pending ? <LoaderIcon className="size-4 animate-spin" /> : <ArrowUpIcon className="size-4" />}
          </button>
        </div>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {IDEAS.map((idea) => (
          <button
            key={idea.label}
            type="button"
            onClick={() => {
              setText(idea.text);
              pickType(idea.type);
            }}
            className="h-8 rounded-full border bg-card px-3.5 text-[13px] text-muted-foreground transition-colors hover:border-input hover:text-foreground"
          >
            {idea.label}
          </button>
        ))}
      </div>
    </div>
  );
}
