"use client";

import type { CharterImport, CharterSource } from "@studio/shared/browser";
import { BookOpenIcon, LoaderIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { clientApi } from "@/lib/api";
import { cn } from "@/lib/utils";

export type CharterFile = { id: string; filename: string; contentType: string };

type ImportStatus = { status: "running" } | { status: "done"; ok: true; found: CharterImport } | { status: "done"; ok: false; error: string };

/**
 * « Importer une charte graphique » : un fichier du client (PDF, image, texte), une page web ou du texte collé.
 * Claude en tire couleurs, polices et règles ; la personne relit, puis applique.
 */
export function CharterImportBox({ projectId, files, onApply }: { projectId: string; files: CharterFile[]; onApply: (found: CharterImport, label: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"file" | "url" | "text">(files.length ? "file" : "url");
  const [fileId, setFileId] = useState(files[0]?.id ?? "");
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [taskId, setTaskId] = useState<string | null>(null);
  const [found, setFound] = useState<CharterImport | null>(null);
  const label = useRef("");

  // Tant que l'import tourne, la page relit son état toutes les deux secondes.
  useEffect(() => {
    if (!taskId) return;
    const timer = setInterval(async () => {
      try {
        const state = await clientApi<ImportStatus>(`/projects/${projectId}/charter/import/${taskId}`);
        if (state.status === "running") return;
        clearInterval(timer);
        setTaskId(null);
        if (state.ok) setFound(state.found);
        else toast.error(state.error);
      } catch (error) {
        clearInterval(timer);
        setTaskId(null);
        toast.error((error as Error).message);
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [taskId, projectId]);

  async function start() {
    const source: CharterSource | null =
      tab === "file" && fileId ? { kind: "asset", assetId: fileId } : tab === "url" && url.trim() ? { kind: "url", url: url.trim() } : tab === "text" && text.trim().length >= 20 ? { kind: "text", text } : null;
    if (!source) return;
    label.current = tab === "file" ? (files.find((f) => f.id === fileId)?.filename ?? "fichier") : tab === "url" ? url.trim() : "texte collé";
    setFound(null);
    try {
      const { taskId: id } = await clientApi<{ taskId: string }>(`/projects/${projectId}/charter/import`, { method: "POST", body: JSON.stringify(source) });
      setTaskId(id);
    } catch (error) {
      toast.error((error as Error).message);
    }
  }

  async function apply() {
    if (found && (await onApply(found, `Importée : ${label.current}`))) {
      toast.success("Charte mise à jour");
      setOpen(false);
      setFound(null);
    }
  }

  const running = !!taskId;
  const ready = tab === "file" ? !!fileId : tab === "url" ? /^https?:\/\/\S+\.\S+/.test(url.trim()) : text.trim().length >= 20;

  return (
    <>
      <div className="flex items-center gap-3 rounded-xl border-[1.5px] border-dashed border-input p-3.5">
        <span className="flex size-[38px] shrink-0 items-center justify-center rounded-[10px] bg-muted">
          <BookOpenIcon className="size-4" />
        </span>
        <div className="flex-1">
          <b className="block text-[13px] font-semibold">Importer une charte graphique</b>
          <span className="text-[12.5px] text-muted-foreground">PDF, image ou lien : Claude en extrait couleurs, polices et règles.</span>
        </div>
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          Choisir
        </Button>
      </div>

      <Dialog open={open} onOpenChange={(next) => !running && setOpen(next)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Importer une charte graphique</DialogTitle>
            <DialogDescription>Claude la lit avec ton abonnement ou ton modèle habituel. Tu relis ce qu&apos;il a trouvé avant de l&apos;appliquer.</DialogDescription>
          </DialogHeader>

          {found ? (
            <div className="-mx-1 max-h-[55vh] space-y-4 overflow-y-auto px-1 text-[13px]">
              <p>{found.summary}</p>
              {found.colors.length > 0 && (
                <div className="flex flex-wrap gap-2.5">
                  {found.colors.map((color) => (
                    <div key={color.name + color.hex} className="w-16">
                      <div className="h-10 rounded-lg shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)]" style={{ background: color.hex }} />
                      <p className="mt-1 truncate text-[11.5px] font-medium">{color.name}</p>
                      <p className="text-[11px] text-muted-foreground">{color.hex.toUpperCase()}</p>
                    </div>
                  ))}
                </div>
              )}
              {found.fonts.length > 0 && <p>Polices : {found.fonts.map((f) => `${f.name}${f.usage ? ` (${f.usage})` : ""}`).join(", ")}</p>}
              {found.rules.length > 0 && (
                <ul className="list-disc space-y-1 pl-5">
                  {found.rules.map((rule) => (
                    <li key={rule}>{rule}</li>
                  ))}
                </ul>
              )}
              <p className="text-[12px] text-muted-foreground">Les couleurs et les polices trouvées remplacent les tiennes ; les règles s&apos;ajoutent.</p>
            </div>
          ) : (
            <Tabs value={tab} onValueChange={(value) => setTab(value as typeof tab)}>
              <TabsList>
                <TabsTrigger value="file">Fichier du client</TabsTrigger>
                <TabsTrigger value="url">Lien</TabsTrigger>
                <TabsTrigger value="text">Texte</TabsTrigger>
              </TabsList>
              <TabsContent value="file" className="pt-2">
                {files.length ? (
                  <div className="max-h-56 space-y-1 overflow-y-auto">
                    {files.map((file) => (
                      <button
                        key={file.id}
                        type="button"
                        onClick={() => setFileId(file.id)}
                        className={cn("flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-[13px]", fileId === file.id && "border-primary ring-1 ring-primary")}
                      >
                        <span className="truncate">{file.filename}</span>
                        <span className="ml-3 shrink-0 text-[11.5px] text-muted-foreground">{file.contentType === "application/pdf" ? "PDF" : file.contentType.split("/")[0]}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-[13px] text-muted-foreground">Aucun PDF ni image dans les fichiers du client : ajoute la charte dans ses fichiers, ou passe par un lien.</p>
                )}
              </TabsContent>
              <TabsContent value="url" className="pt-2">
                <Input aria-label="Lien de la charte" placeholder="https://marque.com/charte" value={url} onChange={(e) => setUrl(e.target.value)} />
              </TabsContent>
              <TabsContent value="text" className="pt-2">
                <Textarea aria-label="Texte de la charte" rows={7} placeholder="Colle ici le texte de la charte…" value={text} onChange={(e) => setText(e.target.value)} maxLength={50_000} />
              </TabsContent>
            </Tabs>
          )}

          <DialogFooter>
            {found ? (
              <>
                <Button variant="ghost" onClick={() => setFound(null)}>
                  Recommencer
                </Button>
                <Button onClick={apply}>Appliquer à la charte</Button>
              </>
            ) : (
              <Button onClick={start} disabled={!ready || running}>
                {running && <LoaderIcon className="animate-spin" />}
                {running ? "Claude lit la charte…" : "Lancer l'import"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
