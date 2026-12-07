import type { PollConfigInput, PollResultsVisibility, ScoreConfigInput, SpecialPostInput } from "@perfectly/contracts";

export interface SpecialDraft {
  topic: string;
  items: string[];
  closesAt: string;
  allowChange: boolean;
  mode: PollConfigInput["mode"];
  resultsVisibility: PollResultsVisibility;
  minScore: string;
  maxScore: string;
  instructions: string;
}

export interface DraftProps {
  value: SpecialDraft;
  update: (patch: Partial<SpecialDraft>) => void;
  disabled: boolean;
}

export const pollVisibilityLabels: Record<PollResultsVisibility, string> = {
  ALWAYS: "所有人可见",
  AFTER_PARTICIPATION: "投票后可见，截止后公开",
  AFTER_CLOSE: "截止后公开",
};

export function initialSpecialDraft(minimum: number): SpecialDraft {
  return {
    topic: "", items: Array.from({ length: minimum }, () => ""), closesAt: "", allowChange: false,
    mode: "SINGLE", resultsVisibility: "ALWAYS", minScore: "1", maxScore: "5", instructions: "",
  };
}

function cleanDraft(value: SpecialDraft, minimum: number, itemLabel: string) {
  const topic = value.topic.trim();
  const items = value.items.map((item) => item.trim()).filter(Boolean);
  if (!topic) throw new Error("请填写主题");
  if (items.length < minimum) throw new Error(`请填写至少 ${minimum} 个${itemLabel}`);
  if (new Set(items).size !== items.length) throw new Error(`${itemLabel}不能重复`);
  const time = value.closesAt ? new Date(value.closesAt) : null;
  if (time && (!Number.isFinite(time.getTime()) || time.getTime() <= Date.now())) throw new Error("请选择未来的截止时间");
  return { topic, items, closesAt: time?.toISOString() ?? null, allowChange: value.allowChange };
}

export function pollInput(value: SpecialDraft): SpecialPostInput {
  const { items, ...base } = cleanDraft(value, 2, "投票选项");
  return { postType: "POLL", typeConfig: { ...base, options: items, mode: value.mode, resultsVisibility: value.resultsVisibility } };
}

export function scoreInput(value: SpecialDraft): SpecialPostInput {
  const { items, ...base } = cleanDraft(value, 1, "打分对象");
  const minScore = Number(value.minScore);
  const maxScore = Number(value.maxScore);
  if (!value.minScore || !value.maxScore || !Number.isInteger(minScore) || !Number.isInteger(maxScore) ||
      minScore < 0 || maxScore > 100 || minScore >= maxScore) throw new Error("评分上下限需要是 0 至 100 内不同的整数");
  const typeConfig: ScoreConfigInput = { ...base, targets: items, minScore, maxScore, instructions: value.instructions.trim() };
  return { postType: "SCORE", typeConfig };
}

export function PollDraftFields(props: DraftProps) {
  const { value, update } = props;
  return (
    <DraftFields {...props} label="投票" itemLabel="选项" minimum={2}>
      <label>选择方式
        <select className="text-input" value={value.mode} onChange={(event) =>
          update({ mode: event.target.value === "MULTIPLE" ? "MULTIPLE" : "SINGLE" })}>
          <option value="SINGLE">单选</option>
          <option value="MULTIPLE">多选</option>
        </select>
      </label>
      <label>结果可见性
        <select className="text-input" value={value.resultsVisibility}
          onChange={(event) => update({ resultsVisibility: event.target.value as PollResultsVisibility })}>
          {Object.entries(pollVisibilityLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
    </DraftFields>
  );
}

export function ScoreDraftFields(props: DraftProps) {
  const { value, update } = props;
  return (
    <DraftFields {...props} label="打分" itemLabel="对象" minimum={1}>
      <div className="special-score-range">
        <label>最低分<input className="text-input" type="number" min={0} max={99} value={value.minScore}
          onChange={(event) => update({ minScore: event.target.value })} /></label>
        <label>最高分<input className="text-input" type="number" min={1} max={100} value={value.maxScore}
          onChange={(event) => update({ maxScore: event.target.value })} /></label>
      </div>
      <label>评分说明<textarea className="text-area" maxLength={240} value={value.instructions}
        onChange={(event) => update({ instructions: event.target.value })} /></label>
    </DraftFields>
  );
}

function DraftFields({ value, update, disabled, label, itemLabel, minimum, children }: DraftProps & {
  label: string; itemLabel: string; minimum: number; children: React.ReactNode;
}) {
  return (
    <fieldset className="special-editor" disabled={disabled}>
      <legend>{label}设置</legend>
      <label>{label}主题<input className="text-input" maxLength={100} value={value.topic}
        onChange={(event) => update({ topic: event.target.value })} /></label>
      {value.items.map((item, index) => <div className="special-entry" key={index}>
        <label>{itemLabel} {index + 1}<input className="text-input" maxLength={60} value={item}
          onChange={(event) => update({ items: value.items.map((entry, i) => i === index ? event.target.value : entry) })} /></label>
        {value.items.length > minimum ? <button type="button" className="text-button" aria-label={`移除${itemLabel} ${index + 1}`}
          onClick={() => update({ items: value.items.filter((_, i) => i !== index) })}>移除</button> : null}
      </div>)}
      <button type="button" className="secondary-button" disabled={value.items.length >= 12}
        onClick={() => update({ items: [...value.items, ""] })}>添加{itemLabel}</button>
      {children}
      <label>截止时间（本地时间，可留空）
        <input className="text-input" type="datetime-local" value={value.closesAt} onChange={(event) => update({ closesAt: event.target.value })} />
      </label>
      <label className="special-checkbox">
        <input type="checkbox" checked={value.allowChange} onChange={(event) => update({ allowChange: event.target.checked })} />
        {label === "投票" ? "允许改票" : "允许改分"}
      </label>
    </fieldset>
  );
}
