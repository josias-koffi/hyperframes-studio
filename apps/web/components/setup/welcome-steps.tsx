"use client";

import { CheckIcon, CopyIcon, KeyRoundIcon, LoaderIcon, RefreshCwIcon, SparklesIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { clientApi, type Project } from "@/lib/api";
import { BRAND } from "@/lib/brand";
import type { SetupStatus } from "@/lib/setup";
import { cn } from "@/lib/utils";

type StepKey = "assistant" | "client" | "done";

const STEPS: { key: StepKey; title: string; hint: string }[] = [
  { key: "assistant", title: "L'assistant IA", hint: "Ce qui fabrique tes vidéos" },
  { key: "client", title: "Ton premier client", hint: "Pour ranger tes créations" },
  { key: "done", title: "Première création", hint: "Une phrase suffit" },
];

const INSTALL = "npm install -g @anthropic-ai/claude-code";

/** Les étapes du premier lancement, chacune validée par l'état réel du poste (`GET /setup`), pas par un clic. */
export function WelcomeSteps({ status }: { status: SetupStatus }) {
  const router = useRouter();
  const current: StepKey = !status.models.ready ? "assistant" : status.clients === 0 ? "client" : "done";
  const index = STEPS.findIndex((step) => step.key === current);

  return (
    <div className="mx-auto grid min-h-full max-w-6xl md:grid-cols-[300px_1fr]">
      <aside className="flex flex-col gap-1 border-b px-7 py-10 md:border-r md:border-b-0">
        <h1 className="mb-6 font-serif text-[34px] leading-[1.05] tracking-tight">
          Bienvenue dans <em className="text-rec">{BRAND.name}</em>
        </h1>
        {STEPS.map((step, i) => (
          <div key={step.key} className="grid grid-cols-[28px_1fr] gap-3 py-2.5">
            <span
              className={cn(
                "flex size-7 items-center justify-center rounded-full text-xs font-semibold",
                i < index && "bg-primary text-primary-foreground",
                i === index && "bg-rec text-rec-foreground ring-4 ring-rec/15",
                i > index && "bg-muted text-muted-foreground",
              )}
            >
              {i < index ? <CheckIcon className="size-3.5" /> : i + 1}
            </span>
            <div>
              <p className={cn("text-[13.5px] font-medium", i > index && "text-muted-foreground")}>{step.title}</p>
              <p className="text-xs text-muted-foreground">{step.hint}</p>
            </div>
          </div>
        ))}
        <p className="mt-auto pt-8 text-xs text-muted-foreground">
          Tes vidéos sont fabriquées sur ton ordinateur. Seuls les appels à l&apos;IA passent par internet.
        </p>
      </aside>

      <section className="px-6 py-10 md:px-14 md:py-12">
        <p className="text-xs font-semibold tracking-wide text-rec uppercase">
          Étape {index + 1} sur {STEPS.length}
        </p>
        {current === "assistant" && <AssistantStep status={status} onDone={() => router.refresh()} />}
        {current === "client" && <ClientStep onDone={() => router.refresh()} />}
        {current === "done" && <DoneStep status={status} />}
      </section>
    </div>
  );
}

function AssistantStep({ status, onDone }: { status: SetupStatus; onDone: () => void }) {
  const [pending, setPending] = useState(false);
  const [checking, setChecking] = useState(false);
  const router = useRouter();
  const { claude } = status;

  async function useClaude() {
    setPending(true);
    try {
      await clientApi("/setup/claude-code", { method: "POST" });
      toast.success("Claude est prêt : ton abonnement fabriquera tes vidéos.");
      onDone();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <h2 className="mt-2 mb-2 font-serif text-[40px] leading-[1.05] tracking-tight">Comment ton assistant doit-il travailler&nbsp;?</h2>
      <p className="text-[15px] text-muted-foreground">Tu pourras changer plus tard, en mode expert.</p>

      <div className="mt-7 grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-3 rounded-[18px] border-[1.5px] border-primary bg-card p-5 shadow-surface">
          <span className="flex size-10 items-center justify-center rounded-xl bg-rec/10 text-rec">
            <SparklesIcon className="size-5" />
          </span>
          <div>
            <p className="text-[15px] font-semibold">Mon abonnement Claude</p>
            <p className="mt-1 text-[13px] text-muted-foreground">Tu as Claude Pro ou Max : {BRAND.name} l&apos;utilise directement, sans coût en plus.</p>
          </div>
          {claude.installed ? (
            <>
              <p className={cn("flex items-center gap-1.5 text-[13px] font-medium", claude.loggedIn === false ? "text-warning" : "text-success")}>
                <CheckIcon className="size-3.5" />
                Claude Code {claude.version ? `(${claude.version})` : ""} trouvé
                {claude.loggedIn === true && " · connecté"}
              </p>
              {claude.loggedIn === false && (
                <p className="text-[13px] text-muted-foreground">
                  Il n&apos;est pas connecté : ouvre un terminal, tape <code className="rounded bg-muted px-1">claude</code> et connecte ton compte, puis
                  reviens ici.
                </p>
              )}
              <Button onClick={useClaude} disabled={pending} className="mt-auto self-start">
                {pending && <LoaderIcon className="animate-spin" />}
                Utiliser mon abonnement Claude
              </Button>
            </>
          ) : (
            <>
              <p className="text-[13px] text-muted-foreground">Claude Code n&apos;est pas encore installé sur ce poste. Dans un terminal :</p>
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(INSTALL).then(() => toast.success("Commande copiée"))}
                className="flex items-center justify-between gap-2 rounded-[10px] bg-muted px-3 py-2 text-left font-mono text-xs"
              >
                {INSTALL}
                <CopyIcon className="size-3.5 shrink-0 text-muted-foreground" />
              </button>
              <p className="text-[13px] text-muted-foreground">
                Puis tape <code className="rounded bg-muted px-1">claude</code> pour connecter ton compte.
              </p>
              <Button
                variant="outline"
                className="mt-auto self-start"
                disabled={checking}
                onClick={() => {
                  setChecking(true);
                  router.refresh();
                  setTimeout(() => setChecking(false), 1500);
                }}
              >
                <RefreshCwIcon className={cn(checking && "animate-spin")} />
                Vérifier à nouveau
              </Button>
            </>
          )}
        </div>

        <div className="flex flex-col gap-3 rounded-[18px] border-[1.5px] bg-card p-5">
          <span className="flex size-10 items-center justify-center rounded-xl bg-muted">
            <KeyRoundIcon className="size-5" />
          </span>
          <div>
            <p className="text-[15px] font-semibold">Une clé OpenRouter</p>
            <p className="mt-1 text-[13px] text-muted-foreground">
              La clé de ton entreprise, ou la tienne : tu choisis les modèles et tu paies à l&apos;usage chez OpenRouter.
            </p>
          </div>
          <p className="text-[13px] text-muted-foreground">
            {status.openrouter ? "Une clé est configurée sur ce poste." : "Aucune clé n'est configurée sur ce poste."} Le choix des modèles se fait dans
            le catalogue.
          </p>
          <Link href="/admin/models" className="mt-auto self-start text-[13px] font-medium underline underline-offset-4">
            Ouvrir le catalogue des modèles
          </Link>
        </div>
      </div>

    </>
  );
}

function ClientStep({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState("");
  const [context, setContext] = useState("");
  const [pending, setPending] = useState(false);

  async function create() {
    setPending(true);
    try {
      await clientApi<Project>("/projects", { method: "POST", body: JSON.stringify({ name: name.trim(), context: context.trim() }) });
      onDone();
    } catch (error) {
      toast.error((error as Error).message);
      setPending(false);
    }
  }

  return (
    <form
      className="max-w-xl"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) create();
      }}
    >
      <h2 className="mt-2 mb-2 font-serif text-[40px] leading-[1.05] tracking-tight">Pour qui fais-tu ta première vidéo&nbsp;?</h2>
      <p className="text-[15px] text-muted-foreground">Un client, ou ta propre entreprise. Son contexte sera repris dans chacune de ses créations.</p>
      <div className="mt-7 space-y-4 rounded-[18px] border bg-card p-5 shadow-surface">
        <label className="block space-y-1.5">
          <span className="text-[13px] font-medium">Nom</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={120}
            autoFocus
            placeholder="Ex. : Nova"
            className="h-10 w-full rounded-[10px] border bg-background px-3 text-sm outline-none focus:border-ring"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-[13px] font-medium">
            Contexte <span className="font-normal text-muted-foreground">(facultatif)</span>
          </span>
          <textarea
            value={context}
            onChange={(e) => setContext(e.target.value)}
            maxLength={5000}
            rows={4}
            placeholder="Ce qu'il vend, à qui, son ton, ses couleurs, ce qu'il ne faut jamais dire…"
            className="w-full resize-none rounded-[10px] border bg-background px-3 py-2 text-sm outline-none focus:border-ring"
          />
        </label>
        <Button type="submit" disabled={!name.trim() || pending}>
          {pending && <LoaderIcon className="animate-spin" />}
          Ajouter le client
        </Button>
      </div>
    </form>
  );
}

function DoneStep({ status }: { status: SetupStatus }) {
  return (
    <div className="max-w-xl">
      <h2 className="mt-2 mb-2 font-serif text-[40px] leading-[1.05] tracking-tight">C&apos;est prêt.</h2>
      <p className="text-[15px] text-muted-foreground">
        {status.models.backend === "claude-code" ? "Ton abonnement Claude fabriquera tes vidéos." : "Tes modèles sont configurés."} Décris ta première
        création en une phrase : Claude s&apos;occupe du reste et te montre chaque étape.
      </p>
      <Button asChild size="lg" className="mt-7">
        <Link href="/">Créer ma première vidéo</Link>
      </Button>
    </div>
  );
}
