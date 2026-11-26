import { cn } from "@/lib/utils";

/** Une couleur par client, tirée de son nom : la même partout, tant qu'il n'a pas de charte à lui. */
const COLORS = ["#00965a", "#ff5b2e", "#1e3a8a", "#6d28d9", "#b45309", "#0f766e", "#be123c", "#18181b"];
export const clientColor = (name: string) => COLORS[[...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % COLORS.length];

/** L'initiale du client sur sa couleur, comme la marque en tête de la maquette « Clients ». */
export function ClientMark({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      style={{ background: clientColor(name) }}
      className={cn("flex size-14 shrink-0 items-center justify-center rounded-2xl font-serif text-[30px] leading-none text-white", className)}
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}
