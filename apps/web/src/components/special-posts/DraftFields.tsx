import { Plus } from "lucide-react";
import type { LotteryConfigInput, PollConfigInput, PollResultsVisibility, PredictionConfigInput, QaConfigInput, ScoreConfigInput, SpecialPostInput } from "@perfectly/contracts";

export interface SpecialDraft {
  topic: string;
  items: string[];
  closesAt: string;
  opensAt?: string;
  allowChange: boolean;
  mode: PollConfigInput["mode"];
  resultsVisibility: PollResultsVisibility;
  minScore: string;
  maxScore: string;
  instructions: string;
  prize: string;
  winnerCount: string;
  eligibility: string;
  memberOnly?: boolean;
  minParticipants: string;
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
    prize: "", winnerCount: "1", eligibility: "", minParticipants: "1",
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

export function qaInput(value: SpecialDraft): SpecialPostInput {
  const { items: _items, ...base } = cleanDraft({ ...value, items: ["回答"] }, 1, "回答");
  const typeConfig: QaConfigInput = { ...base, answerMode: "SINGLE" };
  return { postType: "QA", typeConfig };
}

export function predictionInput(value: SpecialDraft): SpecialPostInput {
  const { items, ...base } = cleanDraft(value, 2, "竞猜选项");
  if (!base.closesAt) throw new Error("请填写竞猜截止时间");
  const opensAt = value.opensAt ? new Date(value.opensAt).toISOString() : null;
  if (opensAt && opensAt >= base.closesAt) throw new Error("开始时间须早于截止时间");
  const typeConfig: PredictionConfigInput = { ...base, opensAt, options: items, resultsVisibility: value.resultsVisibility };
  return { postType: "PREDICTION", typeConfig };
}

export function lotteryInput(value: SpecialDraft): SpecialPostInput {
  const topic = value.topic.trim();
  if (!topic) throw new Error("请填写主题");
  if (!value.closesAt.trim()) throw new Error("请填写抽奖报名截止时间");
  const time = new Date(value.closesAt);
  if (!Number.isFinite(time.getTime()) || time.getTime() <= Date.now()) throw new Error("抽奖必须设置未来的截止时间");
  const winnerCount = Number(value.winnerCount); const minParticipants = Number(value.minParticipants);
  if (!Number.isInteger(winnerCount) || winnerCount < 1 || !Number.isInteger(minParticipants) || minParticipants < winnerCount) throw new Error("中奖人数和最低参与人数无效");
  const typeConfig: LotteryConfigInput = { topic, closesAt: time.toISOString(), allowChange: false, prize: value.prize.trim(), winnerCount,
    eligibility: value.eligibility.trim(), memberOnly: value.memberOnly, minParticipants };
  if (!typeConfig.prize || !typeConfig.eligibility) throw new Error("请填写奖品和参与资格");
  return { postType: "LOTTERY", typeConfig };
}

export function PollDraftFields(props: DraftProps) {
  const { value, update } = props;
  return (
    <DraftFields {...props} label="投票" itemLabel="选项" minimum={2}>
      <label className="special-row">
        <span className="special-row__label">选择方式</span>
        <select className="text-input special-row__control" value={value.mode} onChange={(event) =>
          update({ mode: event.target.value === "MULTIPLE" ? "MULTIPLE" : "SINGLE" })}>
          <option value="SINGLE">单选</option>
          <option value="MULTIPLE">多选</option>
        </select>
      </label>
      <label className="special-row">
        <span className="special-row__label">结果可见性</span>
        <select className="text-input special-row__control" value={value.resultsVisibility}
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
      <div className="special-row special-score-range">
        <label className="special-inline-field">
          <span className="special-row__label">最低分</span>
          <input className="text-input special-row__control" type="number" min={0} max={99} value={value.minScore}
            onChange={(event) => update({ minScore: event.target.value })} />
        </label>
        <label className="special-inline-field">
          <span className="special-row__label">最高分</span>
          <input className="text-input special-row__control" type="number" min={1} max={100} value={value.maxScore}
            onChange={(event) => update({ maxScore: event.target.value })} />
        </label>
      </div>
      <label className="special-row special-row--stacked">
        <span className="special-row__label">评分说明</span>
        <textarea className="text-area special-row__textarea" maxLength={240} value={value.instructions}
          onChange={(event) => update({ instructions: event.target.value })} />
      </label>
    </DraftFields>
  );
}

export function QaDraftFields(props: DraftProps) {
  return <DraftFields {...props} label="问答" itemLabel="答案" minimum={1}><p className="special-row special-hint muted">发布后由其他成员提交回答，提问者可采纳一个答案。</p></DraftFields>;
}

export function PredictionDraftFields(props: DraftProps) {
  return <DraftFields {...props} label="竞猜" itemLabel="选项" minimum={2} closesAtLabel="截止时间（必填，本地时间）" closesAtRequired>
    <label className="special-row special-row--stacked-sm">
      <span className="special-row__label">开始时间（留空即刻开始）</span>
      <input className="text-input special-row__control" type="datetime-local" value={props.value.opensAt ?? ""}
        onChange={(event) => props.update({ opensAt: event.target.value })} />
    </label>
    <label className="special-row">
      <span className="special-row__label">结果可见性</span>
      <select className="text-input special-row__control" value={props.value.resultsVisibility} onChange={(event) => props.update({ resultsVisibility: event.target.value as PollResultsVisibility })}>
        {Object.entries(pollVisibilityLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
  </DraftFields>;
}

export function LotteryDraftFields(props: DraftProps) {
  const { value, update } = props;
  return <fieldset className="special-editor" disabled={props.disabled}>
    <legend className="special-editor__legend">抽奖设置</legend>
    <div className="special-group">
      <label className="special-row">
        <span className="special-row__label">抽奖主题</span>
        <input className="text-input special-row__control" maxLength={100} value={value.topic} onChange={(event) => update({ topic: event.target.value })} />
      </label>
      <label className="special-row">
        <span className="special-row__label">奖品</span>
        <input className="text-input special-row__control" maxLength={200} value={value.prize} onChange={(event) => update({ prize: event.target.value })} />
      </label>
      {!__MOCK_MODE__ && <label className="special-row special-checkbox">
        <span className="special-row__label">仅社区成员可报名</span>
        <input type="checkbox" checked={value.memberOnly ?? false} onChange={(event) => update({ memberOnly: event.target.checked })} />
      </label>}
      <label className="special-row special-row--stacked">
        <span className="special-row__label">参与资格</span>
        <textarea className="text-area special-row__textarea" maxLength={240} value={value.eligibility} onChange={(event) => update({ eligibility: event.target.value })} />
      </label>
      <div className="special-row special-score-range">
        <label className="special-inline-field">
          <span className="special-row__label">中奖人数</span>
          <input className="text-input special-row__control" type="number" min={1} value={value.winnerCount} onChange={(event) => update({ winnerCount: event.target.value })} />
        </label>
        <label className="special-inline-field">
          <span className="special-row__label">最低参与人数</span>
          <input className="text-input special-row__control" type="number" min={1} value={value.minParticipants} onChange={(event) => update({ minParticipants: event.target.value })} />
        </label>
      </div>
      <label className="special-row special-row--stacked-sm">
        <span className="special-row__label">报名截止时间（必填，本地时间）</span>
        <input className="text-input special-row__control" type="datetime-local" required value={value.closesAt} onChange={(event) => update({ closesAt: event.target.value })} />
      </label>
    </div>
  </fieldset>;
}

function DraftFields({ value, update, disabled, label, itemLabel, minimum, closesAtLabel = "截止时间（本地时间，可留空）", closesAtRequired = false, children }: DraftProps & {
  label: string; itemLabel: string; minimum: number; closesAtLabel?: string; closesAtRequired?: boolean; children: React.ReactNode;
}) {
  return (
    <fieldset className="special-editor" disabled={disabled}>
      <legend className="special-editor__legend">{label}设置</legend>
      <div className="special-group">
        <label className="special-row">
          <span className="special-row__label">{label}主题</span>
          <input className="text-input special-row__control" maxLength={100} value={value.topic}
            onChange={(event) => update({ topic: event.target.value })} />
        </label>
        {label !== "问答" && value.items.map((item, index) => (
          <div className="special-row special-entry" key={index}>
            <label className="special-entry__field">
              <span className="special-entry__label">{itemLabel} {index + 1}</span>
              <input className="text-input special-entry__input" maxLength={60} value={item}
                onChange={(event) => update({ items: value.items.map((entry, i) => i === index ? event.target.value : entry) })} />
            </label>
            {value.items.length > minimum ? <button type="button" className="text-button special-entry__remove" aria-label={`移除${itemLabel} ${index + 1}`}
              onClick={() => update({ items: value.items.filter((_, i) => i !== index) })}>移除</button> : null}
          </div>
        ))}
        {label !== "问答" && (
          <button type="button" className="special-row special-add-btn" disabled={value.items.length >= 12}
            onClick={() => update({ items: [...value.items, ""] })}>
            <Plus size={16} aria-hidden="true" />
            添加{itemLabel}
          </button>
        )}
        {children}
        <label className="special-row special-row--stacked-sm">
          <span className="special-row__label">{closesAtLabel}</span>
          <input className="text-input special-row__control" type="datetime-local" required={closesAtRequired} value={value.closesAt} onChange={(event) => update({ closesAt: event.target.value })} />
        </label>
        <label className="special-row special-checkbox">
          <span className="special-row__label">{{ 投票: "允许改票", 打分: "允许改分", 竞猜: "允许修改预测", 问答: "允许更换采纳答案" }[label]}</span>
          <input type="checkbox" checked={value.allowChange} onChange={(event) => update({ allowChange: event.target.checked })} />
        </label>
      </div>
    </fieldset>
  );
}
