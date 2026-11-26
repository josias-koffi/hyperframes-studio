"use client";

import {
  BookOpenIcon,
  BlocksIcon,
  BotIcon,
  BoxesIcon,
  ChartColumnIcon,
  FolderOpenIcon,
  HomeIcon,
  InfoIcon,
  LayoutGridIcon,
  LayoutTemplateIcon,
  PaletteIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  WrenchIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Brand } from "@/components/brand";
import { NavUser } from "@/components/layout/nav-user";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { useExpertMode } from "@/lib/expert-mode";
import type { SessionUser } from "@/lib/server-api";
import { cn } from "@/lib/utils";

/** Le menu de tout le monde : trois entrées. */
const ITEMS = [
  { href: "/", icon: HomeIcon, title: "Accueil" },
  { href: "/creations", icon: LayoutGridIcon, title: "Mes créations" },
  { href: "/projects", icon: PaletteIcon, title: "Clients" },
];

/** Ce que le mode expert ajoute : l'atelier complet. */
const EXPERT_ITEMS = [
  { href: "/templates", icon: LayoutTemplateIcon, title: "Templates" },
  { href: "/blocks", icon: BlocksIcon, title: "Blocs" },
  { href: "/assets", icon: FolderOpenIcon, title: "Assets" },
  { href: "/settings/ai", icon: BotIcon, title: "Modèles IA" },
];

const ADMIN_ITEMS = [
  { href: "/admin/models", icon: BoxesIcon, title: "Catalogue des modèles" },
  { href: "/admin/defaults", icon: SlidersHorizontalIcon, title: "Modèles par défaut" },
  { href: "/admin/usage", icon: ChartColumnIcon, title: "Usage et coûts" },
];

type AppSidebarProps = React.ComponentProps<typeof Sidebar> & {
  /** One-shot créations whose checkpoint waits for the user. */
  reviewCount: number;
  /** Templates whose checkpoint waits for the user. */
  templateReviewCount: number;
  /** Créations Claude or a render is working on right now. */
  liveCount: number;
  user: SessionUser;
};

export function AppSidebar({ reviewCount, templateReviewCount, liveCount, user, ...props }: AppSidebarProps) {
  const pathname = usePathname();
  const [expert, setExpert] = useExpertMode();
  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || (pathname.startsWith(`${href}/`) && !pathname.endsWith("/new"));
  const waiting = reviewCount + templateReviewCount;
  // En mode simple, on démarre par une phrase sur l'accueil ; l'expert garde le formulaire complet.
  const newHref = expert ? "/creations/new" : "/";

  const menu = (items: typeof ITEMS) =>
    items.map((item) => (
      <SidebarMenuItem key={item.href}>
        <SidebarMenuButton asChild isActive={isActive(item.href)} tooltip={item.title} className="text-muted-foreground data-active:shadow-surface">
          <Link href={item.href}>
            <item.icon />
            <span>{item.title}</span>
          </Link>
        </SidebarMenuButton>
        {item.href === "/creations" && waiting > 0 && (
          <SidebarMenuBadge title={`${waiting} à valider`} className="bg-warning/15 text-warning peer-hover/menu-button:text-warning">
            {waiting}
          </SidebarMenuBadge>
        )}
        {item.href === "/creations" && waiting === 0 && liveCount > 0 && (
          <SidebarMenuBadge title={`${liveCount} en cours`} className="gap-1.5">
            <span className="rec-dot size-1.5" />
            {liveCount}
          </SidebarMenuBadge>
        )}
      </SidebarMenuItem>
    ));

  return (
    <Sidebar collapsible="icon" {...props}>
      {/* À la hauteur de la barre de titre, sa bordure prolongée : une seule ligne d'un bord à l'autre. */}
      <SidebarHeader className="h-(--header-height) shrink-0 justify-center border-b py-0">
        <SidebarMenu>
          <SidebarMenuItem className="px-1.5 py-1 group-data-[collapsible=icon]:px-0.5">
            <Brand />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent className="flex flex-col gap-3">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  tooltip="Nouvelle création"
                  isActive={pathname === "/creations/new"}
                  className="bg-primary text-primary-foreground shadow-surface hover:bg-primary/90 hover:text-primary-foreground hover:shadow-raised active:bg-primary/90 active:text-primary-foreground data-active:bg-primary data-active:text-primary-foreground"
                >
                  <Link href={newHref}>
                    <PlusIcon />
                    <span>Nouvelle création</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
            <SidebarMenu>{menu(ITEMS)}</SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        {expert && (
          <SidebarGroup>
            <SidebarGroupLabel>Mode expert</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>{menu(EXPERT_ITEMS)}</SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
        {expert && user.role === "admin" && (
          <SidebarGroup>
            <SidebarGroupLabel>Administration</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>{menu(ADMIN_ITEMS)}</SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip={expert ? "Mode expert activé" : "Mode expert"}
              role="switch"
              aria-checked={expert}
              onClick={() => setExpert(!expert)}
              className="text-muted-foreground"
            >
              <WrenchIcon />
              <span>Mode expert</span>
              {/* Un repère visuel d'interrupteur : le bouton entier bascule, pas de contrôle imbriqué. */}
              <span
                aria-hidden
                className={cn(
                  "ml-auto flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors",
                  expert ? "justify-end bg-primary" : "justify-start bg-input",
                )}
              >
                <span className="size-3 rounded-full bg-background shadow-surface" />
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton asChild isActive={isActive("/about")} tooltip="À propos" className="text-muted-foreground">
              <Link href="/about">
                <InfoIcon />
                <span>À propos</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {expert && (
            <SidebarMenuItem>
              <SidebarMenuButton asChild tooltip="Documentation HyperFrames" className="text-muted-foreground">
                <a href="https://hyperframes.heygen.com" target="_blank" rel="noreferrer">
                  <BookOpenIcon />
                  <span>Documentation HyperFrames</span>
                </a>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
        <NavUser user={user} />
      </SidebarFooter>
    </Sidebar>
  );
}
