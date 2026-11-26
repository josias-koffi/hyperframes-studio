import { CREATION_TYPE_META } from "@/components/studio/labels";
import { CopyIcon, SearchXIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterChip } from "@/components/layout/filter-chip";
import { SearchInput } from "@/components/layout/search-input";
import { CreationTile, NewTile } from "@/components/studio/creation-tile";
import { Button } from "@/components/ui/button";
import { type ProjectListItem } from "@/lib/api";
import { matches, param } from "@/lib/listing";
import { loadCreations, type CreationOverview } from "@/lib/overview";
import { projectHref } from "@/lib/creation-state";
import { serverApi } from "@/lib/server-api";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Mes créations" };

/** Les filtres de la maquette : un type, ou les modèles réutilisables (templates). La vidéo réaliste compte en vidéo. */
const FILTERS = [
  { value: "video", label: "Vidéos", test: (c: CreationOverview) => c.type === "video" || c.type === "realistic" },
  { value: "carousel", label: "Carrousels", test: (c: CreationOverview) => c.type === "carousel" },
  { value: "image", label: "Images", test: (c: CreationOverview) => c.type === "image" },
] as const;

/** La première ligne du contexte d'un client, pour situer le dossier. */
const firstLine = (text: string) => text.split("\n").map((line) => line.trim()).find(Boolean) ?? "";

/**
 * Toutes les créations, rangées par client, en vignettes : la maquette 6. `?q=` cherche dans les noms, `?type=` garde
 * un type, `?kind=template` les modèles réutilisables.
 */
export default async function CreationsPage({ searchParams }: PageProps<"/creations">) {
  const params = await searchParams;
  const query = param(params.q);
  const filter = FILTERS.find((f) => f.value === param(params.type));
  const templates = param(params.kind) === "template";
  const [projects, creations] = await Promise.all([serverApi<ProjectListItem[]>("/projects"), loadCreations()]);

  const shown = creations
    .filter((c) => matches(query, c.name, c.projectName))
    .filter((c) => !filter || filter.test(c))
    .filter((c) => !templates || c.kind === "template");
  // Les clients actifs d'abord ; un client sans création n'apparaît que sans filtre ni recherche.
  const narrowed = !!(query || filter || templates);
  const folders = [...projects]
    .sort((a, b) => b.activityAt.localeCompare(a.activityAt))
    .map((project) => ({ project, items: shown.filter((c) => c.projectId === project.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) }))
    .filter(({ items }) => items.length > 0 || !narrowed);
  const href = (next: { type?: string; kind?: string }) => {
    const search = new URLSearchParams();
    if (query) search.set("q", query);
    if (next.type) search.set("type", next.type);
    if (next.kind) search.set("kind", next.kind);
    return search.size ? `/creations?${search}` : "/creations";
  };

  return (
    <div className="w-full max-w-[1180px] px-4 pt-3 pb-10 lg:px-10">
      <div className="mb-5 flex flex-wrap items-end gap-4">
        <h1 className="font-serif text-4xl leading-none font-normal tracking-tight">Mes créations</h1>
        <SearchInput placeholder="Rechercher" className="ml-auto w-full sm:w-72" />
      </div>
      <nav aria-label="Filtrer" className="mb-7 flex flex-wrap items-center gap-1.5">
        <FilterChip href={href({})} active={!filter && !templates}>
          Tout
        </FilterChip>
        {FILTERS.map((f) => {
          const Icon = CREATION_TYPE_META[f.value].icon;
          return (
            <FilterChip key={f.value} href={href({ type: f.value })} active={filter === f}>
              <Icon />
              {f.label}
            </FilterChip>
          );
        })}
        <span aria-hidden className="mx-1.5 h-5 w-px bg-input" />
        <FilterChip href={href({ kind: "template" })} active={templates}>
          <CopyIcon />
          Modèles réutilisables
        </FilterChip>
      </nav>

      {projects.length === 0 ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          <Link
            href="/"
            className="flex aspect-[4/5] flex-col items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed border-input p-4 text-center text-[13px] text-muted-foreground hover:text-foreground"
          >
            Ta première création commence sur l&apos;accueil, en une phrase.
          </Link>
        </div>
      ) : folders.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-16 text-center text-sm text-muted-foreground">
          <SearchXIcon className="size-6" />
          <p>{query ? `Rien pour « ${query} ».` : "Aucune création de ce genre pour l'instant."}</p>
          <Button variant="outline" size="sm" asChild>
            <Link href="/creations">Tout afficher</Link>
          </Button>
        </div>
      ) : (
        folders.map(({ project, items }) => {
          const all = creations.filter((c) => c.projectId === project.id).length;
          const context = firstLine(project.context);
          return (
            <section key={project.id} className="mt-6 first:mt-0">
              <div className="mb-3 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <h2 className="text-[15px] font-semibold tracking-tight">
                  <Link href={projectHref(project.id)} className="hover:underline">
                    {project.name}
                  </Link>
                </h2>
                <span className="min-w-0 truncate text-[12.5px] text-muted-foreground">
                  {[
                    context.length > 60 ? `${context.slice(0, 60).trimEnd()}…` : context,
                    `${all} création${all > 1 ? "s" : ""}`,
                    project.reviewCount > 0 ? `${project.reviewCount} relecture${project.reviewCount > 1 ? "s" : ""} en attente` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                {items.map((creation, index) => (
                  <CreationTile key={creation.id} creation={creation} index={index} />
                ))}
                {!narrowed && <NewTile clientId={project.id} />}
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}
