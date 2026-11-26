import { aspectOf } from "@studio/shared/browser";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { creationHref } from "@/lib/creation-state";
import { formatRelative } from "@/lib/format";
import type { CreationOverview } from "@/lib/overview";
import { cn } from "@/lib/utils";
import { CoverMedia } from "./cover-media";
import { CREATION_TYPE_META } from "./labels";

/** Sans rendu, une vignette garde de la couleur : un dégradé choisi d'après le nom, toujours le même pour une création. */
const PLACEHOLDERS = [
  "bg-[radial-gradient(120%_90%_at_20%_10%,#ff8a5c_0%,#ff5b2e_40%,#8a1c06_100%)] text-white",
  "bg-[linear-gradient(160deg,#0f172a,#1e3a8a_60%,#60a5fa)] text-white",
  "bg-[linear-gradient(180deg,#fefce8,#fde68a)] text-stone-900",
  "bg-[linear-gradient(135deg,#052e16,#15803d_55%,#86efac)] text-white",
  "bg-[linear-gradient(200deg,#f5f5f4,#d6d3d1)] text-zinc-900",
  "bg-[radial-gradient(90%_90%_at_70%_30%,#c4b5fd,#6d28d9_60%,#1e1b4b)] text-white",
  "bg-[linear-gradient(170deg,#111,#333)] text-white",
];
const placeholder = (name: string) => PLACEHOLDERS[[...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % PLACEHOLDERS.length];

/** Où en est la création, en un mot : ce que la personne y lit d'un coup d'œil. */
function statusTag(creation: CreationOverview): { label: string; className: string; live?: boolean } {
  if (creation.kind === "template") return { label: "Modèle", className: "bg-rec/10 text-rec" };
  switch (creation.state.phase) {
    case "done":
      return { label: "Livré", className: "bg-success/10 text-success" };
    case "review":
      return { label: "À valider", className: "bg-rec/10 text-rec" };
    case "running":
      return { label: "En cours", className: "bg-muted text-foreground", live: true };
    case "failed":
      return { label: "Échec", className: "bg-destructive/10 text-destructive" };
    default:
      return { label: "Brouillon", className: "bg-muted text-muted-foreground" };
  }
}

const duration = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** Une création en vignette 4:5, comme sur la maquette « Mes créations » : l'image, son titre, son état. */
export function CreationTile({ creation, index = 0 }: { creation: CreationOverview; index?: number }) {
  const { label } = CREATION_TYPE_META[creation.type];
  const aspect = aspectOf(creation.width, creation.height);
  const tag = statusTag(creation);
  const video = creation.type === "video" || creation.type === "realistic";

  return (
    <Link href={creationHref(creation)} className="group rise-in" style={{ "--stagger": index } as React.CSSProperties}>
      <div className={cn("relative aspect-[4/5] overflow-hidden rounded-xl shadow-surface transition-shadow group-hover:shadow-raised", !creation.cover && placeholder(creation.name))}>
        {creation.cover ? (
          <CoverMedia cover={creation.cover} />
        ) : (
          <span className="absolute inset-x-[10%] bottom-[12%] line-clamp-3 font-serif text-xl leading-[1.05] tracking-tight">{creation.name}</span>
        )}
        <span className="absolute top-2 left-2 rounded-md bg-black/45 px-1.5 py-0.5 text-[10.5px] font-semibold text-white backdrop-blur-sm">
          {label}
          {aspect ? ` · ${aspect}` : ""}
        </span>
        {video && creation.durationSeconds ? (
          <span className="absolute right-2 bottom-2 rounded-md bg-black/50 px-1.5 py-0.5 text-[10.5px] font-semibold text-white tabular-nums">
            {duration(creation.durationSeconds)}
          </span>
        ) : null}
      </div>
      <p className="mt-2 truncate text-[13.5px] font-medium group-hover:underline">{creation.name}</p>
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-px text-[11.5px] font-medium", tag.className)}>
          {tag.live && <span className="rec-dot size-1.5" />}
          {tag.label}
        </span>
        {creation.kind === "template"
          ? `${creation.iterationCount} version${creation.iterationCount > 1 ? "s" : ""}`
          : formatRelative(creation.updatedAt)}
      </p>
    </Link>
  );
}

/** La dernière case d'un client : une nouvelle création, ce client déjà choisi sur l'accueil. */
export function NewTile({ clientId, label = "Nouvelle pour ce client" }: { clientId: string; label?: string }) {
  return (
    <Link
      href={`/?client=${clientId}`}
      className="flex aspect-[4/5] flex-col items-center justify-center gap-2 self-start rounded-xl border-[1.5px] border-dashed border-input text-[13px] text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
    >
      <span className="flex size-10 items-center justify-center rounded-xl bg-card shadow-surface">
        <PlusIcon className="size-4" />
      </span>
      {label}
    </Link>
  );
}
