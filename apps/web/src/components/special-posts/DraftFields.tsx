import { type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import type { LotteryConfigInput, PollConfigInput, PollResultsVisibility, PredictionConfigInput, QaConfigInput, ScoreConfigInput, SpecialPostInput } from "@perfectly/contracts";
import { DropdownSelect } from "@/components/DropdownSelect";
import { PollDeadlinePicker } from "./PollDeadlinePicker";

export interface SpecialDraft {
  topic: string;
  items: string[];
  closesAt: string;
  allowChange: boolean;
  mode: PollConfigInput["mode"];
  resultsVisibility: PollResultsVisibility;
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

const pollVisibilityOptions = (Object.keys(pollVisibilityLabels) as PollResultsVisibility[])
  .map((value) => ({ value, label: pollVisibilityLabels[value] }));

export function initialSpecialDraft(minimum: number): SpecialDraft {
  return {
    topic: "", items: Array.from({ length: minimum }, () => ""), closesAt: "", allowChange: false,
    mode: "SINGLE", resultsVisibility: "ALWAYS", instructions: "",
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
  const typeConfig: ScoreConfigInput = { ...base, targets: items, instructions: value.instructions.trim() };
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
  const typeConfig: PredictionConfigInput = { ...base, opensAt: null, options: items, resultsVisibility: value.resultsVisibility };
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
  const prize = value.prize.trim();
  if (!prize) throw new Error("请填写奖品");
  const eligibility = value.eligibility.trim();
  const typeConfig: LotteryConfigInput = { topic, closesAt: time.toISOString(), allowChange: false, prize, winnerCount,
    ...(eligibility ? { eligibility } : {}), memberOnly: value.memberOnly, minParticipants };
  return { postType: "LOTTERY", typeConfig };
}

export function PollDraftFields(props: DraftProps) {
  const { value, update } = props;
  return (
    <DraftFields {...props} label="投票" itemLabel="选项" minimum={2}>
      <div className="special-rule-choice">
        <span>选择方式</span>
        <DropdownSelect
          label="选择方式"
          align="right"
          options={[{ value: "SINGLE", label: "单选" }, { value: "MULTIPLE", label: "多选" }]}
          value={value.mode}
          onChange={(mode) => update({ mode })}
          disabled={props.disabled}
        />
      </div>
      <ResultsVisibilityField {...props} />
    </DraftFields>
  );
}

export function ScoreDraftFields(props: DraftProps) {
  const { value, update } = props;
  return (
    <DraftFields {...props} label="打分" itemLabel="对象" minimum={1} content={
      <label className="special-field">
        <span>评分说明</span>
        <textarea className="text-area" maxLength={240} value={value.instructions}
          onChange={(event) => update({ instructions: event.target.value })} />
      </label>
    }>
      <p className="special-editor__hint">评分固定为2–10分，共五颗星，每颗星代表2分。</p>
    </DraftFields>
  );
}

export function QaDraftFields(props: DraftProps) {
  return <DraftFields {...props} label="问答" content={
    <p className="special-editor__hint">发布后由其他成员提交回答，提问者可采纳一个答案。</p>
  } />;
}

export function PredictionDraftFields(props: DraftProps) {
  return <DraftFields {...props} label="竞猜" itemLabel="选项" minimum={2} closesAtRequired>
    <ResultsVisibilityField {...props} />
  </DraftFields>;
}

function ResultsVisibilityField({ value, update, disabled }: DraftProps) {
  return <div className="special-rule-choice">
    <span>结果可见性</span>
    <DropdownSelect
      label="结果可见性"
      align="right"
      options={pollVisibilityOptions}
      value={value.resultsVisibility}
      onChange={(resultsVisibility) => update({ resultsVisibility })}
      disabled={disabled}
    />
  </div>;
}

export function LotteryDraftFields(props: DraftProps) {
  const { value, update } = props;
  return <DraftFields {...props} label="抽奖" closesAtLabel="报名截止时间" closesAtRequired content={<>
    <label className="special-field">
      <span>奖品</span>
      <input className="text-input" maxLength={200} value={value.prize} onChange={(event) => update({ prize: event.target.value })} />
    </label>
    <label className="special-field">
      <span>活动说明（选填）</span>
      <textarea className="text-area" maxLength={240} value={value.eligibility} onChange={(event) => update({ eligibility: event.target.value })} />
    </label>
  </>}>
    <div className="special-rule-pair">
      <label className="special-field">
        <span>中奖人数</span>
        <input className="text-input" type="number" min={1} value={value.winnerCount} onChange={(event) => update({ winnerCount: event.target.value })} />
      </label>
      <label className="special-field">
        <span>最低参与人数</span>
        <input className="text-input" type="number" min={1} value={value.minParticipants} onChange={(event) => update({ minParticipants: event.target.value })} />
      </label>
    </div>
    {!__MOCK_MODE__ && <label className="special-rule-toggle">
      <span>仅社区成员可报名</span>
      <input type="checkbox" checked={value.memberOnly ?? false} onChange={(event) => update({ memberOnly: event.target.checked })} />
    </label>}
  </DraftFields>;
}

const changeLabels = { 投票: "允许改票", 打分: "允许改分", 竞猜: "允许修改预测", 问答: "允许更换采纳答案", 抽奖: "" };

function DraftFields({
  value, update, disabled, label, itemLabel, minimum = 0, closesAtLabel = "截止时间", closesAtRequired, content, children,
}: DraftProps & {
  label: keyof typeof changeLabels; itemLabel?: string; minimum?: number; closesAtLabel?: string;
  closesAtRequired?: boolean; content?: ReactNode; children?: ReactNode;
}) {
  const changeLabel = changeLabels[label];
  return (
    <fieldset className="special-editor" disabled={disabled}>
      <legend className="special-editor__legend">{label}设置</legend>
      <div className="special-editor__layout">
        <div className="special-editor__content">
          <label className="special-field special-field--topic">
            <span>{label}主题</span>
            <input className="text-input" maxLength={100} value={value.topic}
              onChange={(event) => update({ topic: event.target.value })} />
          </label>
          {itemLabel && <div className="special-entries">
            <div className="special-field__heading">
              <span>{label}{itemLabel}</span>
              <small>至少{minimum}项</small>
            </div>
            {value.items.map((item, index) => <div className="special-entry" key={index}>
              <span className="special-entry__number" aria-hidden="true">{index + 1}</span>
              <input className="text-input" aria-label={`${itemLabel} ${index + 1}`} maxLength={60} value={item}
                onChange={(event) => update({ items: value.items.map((entry, i) => i === index ? event.target.value : entry) })} />
              {value.items.length > minimum && <button type="button" className="special-entry__remove" aria-label={`移除${itemLabel} ${index + 1}`}
                onClick={() => update({ items: value.items.filter((_, i) => i !== index) })}>
                <X size={16} aria-hidden="true" />
              </button>}
            </div>)}
            <button type="button" className="special-add-btn" disabled={value.items.length >= 12}
              onClick={() => update({ items: [...value.items, ""] })}>
              <Plus size={16} aria-hidden="true" />添加{itemLabel}
            </button>
          </div>}
          {content}
        </div>
        <div className="special-editor__rules">
          <p className="special-editor__rules-title">{label === "抽奖" ? "报名规则" : "参与规则"}</p>
          {children}
          <PollDeadlinePicker label={closesAtLabel} title={`${label}${closesAtLabel}`} hint={closesAtRequired ? "本地时间 · 必填" : "本地时间 · 可留空"}
            value={value.closesAt} required={closesAtRequired} allowClear={!closesAtRequired} futureOnly={closesAtRequired}
            onChange={(closesAt) => update({ closesAt })} disabled={disabled} />
          {changeLabel && <label className="special-rule-toggle">
            <span>{changeLabel}</span>
            <input type="checkbox" checked={value.allowChange} onChange={(event) => update({ allowChange: event.target.checked })} />
          </label>}
        </div>
      </div>
    </fieldset>
  );
}
