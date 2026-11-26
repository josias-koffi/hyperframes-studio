"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment } from "react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { useCrumbLabels } from "./crumb-label";

const SEGMENTS: Record<string, string> = {
  projects: "Clients",
  creations: "Mes créations",
  templates: "Templates",
  blocks: "Blocs",
  new: "Nouvelle création",
  assets: "Assets",
  brief: "Brief",
  variables: "Variables",
  iterations: "Itérations",
  footage: "Analyse des rushs",
  storyboard: "Storyboard",
  keyframes: "Images clés",
  shots: "Plans",
  media: "Voix et musique",
  build: "Build",
  exports: "Exports",
  studio: "Studio HyperFrames",
  settings: "Paramètres",
  about: "À propos",
  ai: "Modèles IA",
  admin: "Administration",
  models: "Catalogue des modèles",
  defaults: "Modèles par défaut",
  usage: "Usage et coûts",
};

/** Derived from the path; an id segment shows the label its page published (project, création or iteration name). */
export function HeaderBreadcrumb() {
  const segments = usePathname().split("/").filter(Boolean);
  const labels = useCrumbLabels();
  const crumbs = [
    { href: "/", label: "Accueil" },
    ...segments
      .map((segment, index) => ({
        href: `/${segments.slice(0, index + 1).join("/")}`,
        label: labels[segment] ?? SEGMENTS[segment] ?? "Détail",
        // Sous un projet, `creations` n'a pas de page : le projet liste ses créations. Seul `/creations` en a une.
        hidden: segment === "creations" && index > 0,
      }))
      .filter((crumb) => !crumb.hidden),
  ];

  return (
    <Breadcrumb>
      <BreadcrumbList>
        {crumbs.map((crumb, index) => (
          <Fragment key={crumb.href}>
            {index > 0 && <BreadcrumbSeparator className={index < crumbs.length - 1 ? "hidden sm:block" : undefined} />}
            <BreadcrumbItem className={index < crumbs.length - 1 ? "hidden sm:inline-flex" : undefined}>
              {index === crumbs.length - 1 ? (
                <BreadcrumbPage className="max-w-48 truncate">{crumb.label}</BreadcrumbPage>
              ) : (
                <BreadcrumbLink asChild>
                  <Link href={crumb.href}>{crumb.label}</Link>
                </BreadcrumbLink>
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
