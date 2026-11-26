import { SidebarTrigger } from "@/components/ui/sidebar";
import { HeaderBreadcrumb } from "./header-breadcrumb";
import { RefreshButton } from "./refresh-button";
import { ThemeToggle } from "./theme-toggle";

/**
 * La seule barre de titre, comme sur les maquettes : menu, fil d'Ariane, puis thème et rafraîchir. Sur le bureau elle
 * déplace la fenêtre et laisse la place de ses boutons (`data-window-header`, voir globals.css).
 */
export function SiteHeader() {
  return (
    <header data-window-header className="flex h-(--header-height) shrink-0 items-center gap-2 border-b px-3">
      <SidebarTrigger className="text-muted-foreground" />
      <HeaderBreadcrumb />
      <div className="ml-auto flex items-center gap-1">
        <ThemeToggle />
        <RefreshButton />
      </div>
    </header>
  );
}
