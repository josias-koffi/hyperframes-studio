import { CREATION_TYPES } from "@studio/shared/browser";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { HomeComposer } from "@/components/home/home-composer";
import { CreationCard } from "@/components/studio/creation-card";
import { type ProjectListItem } from "@/lib/api";
import { loadCreations } from "@/lib/overview";
import { serverApi } from "@/lib/server-api";
import type { SetupStatus } from "@/lib/setup";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Accueil" };

/**
 * L'accueil du mode simple : une seule question, la zone de saisie, et les créations à reprendre.
 * `?type=` présélectionne vidéo, carrousel ou image, `?client=` le client (« Nouvelle pour ce client »).
 */
export default async function HomePage({ searchParams }: PageProps<"/">) {
  const query = await searchParams;
  const [setup, projects, creations] = await Promise.all([serverApi<SetupStatus>("/setup"), serverApi<ProjectListItem[]>("/projects"), loadCreations()]);
  // Installation neuve : rien ne peut démarrer sans assistant IA ni client. Le premier lancement s'en charge.
  if (!setup.ready) redirect("/bienvenue");
  const recent = [...creations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 4);
  const type = CREATION_TYPES.find((value) => value === query.type);

  return (
    <div className="mx-auto w-full max-w-3xl space-y-12 px-4 pt-10 pb-8 md:pt-16">
      <div className="rise-in space-y-3 text-center">
        <h1 className="font-serif text-4xl leading-[1.05] tracking-tight md:text-[52px]">
          Qu&apos;est-ce qu&apos;on <em className="text-rec">crée</em> aujourd&apos;hui&nbsp;?
        </h1>
        <p className="text-muted-foreground md:text-base">Décris la demande de ton client comme à un collègue.</p>
      </div>

      <HomeComposer clients={projects.map(({ id, name }) => ({ id, name }))} initialType={type} initialClient={typeof query.client === "string" ? query.client : undefined} />

      {recent.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[15px] font-semibold tracking-tight">Continuer</h2>
            <Link href="/creations" className="text-[13px] text-muted-foreground hover:text-foreground">
              Tout voir →
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
            {recent.map((creation, index) => (
              <CreationCard key={creation.id} creation={creation} index={index} showProject />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
