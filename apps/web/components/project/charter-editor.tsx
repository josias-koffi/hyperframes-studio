"use client";

import { mergeCharterImport, settleSuggestion, type Charter, type CharterColor, type CharterFont } from "@studio/shared/browser";
import { CheckIcon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { clientApi } from "@/lib/api";
import { CharterImportBox, type CharterFile } from "./charter-import-dialog";
import { projectHref } from "@/lib/creation-state";
import { cn } from "@/lib/utils";

/** Le modèle de voix de la personne : ses voix, et celle des réglages. Absent si aucun n'est configuré. */
export type CharterTts = { model: string; label: string; voices: string[]; current: string | null } | null;
export type CharterImage = { filename: string; url: string };

const SETTINGS_VOICE = "__settings__";

function Card({ title, extra, action, children }: { title: string; extra?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-[22px] border bg-card p-5 shadow-surface">
      <h2 className="mb-3.5 flex items-center gap-2 text-[15px] font-semibold tracking-tight">
        {title}
        {extra}
        <span className="ml-auto">{action}</span>
      </h2>
      {children}
    </section>
  );
}

/** Un bouton discret « Modifier », puis « Annuler » et « Enregistrer » le temps d'éditer une carte. */
function EditActions({ editing, onEdit, onCancel, onSave }: { editing: boolean; onEdit: () => void; onCancel: () => void; onSave: () => void }) {
  if (!editing)
    return (
      <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={onEdit}>
        <PencilIcon />
        Modifier
      </Button>
    );
  return (
    <span className="flex gap-1.5">
      <Button variant="ghost" size="sm" onClick={onCancel}>
        Annuler
      </Button>
      <Button size="sm" onClick={onSave}>
        Enregistrer
      </Button>
    </span>
  );
}

/**
 * La charte d'un client, carte par carte comme la maquette 7 : couleurs, polices, règles retenues, voix et logo.
 * Chaque changement enregistre la charte entière ; le runner l'ajoute au contexte que Claude lit à chaque étape.
 */
export function CharterEditor({
  projectId,
  initial,
  tts,
  images,
  files,
  children,
}: {
  projectId: string;
  initial: Charter;
  tts: CharterTts;
  images: CharterImage[];
  /** Les fichiers du client qu'un import sait lire (PDF, images, textes). */
  files: CharterFile[];
  /** Ce qui suit la charte dans la colonne de droite (contexte du client, fichiers). */
  children?: React.ReactNode;
}) {
  const [charter, setCharter] = useState(initial);
  const [colors, setColors] = useState<CharterColor[] | null>(null);
  const [fonts, setFonts] = useState<CharterFont[] | null>(null);
  const [rule, setRule] = useState("");

  async function save(next: Charter) {
    const previous = charter;
    setCharter(next);
    try {
      const project = await clientApi<{ charter: Charter }>(`/projects/${projectId}`, { method: "PATCH", body: JSON.stringify({ charter: next }) });
      setCharter(project.charter);
      return true;
    } catch (error) {
      setCharter(previous);
      toast.error((error as Error).message);
      return false;
    }
  }

  /** Une suggestion passe par sa route : la charte en base a pu en recevoir d'autres depuis l'ouverture de la page. */
  async function settle(id: string, accept: boolean) {
    const previous = charter;
    setCharter(settleSuggestion(charter, id, accept));
    try {
      const project = await clientApi<{ charter: Charter }>(`/projects/${projectId}/charter/suggestions/${id}`, { method: "POST", body: JSON.stringify({ accept }) });
      setCharter(project.charter);
    } catch (error) {
      setCharter(previous);
      toast.error((error as Error).message);
    }
  }

  function addRule() {
    const text = rule.trim();
    if (!text) return;
    const at = new Date().toISOString();
    void save({ ...charter, rules: [...charter.rules, { id: `r${Date.now().toString(36)}`, text, enabled: true, source: "Ajoutée à la main", at }] }).then(
      (ok) => ok && setRule(""),
    );
  }

  const activeRules = charter.rules.filter((r) => r.enabled).length;
  const voice = tts && charter.voice?.ttsModel === tts.model ? charter.voice.voice : SETTINGS_VOICE;

  const left = (
    <div className="grid content-start gap-[18px]">
      <Card
        title="Couleurs"
        action={
          <EditActions
            editing={!!colors}
            onEdit={() => setColors(charter.colors.length ? charter.colors : [{ name: "Principale", hex: "#18181b", role: "dominante" }])}
            onCancel={() => setColors(null)}
            onSave={() => colors && void save({ ...charter, colors: colors.filter((c) => c.name.trim()) }).then((ok) => ok && setColors(null))}
          />
        }
      >
        {colors ? (
          <div className="space-y-2">
            {colors.map((color, index) => {
              const set = (patch: Partial<CharterColor>) => setColors(colors.map((c, i) => (i === index ? { ...c, ...patch } : c)));
              return (
                <div key={index} className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label={`Couleur ${color.name}`}
                    value={color.hex}
                    onChange={(e) => set({ hex: e.target.value })}
                    className="size-9 shrink-0 cursor-pointer rounded-lg border bg-transparent p-0.5"
                  />
                  <Input aria-label="Nom" value={color.name} onChange={(e) => set({ name: e.target.value })} className="h-9" maxLength={40} />
                  <Input aria-label="Rôle" placeholder="dominante, accents, fond…" value={color.role} onChange={(e) => set({ role: e.target.value })} className="h-9" maxLength={40} />
                  <Button variant="ghost" size="icon" aria-label="Retirer" onClick={() => setColors(colors.filter((_, i) => i !== index))}>
                    <Trash2Icon />
                  </Button>
                </div>
              );
            })}
            {colors.length < 10 && (
              <Button variant="outline" size="sm" onClick={() => setColors([...colors, { name: "", hex: "#ff5b2e", role: "" }])}>
                <PlusIcon />
                Ajouter une couleur
              </Button>
            )}
          </div>
        ) : charter.colors.length ? (
          <div className="flex flex-wrap gap-3">
            {charter.colors.map((color) => (
              <div key={color.name + color.hex}>
                <div className="h-14 w-[72px] rounded-xl shadow-[inset_0_0_0_1px_rgb(0_0_0/0.08)]" style={{ background: color.hex }} />
                <b className="mt-1.5 block text-[12.5px] font-medium">{color.name}</b>
                <span className="text-[11.5px] text-muted-foreground tabular-nums">
                  {color.hex.toUpperCase()}
                  {color.role ? ` · ${color.role}` : ""}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[13px] text-muted-foreground">Aucune couleur : Claude choisit selon la direction visuelle de chaque création.</p>
        )}
        {charter.colors.length > 0 && !colors && (
          <p className="mt-3.5 flex items-center gap-2.5 rounded-xl bg-success/10 p-3 text-[13px] text-success">
            <CheckIcon className="size-4 shrink-0" />
            Claude s&apos;en tient à ces couleurs dans chaque création de ce client.
          </p>
        )}
      </Card>

      <Card
        title="Typographie"
        action={
          <EditActions
            editing={!!fonts}
            onEdit={() => setFonts(charter.fonts.length ? charter.fonts : [{ name: "", usage: "titres" }])}
            onCancel={() => setFonts(null)}
            onSave={() => fonts && void save({ ...charter, fonts: fonts.filter((f) => f.name.trim()) }).then((ok) => ok && setFonts(null))}
          />
        }
      >
        {fonts ? (
          <div className="space-y-2">
            {fonts.map((font, index) => {
              const set = (patch: Partial<CharterFont>) => setFonts(fonts.map((f, i) => (i === index ? { ...f, ...patch } : f)));
              return (
                <div key={index} className="flex items-center gap-2">
                  <Input aria-label="Police" placeholder="Open Sans Bold" value={font.name} onChange={(e) => set({ name: e.target.value })} className="h-9" maxLength={60} />
                  <Input aria-label="Usage" placeholder="titres, textes…" value={font.usage} onChange={(e) => set({ usage: e.target.value })} className="h-9" maxLength={60} />
                  <Button variant="ghost" size="icon" aria-label="Retirer" onClick={() => setFonts(fonts.filter((_, i) => i !== index))}>
                    <Trash2Icon />
                  </Button>
                </div>
              );
            })}
            {fonts.length < 4 && (
              <Button variant="outline" size="sm" onClick={() => setFonts([...fonts, { name: "", usage: "" }])}>
                <PlusIcon />
                Ajouter une police
              </Button>
            )}
          </div>
        ) : charter.fonts.length ? (
          <div className="grid grid-cols-2 gap-3">
            {charter.fonts.map((font) => (
              <div key={font.name} className="rounded-xl border p-3.5">
                <div className="text-[34px] leading-none" style={{ fontFamily: `"${font.name}", var(--font-sans)` }}>
                  Aa
                </div>
                <b className="mt-2 block text-[12.5px] font-medium">{font.name}</b>
                <span className="text-[11.5px] text-muted-foreground">{font.usage}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-[13px] text-muted-foreground">Aucune police imposée.</p>
        )}
      </Card>

      <Card
        title="Ce que Claude a retenu"
        extra={
          charter.rules.length > 0 && (
            <span className="rounded-full bg-muted px-2 py-px text-[11.5px] font-medium text-muted-foreground">
              {activeRules} règle{activeRules > 1 ? "s" : ""}
            </span>
          )
        }
      >
        {charter.suggestions.length > 0 && (
          <ul className="mb-3 space-y-2">
            {charter.suggestions.map((item) => (
              <li key={item.id} className="rounded-xl border border-dashed border-rec/40 bg-rec/5 p-3">
                <p className="text-[13.5px]">{item.text}</p>
                <p className="text-[11.5px] text-muted-foreground">Repérée dans « {item.source || "une création"} » : à retenir ?</p>
                <div className="mt-2 flex gap-1.5">
                  <Button size="sm" onClick={() => void settle(item.id, true)}>
                    Retenir
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void settle(item.id, false)}>
                    Ignorer
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <ul>
          {charter.rules.map((item) => (
            <li key={item.id} className="group grid grid-cols-[1fr_auto_auto] items-center gap-3 border-t py-2.5 first:border-t-0 first:pt-0">
              <div className={cn(!item.enabled && "text-muted-foreground line-through")}>
                <p className="text-[13.5px]">{item.text}</p>
                {item.source && (
                  <p className="text-[11.5px] text-muted-foreground">
                    {item.source}
                    {item.at && ` · ${new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(new Date(item.at))}`}
                  </p>
                )}
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Supprimer la règle"
                className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                onClick={() => void save({ ...charter, rules: charter.rules.filter((r) => r.id !== item.id) })}
              >
                <Trash2Icon />
              </Button>
              <Switch
                aria-label={item.enabled ? "Désactiver la règle" : "Activer la règle"}
                checked={item.enabled}
                onCheckedChange={(enabled) => void save({ ...charter, rules: charter.rules.map((r) => (r.id === item.id ? { ...r, enabled } : r)) })}
              />
            </li>
          ))}
        </ul>
        <form
          className={cn("flex gap-2", charter.rules.length > 0 && "mt-3")}
          onSubmit={(e) => {
            e.preventDefault();
            addRule();
          }}
        >
          <Input aria-label="Nouvelle règle" placeholder="Ex. : textes de 28 px minimum" value={rule} onChange={(e) => setRule(e.target.value)} maxLength={200} className="h-9" />
          <Button type="submit" variant="outline" size="sm" className="h-9" disabled={!rule.trim() || charter.rules.length >= 50}>
            <PlusIcon />
            Ajouter
          </Button>
        </form>
      </Card>
    </div>
  );

  const right = (
    <div className="grid content-start gap-[18px]">
      <Card title="Voix">
        {tts && tts.voices.length > 0 ? (
          <>
            <Select
              value={voice}
              onValueChange={(value) => void save({ ...charter, voice: value === SETTINGS_VOICE ? null : { ttsModel: tts.model, voice: value } })}
            >
              <SelectTrigger aria-label="Voix du client" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={SETTINGS_VOICE}>Celle de mes réglages{tts.current ? ` (${tts.current})` : ""}</SelectItem>
                {tts.voices.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="mt-2 text-[12px] text-muted-foreground">Voix off de chaque vidéo de ce client, avec {tts.label}.</p>
          </>
        ) : (
          <p className="text-[13px] text-muted-foreground">
            Aucun modèle de voix configuré.{" "}
            <Link href="/settings/ai" className="underline">
              Réglages IA
            </Link>
          </p>
        )}
        {charter.voice && tts && charter.voice.ttsModel !== tts.model && (
          <p className="mt-2 text-[12px] text-warning">
            « {charter.voice.voice} » a été choisie pour un autre modèle de voix : la voix des réglages s&apos;applique.
          </p>
        )}
      </Card>

      <Card title="Logo">
        <div className="flex flex-wrap gap-2.5">
          {images.map((image) => {
            const on = charter.logo === image.filename;
            return (
              <button
                key={image.filename}
                type="button"
                aria-pressed={on}
                aria-label={on ? `Logo du client : ${image.filename} (retirer)` : `Utiliser ${image.filename} comme logo`}
                title={on ? "Logo du client (cliquer pour retirer)" : `Utiliser ${image.filename} comme logo`}
                onClick={() => void save({ ...charter, logo: on ? null : image.filename })}
                className={cn("relative size-[84px] overflow-hidden rounded-xl border bg-white p-1.5 transition-shadow", on && "ring-2 ring-primary ring-offset-2 ring-offset-card")}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- fichier du client, servi par l'API */}
                <img src={image.url} alt="" className="size-full object-contain" />
                {on && (
                  <span className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <CheckIcon className="size-3" />
                  </span>
                )}
              </button>
            );
          })}
          <Link
            href={projectHref(projectId, "assets")}
            aria-label="Ajouter des fichiers"
            className="flex size-[84px] items-center justify-center rounded-xl bg-muted text-xl text-muted-foreground hover:text-foreground"
          >
            +
          </Link>
        </div>
        <p className="mt-2 text-[12px] text-muted-foreground">
          {charter.logo ? "Claude l'utilise tel quel, sans jamais le redessiner." : images.length ? "Clique sur l'image qui sert de logo." : "Ajoute le logo dans les fichiers du client."}
        </p>
      </Card>
      <CharterImportBox projectId={projectId} files={files} onApply={(found, label) => save(mergeCharterImport(charter, found, label, new Date().toISOString()))} />
      {children}
    </div>
  );

  return (
    <div className="grid items-start gap-[18px] lg:grid-cols-[1.2fr_1fr]">
      {left}
      {right}
    </div>
  );
}
