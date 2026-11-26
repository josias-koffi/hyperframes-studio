import Link from "next/link";
import { cn } from "@/lib/utils";

/** Un filtre en pastille, comme sur les maquettes : encre pleine quand il est actif. */
export function FilterChip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex h-[34px] items-center gap-1.5 rounded-full border bg-card px-3.5 text-[13px] text-muted-foreground transition-colors hover:border-input hover:text-foreground [&_svg]:size-3.5",
        active && "border-primary bg-primary text-primary-foreground hover:border-primary hover:text-primary-foreground",
      )}
    >
      {children}
    </Link>
  );
}
