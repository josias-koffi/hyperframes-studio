import { CREATION_TYPES, type CreationType } from "@studio/shared/browser";
import { FolderOpenIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CrumbLabel } from "@/components/layout/crumb-label";
import { FilterChip } from "@/components/layout/filter-chip";
import { NewProjectButton, ProjectActions } from "@/components/project/project-dialog";
import { ClientMark } from "@/components/studio/client-mark";
import { CreationTile, NewTile } from "@/components/studio/creation-tile";
import { CREATION_TYPE_META } from "@/components/studio/labels";
import { type AiModel, type Asset, type Project, type ProjectListItem } from "@/lib/api";
import { CharterEditor, type CharterTts } from "@/components/project/charter-editor";
import { serverApi } from "@/lib/server-api";
import { projectHref } from "@/lib/creation-state";
import { loadCreations } from "@/lib/overview";

export const dynamic = "force-dynamic";

type AiSettings = { preferences: { media: { ttsModel?: string; ttsVoice?: string } }; defaults: { media: { ttsModel?: string; ttsVoice?: string } } };

/** Le modèle de voix des générations de la personne (le sien, sinon celui par défaut) et la voix qui va avec. */
function ttsOf(settings: AiSettings | null, models: AiModel[]): CharterTts {
  if (!settings) return null;
  const own = settings.preferences.media;
  const fallback = settings.defaults.media;
  const model = models.find((m) => m.openrouterId === own.ttsModel) ?? models.find((m) => m.openrouterId === fallback.ttsModel);
  if (!model) return null;
  const current = model.openrouterId === own.ttsModel ? (own.ttsVoice ?? fallback.ttsVoice) : fallback.ttsVoice;
  return { model: model.openrouterId, label: model.label, voices: model.voices, current: current ?? null };
}

export async function generateMetadata({ params }: PageProps<"/projects/[id]">): Promise<Metadata> {
  const { id } = await params;
  return { title: (await serverApi<Project>(`/projects/${id}`)).name };
}

/**
 * Un client, comme la maquette 7 : sa marque et son nom, les autres clients à portée de clic, sa charte (couleurs,
 * polices, règles, voix, logo) et son contexte, puis ses créations en vignettes. `?type=` garde un type.
 */
export default async function ProjectPage({ params, searchParams }: PageProps<"/projects/[id]">) {
  const { id } = await params;
  const { type: rawType } = await searchParams;
  const type = CREATION_TYPES.find((value) => value === rawType);
  const [project, projects, creations, settings, ttsModels, files] = await Promise.all([
    serverApi<Project>(`/projects/${id}`).catch(() => notFound()),
    serverApi<ProjectListItem[]>("/projects"),
    loadCreations({ projectId: id }),
    serverApi<AiSettings>("/me/ai-settings").catch(() => null),
    serverApi<AiModel[]>("/ai-models?kind=tts").catch(() => []),
    serverApi<Asset[]>(`/assets?projectId=${id}`).catch(() => []),
  ]);
  const tts = ttsOf(settings, ttsModels);
  // Les images du client lui-même (pas celles d'une seule création) : le logo est l'une d'elles.
  const images = files
    .filter((file) => !file.creationId && (file.kind === "logo" || file.contentType.startsWith("image/")))
    .map(({ filename, url }) => ({ filename, url }));
  // Ce qu'un import de charte sait lire : PDF, images, textes.
  const readable = files
    .filter((file) => !file.creationId && /^(application\/pdf|image\/|text\/)/.test(file.contentType))
    .map(({ id: fileId, filename, contentType }) => ({ id: fileId, filename, contentType }));
  const counts = Object.fromEntries(CREATION_TYPES.map((t) => [t, creations.filter((c) => c.type === t).length])) as Record<CreationType, number>;
  const shown = (type ? creations.filter((creation) => creation.type === type) : creations).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const others = [...projects].sort((a, b) => b.activityAt.localeCompare(a.activityAt)).slice(0, 4);
  if (!others.some((p) => p.id === id)) others.unshift({ ...project } as ProjectListItem);

  return (
    <div className="w-full max-w-[1180px] px-4 pt-3 pb-10 lg:px-10">
      <CrumbLabel segment={id} label={project.name} />
      <div className="mb-6 flex flex-wrap items-center gap-3.5">
        <ClientMark name={project.name} />
        <div className="min-w-0">
          <h1 className="font-serif text-4xl leading-none font-normal tracking-tight">{project.name}</h1>
          <p className="mt-1 text-[12.5px] text-muted-foreground">
            Client depuis {new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" }).format(new Date(project.createdAt))} · {creations.length} création
            {creations.length > 1 ? "s" : ""} · contexte repris dans chacune
          </p>
        </div>
        <nav aria-label="Clients" className="flex flex-wrap items-center gap-1.5 lg:ml-5">
          {others.map((client) => (
            <FilterChip key={client.id} href={projectHref(client.id)} active={client.id === id}>
              {client.name}
            </FilterChip>
          ))}
          <NewProjectButton variant="outline" size="sm" label="Nouveau client" />
        </nav>
        <div className="ml-auto">
          <ProjectActions project={project} />
        </div>
      </div>

      <CharterEditor projectId={id} initial={project.charter} tts={tts} images={images} files={readable}>
        <section className="rounded-[22px] border bg-card p-5 shadow-surface">
          <h2 className="mb-3 text-[15px] font-semibold tracking-tight">Contexte</h2>
          {project.context ? (
            <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap">{project.context}</p>
          ) : (
            <p className="text-[13.5px] text-muted-foreground">Son offre, son public, son ton : menu « … » puis Modifier. Claude le reprend dans chaque brief.</p>
          )}
        </section>
        <Link
          href={projectHref(id, "assets")}
          className="flex items-center gap-3 rounded-xl border-[1.5px] border-dashed border-input p-3.5 transition-colors hover:border-foreground/40"
        >
          <span className="flex size-[38px] items-center justify-center rounded-[10px] bg-muted">
            <FolderOpenIcon className="size-4" />
          </span>
          <span className="flex-1">
            <span className="block text-[13px] font-semibold">Fichiers du client</span>
            <span className="text-[12.5px] text-muted-foreground">Logos, images et rushs réutilisés dans ses créations.</span>
          </span>
        </Link>
      </CharterEditor>

      <section className="mt-8">
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          <h2 className="mr-2 text-[15px] font-semibold tracking-tight">Créations</h2>
          <FilterChip href={projectHref(id)} active={!type}>
            Toutes <span className="tabular-nums opacity-60">{creations.length}</span>
          </FilterChip>
          {CREATION_TYPES.filter((t) => counts[t] > 0).map((t) => {
            const Icon = CREATION_TYPE_META[t].icon;
            return (
              <FilterChip key={t} href={`${projectHref(id)}?type=${t}`} active={t === type}>
                <Icon />
                {CREATION_TYPE_META[t].plural} <span className="tabular-nums opacity-60">{counts[t]}</span>
              </FilterChip>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {shown.map((creation, index) => (
            <CreationTile key={creation.id} creation={creation} index={index} />
          ))}
          <NewTile clientId={id} label={creations.length ? "Nouvelle pour ce client" : "Sa première création"} />
        </div>
      </section>
    </div>
  );
}
