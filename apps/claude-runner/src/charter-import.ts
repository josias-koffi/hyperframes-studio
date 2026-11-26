import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  charterImportJsonSchema,
  charterImportSchema,
  clientTaskChannel,
  parseJsonAnswer,
  type CharterImport,
  type CharterImportResult,
  type CharterImportTask,
} from "@studio/shared";
import { structuredCall, type ChatPart, type ModelCallContext } from "./structured";

const exec = promisify(execFile);

/** Ce qu'on garde d'une source : assez pour une charte de plusieurs pages, sans noyer l'appel. */
const MAX_TEXT = 40_000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export class SourceError extends Error {}

/** Le texte d'une page web, sans ses scripts, styles ni balises. */
export function htmlText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Un texte sans ses blancs de mise en page : `pdftotext -layout` aligne ses colonnes à coups d'espaces, qui prennent
 * la moitié de la place et feraient couper la fin de la charte (ses pages de couleurs, souvent).
 */
export function compactText(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/** Le texte d'un PDF, par `pdftotext` (poppler) s'il est installé : sinon, on le dit plutôt que d'envoyer du binaire. */
async function pdfText(file: string): Promise<string> {
  try {
    const { stdout } = await exec("pdftotext", ["-layout", "-l", "80", file, "-"], { maxBuffer: 20 * 1024 * 1024, timeout: 60_000 });
    return stdout;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      throw new SourceError("Ce poste ne sait pas lire les PDF (pdftotext manque) : importe plutôt une capture de la charte, ou colle son texte.");
    throw new SourceError(`PDF illisible : ${(error as Error).message}`);
  }
}

/**
 * La source en morceaux de message : du texte, ou une image que le modèle regarde. Un fichier vient du stockage du
 * studio (`download`), une page web est récupérée ici.
 */
export async function readCharterSource(
  source: CharterImportTask["source"],
  download: (storageKey: string, target: string) => Promise<void>,
  fetchImpl: typeof fetch = fetch,
): Promise<{ label: string; parts: ChatPart[] }> {
  if (source.kind === "text") return { label: "le texte collé", parts: [{ type: "text", text: source.text.slice(0, MAX_TEXT) }] };

  if (source.kind === "url") {
    const response = await fetchImpl(source.url, { headers: { "user-agent": "Mozilla/5.0 (studio)", accept: "text/html,*/*" }, signal: AbortSignal.timeout(30_000) }).catch(
      (error: Error) => {
        throw new SourceError(`Page injoignable : ${error.message}`);
      },
    );
    if (!response.ok) throw new SourceError(`La page répond ${response.status}.`);
    const type = response.headers.get("content-type") ?? "";
    if (type.startsWith("image/")) {
      const data = Buffer.from(await response.arrayBuffer());
      if (data.length > MAX_IMAGE_BYTES) throw new SourceError("Image trop lourde (5 Mo au plus).");
      return { label: source.url, parts: [{ type: "image_url", image_url: { url: `data:${type.split(";")[0]};base64,${data.toString("base64")}` } }] };
    }
    const text = htmlText(await response.text());
    if (text.length < 20) throw new SourceError("La page ne contient presque pas de texte : essaie une capture de la charte.");
    return { label: source.url, parts: [{ type: "text", text: text.slice(0, MAX_TEXT) }] };
  }

  const dir = await mkdtemp(join(tmpdir(), "charte-"));
  try {
    const file = join(dir, source.filename.replace(/[^\w.-]+/g, "_") || "source");
    await download(source.storageKey, file);
    if (source.contentType === "application/pdf" || /\.pdf$/i.test(source.filename)) {
      const text = compactText(await pdfText(file));
      if (text.length < 20) throw new SourceError("Ce PDF ne contient pas de texte (pages scannées ?) : importe plutôt une capture.");
      return { label: source.filename, parts: [{ type: "text", text: text.slice(0, MAX_TEXT) }] };
    }
    if (source.contentType.startsWith("image/")) {
      const data = await readFile(file);
      if (data.length > MAX_IMAGE_BYTES) throw new SourceError("Image trop lourde (5 Mo au plus).");
      return { label: source.filename, parts: [{ type: "image_url", image_url: { url: `data:${source.contentType};base64,${data.toString("base64")}` } }] };
    }
    if (source.contentType.startsWith("text/") || /\.(md|txt|html?)$/i.test(source.filename)) {
      const raw = await readFile(file, "utf8");
      return { label: source.filename, parts: [{ type: "text", text: (/html/.test(source.contentType) ? htmlText(raw) : raw).slice(0, MAX_TEXT) }] };
    }
    throw new SourceError("Ce type de fichier ne se lit pas : choisis un PDF, une image ou un texte.");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export const CHARTER_IMPORT_SYSTEM = [
  "Tu lis la charte graphique d'un client (un extrait de PDF, une capture, une page web ou un texte) et tu en tires ce qu'un studio de contenus doit respecter dans ses vidéos, carrousels et images.",
  "Tu réponds uniquement par un objet JSON conforme au schéma, sans texte autour.",
  "",
  "Règles :",
  "- `colors` : les couleurs de la marque, au format #RRGGBB (convertis le RGB ou le CMJN si besoin), la principale en premier. `name` court (« Vert principal »), `role` : dominante, accents, fond, texte… 8 au plus. Aucune couleur inventée : si la source n'en donne pas, laisse la liste vide.",
  "- `fonts` : les polices nommées, avec leur usage (titres, textes…). 4 au plus. Vide si aucune n'est nommée.",
  "- `rules` : les consignes utiles pour un contenu animé, en phrases courtes et impératives (« Logo toujours sur fond blanc », « Jamais de dégradé sur le logo »). Pas de généralités, pas de doublon avec les couleurs et les polices. 15 au plus.",
  "- `summary` : une phrase au tutoiement sur ce que tu as trouvé, ou pourquoi presque rien (« La page ne parle pas de charte »).",
  "- Écris en français.",
].join("\n");

/** L'import : un appel structuré sur la source, vérifié par le schéma. */
export async function runCharterImport(ctx: ModelCallContext & { model: string }, input: { client: string; label: string; parts: ChatPart[] }): Promise<CharterImport | string> {
  const outcome = await structuredCall(ctx, {
    label: "Import de charte",
    name: "charte",
    schema: charterImportJsonSchema(),
    model: ctx.model,
    messages: [
      { role: "system", content: CHARTER_IMPORT_SYSTEM },
      { role: "user", content: [{ type: "text", text: `Client : ${input.client}\nSource : ${input.label}\n\nVoici la charte :` }, ...input.parts] },
    ],
    check: async (content) => parseJsonAnswer(content, charterImportSchema),
  });
  return outcome.value ?? `Import refusé : ${outcome.errors.join(" ; ")}`;
}

/**
 * Une tâche d'import de la file `client` : lit la source, appelle le modèle du cadrage (celui des réglages de la
 * personne, sur son moteur), puis publie le résultat sur le canal de la tâche. Ne lève jamais : l'API attend ce résultat.
 */
export async function processCharterImport(
  task: CharterImportTask,
  deps: {
    client: string;
    download: (storageKey: string, target: string) => Promise<void>;
    publish: (channel: string, message: string) => Promise<unknown>;
    chat: ModelCallContext["chat"];
    grant: () => { baseUrl: string; token: string; revoke(): void } | null;
    timeoutMs: number;
    fetchImpl?: typeof fetch;
  },
): Promise<CharterImportResult> {
  const model = task.ai.models.cadrage ?? task.ai.models.brief;
  const onClaudeCode = task.ai.backend === "claude-code";
  const grant = onClaudeCode ? null : deps.grant();
  let result: CharterImportResult;
  try {
    if (!model) throw new SourceError("Aucun modèle pour le cadrage : choisis-le dans les réglages IA.");
    if (onClaudeCode && !deps.chat) throw new SourceError("La commande claude est introuvable sur ce poste.");
    if (!onClaudeCode && !grant) throw new SourceError("OpenRouter n'est pas configuré : ajoute sa clé, ou passe sur Claude Code.");
    const source = await readCharterSource(task.source, deps.download, deps.fetchImpl);
    const found = await runCharterImport(
      { model, chat: onClaudeCode ? deps.chat : null, openrouter: grant, timeoutMs: deps.timeoutMs, onEvent: () => {} },
      { client: deps.client, ...source },
    );
    result = typeof found === "string" ? { ok: false, error: found } : { ok: true, found };
  } catch (error) {
    result = { ok: false, error: error instanceof SourceError ? error.message : `Import impossible : ${(error as Error).message}` };
  } finally {
    grant?.revoke();
  }
  await deps.publish(clientTaskChannel(task.taskId), JSON.stringify(result));
  return result;
}
