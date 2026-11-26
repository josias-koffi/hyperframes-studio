import type { Metadata } from "next";
import { WelcomeSteps } from "@/components/setup/welcome-steps";
import { serverApi } from "@/lib/server-api";
import type { SetupStatus } from "@/lib/setup";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Bienvenue" };

/** Premier lancement : l'assistant IA, le premier client, puis l'accueil. On peut y revenir à tout moment. */
export default async function WelcomePage() {
  const status = await serverApi<SetupStatus>("/setup");
  return <WelcomeSteps status={status} />;
}
