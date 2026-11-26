import { AppSidebar } from "@/components/layout/app-sidebar";
import { CrumbLabelProvider } from "@/components/layout/crumb-label";
import { SiteHeader } from "@/components/layout/site-header";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { redirect } from "next/navigation";
import { loadCreations } from "@/lib/overview";
import { readSessionUser } from "@/lib/server-api";

/** Sidebar counters must not take the whole shell down when the API is unreachable: the page will say so. */
async function loadCounters() {
  try {
    const creations = await loadCreations();
    const review = creations.filter((creation) => creation.state.phase === "review");
    return {
      reviewCount: review.filter((creation) => creation.kind === "oneshot").length,
      templateReviewCount: review.filter((creation) => creation.kind === "template").length,
      liveCount: creations.filter((creation) => creation.state.phase === "running" || creation.state.rendering).length,
    };
  } catch {
    return { reviewCount: 0, templateReviewCount: 0, liveCount: 0 };
  }
}

export default async function StudioLayout({ children }: LayoutProps<"/">) {
  const user = await readSessionUser();
  if (!user) redirect("/login");
  const counters = await loadCounters();

  return (
    // Un écran de haut, tout à plat sur le fond chaud (maquettes) : la barre latérale, une barre de titre, et seul le
    // contenu dessous défile. Une page en pleine largeur (la conversation) porte `data-fullbleed` : pas de marges.
    <SidebarProvider
      className="h-svh overflow-clip"
      style={
        {
          "--sidebar-width": "calc(var(--spacing) * 58)",
          "--header-height": "calc(var(--spacing) * 11)",
        } as React.CSSProperties
      }
    >
      <CrumbLabelProvider>
        <AppSidebar user={user} {...counters} />
        <SidebarInset className="min-h-0 min-w-0 overflow-clip">
          <SiteHeader />
          <div className="@container/main flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto py-4 *:shrink-0 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300 md:py-6 has-[>[data-fullbleed]]:gap-0 has-[>[data-fullbleed]]:overflow-hidden has-[>[data-fullbleed]]:py-0 has-[>[data-fullbleed]]:*:shrink">
            {children}
          </div>
        </SidebarInset>
      </CrumbLabelProvider>
    </SidebarProvider>
  );
}
