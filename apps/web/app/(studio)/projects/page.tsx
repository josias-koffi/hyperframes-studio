import { CircleDashedIcon, EyeIcon, FolderKanbanIcon, LayersIcon, LoaderIcon, type LucideIcon, SearchXIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { FilterChip } from "@/components/layout/filter-chip";
import { PaginationNav } from "@/components/layout/pagination-nav";
import { SearchInput } from "@/components/layout/search-input";
import { NewProjectButton } from "@/components/project/project-dialog";
import { ProjectCard } from "@/components/studio/creation-card";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { type ProjectListItem } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import { listHref, matches, paginate, param } from "@/lib/listing";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Clients" };

const PAGE_SIZE = 12;

/** Where a project stands, from what its créations wait on. */
const STATUSES: { value: string; label: string; icon: LucideIcon; test: (project: ProjectListItem) => boolean }[] = [
  { value: "review", label: "À valider", icon: EyeIcon, test: (project) => project.reviewCount > 0 },
  { value: "running", label: "En génération", icon: LoaderIcon, test: (project) => project.runningCount > 0 },
  { value: "templates", label: "Avec modèles", icon: LayersIcon, test: (project) => project.templateCount > 0 },
  { value: "empty", label: "Vides", icon: CircleDashedIcon, test: (project) => Object.values(project.counts).every((count) => count === 0) },
];

/** `?q=` searches the name and the campaign context, `?status=` keeps the projects in one state, `?page=` pages through. */
export default async function ProjectsPage({ searchParams }: PageProps<"/projects">) {
  const params = await searchParams;
  const query = param(params.q);
  const status = STATUSES.find((s) => s.value === param(params.status));
  const projects = await serverApi<ProjectListItem[]>("/projects");
  // Status counts follow the search, so each tab says what clicking it would show.
  const searched = projects.filter((project) => matches(query, project.name, project.context));
  const found = status ? searched.filter(status.test) : searched;
  const { shown, page, pages } = paginate(found, params.page, PAGE_SIZE);
  const href = (next: { status?: string; page?: number }) => listHref("/projects", { q: query, status: status?.value, ...next });

  return (
    <div className="w-full max-w-[1180px] px-4 pt-3 pb-10 lg:px-10">
      <div className="mb-5 flex flex-wrap items-end gap-4">
        <div className="space-y-2">
          <h1 className="font-serif text-4xl leading-none font-normal tracking-tight">Clients</h1>
          <p className="text-[13px] text-muted-foreground">Leur contexte (offre, ton, charte) est repris dans chacune de leurs créations.</p>
        </div>
        <div className="ml-auto flex w-full items-center gap-2 sm:w-auto">
          {projects.length > 0 && <SearchInput placeholder="Rechercher" className="w-full sm:w-64" />}
          <NewProjectButton />
        </div>
      </div>
      {projects.length === 0 ? (
        <Empty className="border bg-card shadow-surface">
          <EmptyHeader>
            <EmptyMedia variant="icon" className="bg-primary/10 text-primary">
              <FolderKanbanIcon />
            </EmptyMedia>
            <EmptyTitle>Aucun client pour l&apos;instant</EmptyTitle>
            <EmptyDescription>Ajoute un client : son contexte servira à chacune de ses vidéos, carrousels et images.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <NewProjectButton label="Ajouter un client" />
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <nav aria-label="Filtrer par état" className="mb-7 flex flex-wrap items-center gap-1.5">
            <FilterChip href={href({ status: undefined })} active={!status}>
              Tous <span className="tabular-nums opacity-60">{searched.length}</span>
            </FilterChip>
            {STATUSES.map((s) => (
              <FilterChip key={s.value} href={href({ status: s.value })} active={status === s}>
                <s.icon />
                {s.label} <span className="tabular-nums opacity-60">{searched.filter(s.test).length}</span>
              </FilterChip>
            ))}
          </nav>
          {shown.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-16 text-center text-sm text-muted-foreground">
              <SearchXIcon className="size-6" />
              <p>{query ? `Aucun client pour « ${query} ».` : "Aucun client dans cet état."}</p>
              <Button asChild variant="outline" size="sm">
                <Link href="/projects">Tout afficher</Link>
              </Button>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((project, index) => (
                <ProjectCard key={project.id} project={project} index={index} />
              ))}
            </div>
          )}
          <div className="mt-6">
            <PaginationNav page={page} pages={pages} href={(target) => href({ page: target })} />
          </div>
        </>
      )}
    </div>
  );
}
