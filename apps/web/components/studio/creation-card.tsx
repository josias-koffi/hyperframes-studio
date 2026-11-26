import { aspectOf, CREATION_TYPES, type CreationType } from "@studio/shared/browser";
import { LayersIcon, RepeatIcon, VariableIcon } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ProjectListItem } from "@/lib/api";
import { creationHref, projectHref } from "@/lib/creation-state";
import { formatRelative } from "@/lib/format";
import type { CreationOverview } from "@/lib/overview";
import { cn } from "@/lib/utils";
import { ClientMark } from "./client-mark";
import { CoverMedia } from "./cover-media";
import { CREATION_TYPE_META, formatSummary } from "./labels";
import { MiniStepper, PhaseBadge } from "./status-badge";

/** The cover keeps the création's own ratio, so a story, a post and a banner read as what they are. */
function Cover({ creation }: { creation: CreationOverview }) {
  const { icon: Icon } = CREATION_TYPE_META[creation.type];
  const aspect = aspectOf(creation.width, creation.height) ?? "16:9";
  const ratio = { "9:16": "aspect-[9/16] h-full", "4:5": "aspect-[4/5] h-full", "1:1": "aspect-square h-full", "16:9": "aspect-video w-full" }[aspect];
  return (
    <div className="flex h-40 items-center justify-center overflow-hidden bg-muted/60 p-3">
      <div className={cn("flex max-h-full max-w-full items-center justify-center overflow-hidden rounded-md border bg-card shadow-surface", ratio)}>
        {creation.cover ? (
          <CoverMedia cover={creation.cover} />
        ) : (
          <Icon className="size-6 text-muted-foreground/60" />
        )}
      </div>
    </div>
  );
}

export function CreationCard({ creation, index = 0, showProject }: { creation: CreationOverview; index?: number; showProject?: boolean }) {
  return (
    <Link href={creationHref(creation)} className="group rise-in" style={{ "--stagger": index } as React.CSSProperties}>
      <Card className="h-full gap-0 overflow-hidden py-0 shadow-surface transition-shadow group-hover:shadow-raised">
        <Cover creation={creation} />
        <CardHeader className="gap-1 border-t px-4 pt-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">{formatSummary(creation)}</span>
            {creation.kind === "template" && (
              <Badge variant="secondary" className="gap-1">
                <LayersIcon className="size-3" />
                Template
              </Badge>
            )}
          </div>
          <CardTitle className="truncate group-hover:text-primary">{creation.name}</CardTitle>
          <CardDescription className="truncate">
            {showProject ? `${creation.projectName} · ` : ""}
            {formatRelative(creation.updatedAt)}
          </CardDescription>
          {creation.kind === "template" && (
            <p className="flex items-center gap-3 pt-1 text-xs text-muted-foreground tabular-nums">
              <span className="flex items-center gap-1" title="Variables">
                <VariableIcon className="size-3.5" />
                {creation.variableCount ?? "—"} variable{(creation.variableCount ?? 0) > 1 ? "s" : ""}
              </span>
              <span className="flex items-center gap-1" title="Itérations">
                <RepeatIcon className="size-3.5" />
                {creation.iterationCount} itération{creation.iterationCount > 1 ? "s" : ""}
              </span>
            </p>
          )}
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-2 px-4 pt-2 pb-4">
          <MiniStepper steps={creation.state.steps} />
          <PhaseBadge phase={creation.state.phase} type={creation.type} />
        </CardContent>
      </Card>
    </Link>
  );
}

/** "2 vidéos · 1 carrousel · 3 images" as chips, one icon per type. */
export function TypeCounts({ counts, className }: { counts: Record<CreationType, number>; className?: string }) {
  const present = CREATION_TYPES.filter((type) => counts[type] > 0);
  if (present.length === 0) return <span className={cn("text-xs text-muted-foreground", className)}>Aucune création</span>;
  return (
    <span className={cn("flex flex-wrap gap-1.5", className)}>
      {present.map((type) => {
        const { icon: Icon, label, plural } = CREATION_TYPE_META[type];
        return (
          <Badge key={type} variant="outline" className="gap-1 font-normal">
            <Icon className="size-3" />
            {counts[type]} {(counts[type] > 1 ? plural : label).toLowerCase()}
          </Badge>
        );
      })}
    </span>
  );
}

/** Un client en fiche : sa marque, son nom, ses dernières créations en vignettes, ce qui l'attend. */
export function ProjectCard({ project, index = 0 }: { project: ProjectListItem; index?: number }) {
  const total = Object.values(project.counts).reduce((sum, count) => sum + count, 0);
  return (
    <Link href={projectHref(project.id)} className="group rise-in" style={{ "--stagger": index } as React.CSSProperties}>
      <Card className="h-full gap-4 rounded-[22px] p-5 shadow-surface transition-shadow group-hover:shadow-raised">
        <div className="flex items-center gap-3">
          <ClientMark name={project.name} className="size-11 rounded-xl text-2xl" />
          <div className="min-w-0">
            <p className="truncate font-serif text-2xl leading-tight group-hover:underline">{project.name}</p>
            <p className="text-xs text-muted-foreground">
              {total} création{total > 1 ? "s" : ""} · {formatRelative(project.activityAt)}
            </p>
          </div>
        </div>
        <p className="line-clamp-2 min-h-10 text-[13px] text-muted-foreground">{project.context || "Pas encore de contexte : ajoute-le pour que Claude le reprenne dans chaque création."}</p>
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((slot) =>
            project.covers[slot] ? (
              <CoverMedia key={slot} cover={project.covers[slot]} className="aspect-[4/5] min-h-0 overflow-hidden rounded-lg" />
            ) : (
              <span key={slot} className="aspect-[4/5] rounded-lg border border-dashed bg-muted/50" />
            ),
          )}
        </div>
        <div className="flex flex-wrap gap-1.5 text-[11.5px] font-medium">
          {project.reviewCount > 0 && <span className="rounded-full bg-rec/10 px-2 py-px text-rec">{project.reviewCount} à valider</span>}
          {project.runningCount > 0 && <span className="rounded-full bg-muted px-2 py-px">{project.runningCount} en cours</span>}
          {project.templateCount > 0 && (
            <span className="rounded-full bg-muted px-2 py-px text-muted-foreground">
              {project.templateCount} modèle{project.templateCount > 1 ? "s" : ""}
            </span>
          )}
        </div>
      </Card>
    </Link>
  );
}
