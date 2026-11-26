import type { Metadata } from "next";
import { ConversationLoader } from "@/components/conversation/conversation-loader";
import { type Creation } from "@/lib/api";
import { serverApi } from "@/lib/server-api";

export async function generateMetadata({ params }: PageProps<"/projects/[id]/creations/[creationId]">): Promise<Metadata> {
  const { creationId: id } = await params;
  return { title: (await serverApi<Creation>(`/creations/${id}`)).name };
}

/** La création en conversation : chaque étape y devient une carte ; les pages d'étapes restent en mode expert. */
export default async function CreationPage({ params }: PageProps<"/projects/[id]/creations/[creationId]">) {
  const { creationId } = await params;
  return <ConversationLoader creationId={creationId} />;
}
