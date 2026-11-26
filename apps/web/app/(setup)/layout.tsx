import { redirect } from "next/navigation";
import { WindowBar } from "@/components/layout/window-bar";
import { readSessionUser } from "@/lib/server-api";

/** Le premier lancement : plein écran, sans barre latérale, sous la barre de la fenêtre. */
export default async function SetupLayout({ children }: LayoutProps<"/">) {
  if (!(await readSessionUser())) redirect("/login");
  return (
    <div className="flex h-svh flex-col overflow-clip">
      <WindowBar />
      <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
    </div>
  );
}
