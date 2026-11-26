// Le catalogue « studio » : les seuls composants que l'agent peut afficher. Le rendu est le nôtre (styles des
// maquettes) ; l'agent ne fournit que des données et des actions, jamais de code.
import { createComponentImplementation } from "@a2ui/react";
import { Catalog } from "@a2ui/web_core";
import { CommonSchemas as S } from "@a2ui/web_core/v1_0";
import { z } from "zod";

export const CATALOG_ID = "https://studio.local/catalogs/studio/v1.json";

const childId = (c) => (typeof c === "string" ? c : c.id);
const childBase = (c) => (typeof c === "string" ? undefined : c.basePath);

const AgentText = createComponentImplementation(
  { name: "AgentText", schema: z.object({ text: S.DynamicString }) },
  ({ props }) => <div className="txt"><p>{props.text}</p></div>,
);

const AgentCard = createComponentImplementation(
  { name: "AgentCard", schema: z.object({ intro: S.DynamicString, children: S.ChildList }) },
  ({ props, buildChild }) => (
    <div>
      {props.intro && <div className="txt"><p>{props.intro}</p></div>}
      <div className="ai-card">
        {(props.children ?? []).map((c) => (
          <div key={childId(c)}>{buildChild(childId(c), childBase(c))}</div>
        ))}
      </div>
    </div>
  ),
);

const QuestionChips = createComponentImplementation(
  {
    name: "QuestionChips",
    schema: z.object({
      label: S.DynamicString,
      options: z.array(z.string()),
      recommended: z.string().optional(),
      value: S.DynamicString,
    }),
  },
  ({ props }) => (
    <div className="q">
      <div className="ql">{props.label}</div>
      <div className="row wrap" style={{ gap: 6 }}>
        {props.options.map((o) => (
          <button key={o} className={`chip ${props.value === o ? "on" : ""}`} onClick={() => props.setValue(o)}>
            {o}
            {o === props.recommended && <span className="rec">conseillé</span>}
          </button>
        ))}
      </div>
    </div>
  ),
);

const PrimaryButton = createComponentImplementation(
  { name: "PrimaryButton", schema: z.object({ label: S.DynamicString, action: S.Action }) },
  ({ props }) => (
    <div className="actions">
      <button className="btn primary sm" onClick={() => props.action()}>{props.label}</button>
    </div>
  ),
);

const StylePicker = createComponentImplementation(
  {
    name: "StylePicker",
    schema: z.object({
      styles: z.array(z.object({ key: z.string(), name: z.string(), desc: z.string(), tone: z.string() })),
      picked: S.DynamicString,
      action: S.Action,
    }),
  },
  ({ props }) => (
    <>
      <div className="pistes">
        {props.styles.map((s) => (
          <button key={s.key} className={`piste ${props.picked === s.key ? "on" : ""}`} onClick={() => props.setPicked(s.key)}>
            <div className={`thumb-v th-${s.tone}`}><span className="cap serif" style={{ fontSize: 17 }}>{s.name}</span></div>
            <div className="n">{s.name}</div>
            <div className="d">{s.desc}</div>
          </button>
        ))}
      </div>
      <div className="actions">
        <button className="btn primary sm" onClick={() => props.action()}>
          Partir sur « {props.styles.find((s) => s.key === props.picked)?.name} »
        </button>
      </div>
    </>
  ),
);

const ScenePlan = createComponentImplementation(
  { name: "ScenePlan", schema: z.object({ scenes: z.array(z.object({ title: z.string(), seconds: z.number() })) }) },
  ({ props }) => (
    <div className="scenes">
      {props.scenes.map((s, i) => (
        <div className="scene" key={i}>
          <span className="n">{i + 1}</span>
          <div className={`thumb-v th-${i % 2 ? "e" : "c"}`} />
          <div className="t">{s.title}</div>
          <span className="d">0:{String(s.seconds).padStart(2, "0")}</span>
        </div>
      ))}
    </div>
  ),
);

const Progress = createComponentImplementation(
  { name: "Progress", schema: z.object({ steps: S.DynamicValue, percent: S.DynamicNumber }) },
  ({ props }) => (
    <div className="progress">
      <div className="big-bar"><i style={{ width: `${props.percent ?? 0}%` }} /></div>
      {(props.steps ?? []).map((s, i) => (
        <div key={i} className={s.done ? "ok" : ""}>{s.done ? "✓" : "○"} {s.label}</div>
      ))}
    </div>
  ),
);

const BriefCard = createComponentImplementation(
  { name: "BriefCard", schema: z.object({ title: S.DynamicString, fields: S.DynamicValue }) },
  ({ props }) => (
    <div className="card brief-card">
      <span className="tag accent">Ce que j'ai compris</span>
      <h2>{props.title}</h2>
      <dl>
        {(props.fields ?? []).map((f) => (
          <div className="kv" key={f.label}>
            <dt>{f.label}</dt>
            <dd><span className={f.fresh ? "new" : ""}>{f.value}</span></dd>
          </div>
        ))}
      </dl>
    </div>
  ),
);

export const studioCatalog = new Catalog(CATALOG_ID, "1.0", [
  AgentText,
  AgentCard,
  QuestionChips,
  PrimaryButton,
  StylePicker,
  ScenePlan,
  Progress,
  BriefCard,
]);
