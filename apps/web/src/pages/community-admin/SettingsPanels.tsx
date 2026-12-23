import { DropdownSelect } from "@/components/DropdownSelect";
import { useState, type ReactNode } from "react";
import { type CommunityAdminDetail, type CommunitySettingsInput, type ConfigurablePostType,
  type ManagedSection, type ManagedTag, type SaveTagInput, type SectionStatus } from "@perfectly/contracts";
import { AdminForm } from "@/components/management/AdminUi";
import { communityAdminApi } from "@/services/management";
import { confirmAction } from "@/services/navigation";
import { fullDate } from "@/utils/date";
import { configurablePostTypes } from "@/utils/post-types";
import { PollDeadlinePicker } from "@/components/special-posts/PollDeadlinePicker";

export function CommunitySettingsForm({ initial, label = "保存社区资料", save, children }: {
  initial: CommunitySettingsInput; label?: string; save: (data: CommunitySettingsInput) => Promise<void>; children?: ReactNode;
}) {
  const [form, setForm] = useState(() => ({
    name: initial.name, description: initial.description,
    joinApprovalRequired: initial.joinApprovalRequired, memberPostingOnly: initial.memberPostingOnly,
  }));
  return <AdminForm label={label} save={() => save(form)}>
    {children}
    <label className="management-field">社区名称<input className="text-input" required maxLength={40} value={form.name}
      onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
    <label className="management-field">社区简介<textarea className="text-input" maxLength={255} value={form.description}
      onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
    <div className="management-checks management-wide">
      <label><input type="checkbox" checked={form.joinApprovalRequired}
        onChange={(event) => setForm({ ...form, joinApprovalRequired: event.target.checked })} />加入需审核</label>
      <label><input type="checkbox" checked={form.memberPostingOnly}
        onChange={(event) => setForm({ ...form, memberPostingOnly: event.target.checked })} />仅成员可发帖</label>
    </div>
  </AdminForm>;
}

type Update = (data: CommunityAdminDetail) => void;
const typeNames: Record<ConfigurablePostType, string> = {
  NORMAL: "普通", POLL: "投票", SCORE: "打分", QA: "问答", PREDICTION: "竞猜", LOTTERY: "抽奖",
};

export function SectionsPanel({ community, update }: { community: CommunityAdminDetail; update: Update }) {
  const [selected, setSelected] = useState<number | null>();
  const current = community.sections.find(({ id }) => id === selected);
  return <>
    <button type="button" className="secondary-button" onClick={() => setSelected(null)}>新增分区</button>
    {community.sections.length ? <ul className="management-list">
      {community.sections.map((section) => <li key={section.id} className="management-item-heading">
        <span>{section.name} · 排序 {section.sortOrder} · {section.status === "NORMAL" ? "启用" : "已归档"}</span>
        <button type="button" className="secondary-button" onClick={() => setSelected(section.id)}>编辑分区 {section.name}</button>
      </li>)}
    </ul> : <p>还没有分区</p>}
    {selected !== undefined ? <SectionEditor key={selected ?? "new"} section={current} save={async (data) => {
      update(await communityAdminApi.section(community.id, selected, data));
      if (selected === null) setSelected(undefined);
    }} /> : null}
  </>;
}

const dateValue = (value?: string) => value ? new Date(Date.parse(value) + 8 * 3600000).toISOString().slice(0, 16) : "";

function SectionEditor({ section, save }: {
  section?: ManagedSection; save: (data: Parameters<typeof communityAdminApi.section>[2]) => Promise<void>;
}) {
  const rules = section?.scheduledRules?.rules ?? section?.postingRules;
  const [name, setName] = useState(section?.name ?? "");
  const [description, setDescription] = useState(section?.description ?? "");
  const [sortOrder, setSortOrder] = useState(section?.sortOrder ?? 0);
  const [status, setStatus] = useState<SectionStatus>(section?.status ?? "NORMAL");
  const [allowedTypes, setAllowedTypes] = useState<ConfigurablePostType[]>(rules?.allowedTypes ?? [...configurablePostTypes]);
  const [requiresBody, setRequiresBody] = useState(Boolean(rules?.requiresBody));
  const [requiresTitle, setRequiresTitle] = useState(Boolean(rules?.requiresTitle));
  const [reviewRequired, setReviewRequired] = useState(Boolean(rules?.reviewRequired));
  const [requiresFiles, setRequiresFiles] = useState(rules?.requiredFields?.includes("attachments") ?? false);
  const [requiresTags, setRequiresTags] = useState(rules?.requiredFields?.includes("tags") ?? false);
  const [guidelines, setGuidelines] = useState(rules?.guidelines.join("\n") ?? "");
  const [effectiveAt, setEffectiveAt] = useState(dateValue(section?.scheduledRules?.effectiveAt));

  return <AdminForm label="保存分区" save={async () => {
    if (!allowedTypes.length) throw new Error("请选择至少一种发帖类型");
    if (status === "ARCHIVED" && section?.status === "NORMAL" && !await confirmAction({
      title: "归档分区", content: "停止新发帖，历史帖子保留。", confirmText: "归档",
    })) return false;
    await save({ name, description, sortOrder, status, effectiveAt: effectiveAt ? new Date(effectiveAt + ":00+08:00").toISOString() : null,
      rules: { requiredFields: [...(requiresFiles ? ["attachments"] : []), ...(requiresTags ? ["tags"] : [])], allowedTypes, requiresBody, requiresTitle, reviewRequired, guidelines: guidelines.split("\n").map((line) => line.trim()).filter(Boolean) },
    });
  }}>
    <label className="management-field">分区名称<input className="text-input" required maxLength={32} value={name}
      onChange={(event) => setName(event.target.value)} /></label>
    <label className="management-field">分区说明<input className="text-input" maxLength={255} value={description}
      onChange={(event) => setDescription(event.target.value)} /></label>
    <label className="management-field">排序<input className="text-input" type="number" required min={0} max={9999} value={sortOrder}
      onChange={(event) => setSortOrder(Number(event.target.value))} /></label>
    <label className="management-field">分区状态
      <DropdownSelect
        label="分区状态"
        value={status}
        options={[{ value: "NORMAL", label: "启用" }, { value: "ARCHIVED", label: "归档" }]}
        onChange={(nextValue) => setStatus(nextValue as SectionStatus)}
      />
    </label>
    <PollDeadlinePicker label="规则生效时间（北京时间）" title="选择规则生效时间" hint="可留空" value={effectiveAt}
      onChange={setEffectiveAt} disabled={false} />
    <label className="management-field management-wide">发帖说明（每行一条）<textarea className="text-input" value={guidelines}
      onChange={(event) => setGuidelines(event.target.value)} /></label>
    <div className="management-checks management-wide" role="group" aria-label="允许发布的帖子类型">
      <strong>发帖类型</strong>
      {configurablePostTypes.map((type) => <label key={type}><input type="checkbox" checked={allowedTypes.includes(type)}
        onChange={(event) => setAllowedTypes(event.target.checked ? [...allowedTypes, type] : allowedTypes.filter((item) => item !== type))} />{typeNames[type]}</label>)}
    </div>
    <div className="management-checks management-wide">
      <label><input type="checkbox" checked={requiresTitle} onChange={(event) => setRequiresTitle(event.target.checked)} />标题必填</label>
      <label><input type="checkbox" checked={requiresBody} onChange={(event) => setRequiresBody(event.target.checked)} />正文必填</label>
      <label><input type="checkbox" checked={requiresFiles} onChange={(event) => setRequiresFiles(event.target.checked)} />附件必填</label>
      <label><input type="checkbox" checked={requiresTags} onChange={(event) => setRequiresTags(event.target.checked)} />标签必填</label>
      <label><input type="checkbox" checked={reviewRequired} onChange={(event) => setReviewRequired(event.target.checked)} />提交后审核</label>
    </div>
    {section?.scheduledRules ? <p>{fullDate(section.scheduledRules.effectiveAt)} 生效</p> : null}
  </AdminForm>;
}

export function TagsPanel({ community, update }: { community: CommunityAdminDetail; update: Update }) {
  const [selected, setSelected] = useState<number | null>();
  const [merging, setMerging] = useState<number>();
  const current = community.tags.find(({ id }) => id === selected);
  const mergeSource = community.tags.find(({ id }) => id === merging);
  return <>
    <button type="button" className="secondary-button" onClick={() => { setMerging(undefined); setSelected(null); }}>新增标签</button>
    {community.tags.length ? <ul className="management-list">{community.tags.map((tag) => <li key={tag.id}>
      <div className="management-item-heading">
        <span>{tag.name} · {tag.usageCount} 篇 · {tag.mergedIntoId ? "已合并" : tag.status === "ACTIVE" ? "启用" : "停用"}</span>
        {!tag.mergedIntoId ? <div className="management-actions">
          <button type="button" className="secondary-button" onClick={() => { setMerging(undefined); setSelected(tag.id); }}>编辑标签 {tag.name}</button>
          <button type="button" className="secondary-button" onClick={() => { setSelected(undefined); setMerging(tag.id); }}>合并标签 {tag.name}</button>
        </div> : null}
      </div>
    </li>)}</ul> : <p>还没有标签</p>}
    {selected !== undefined ? <TagEditor key={selected ?? "new"} tag={current} save={async (data) => {
      update(await communityAdminApi.tag(community.id, selected, data));
      if (selected === null) setSelected(undefined);
    }} /> : null}
    {mergeSource ? <TagMerge key={mergeSource.id} tags={community.tags.filter((tag) => tag.id !== mergeSource.id && tag.status === "ACTIVE")}
      save={async (targetId) => {
        update(await communityAdminApi.merge(community.id, mergeSource.id, { targetId }));
        setMerging(undefined);
      }} /> : null}
  </>;
}

function TagEditor({ tag, save }: { tag?: ManagedTag; save: (data: SaveTagInput) => Promise<void> }) {
  const [name, setName] = useState(tag?.name ?? "");
  const [active, setActive] = useState(tag?.status !== "DISABLED");
  return <AdminForm label="保存标签" save={() => save({ name, status: active ? "ACTIVE" : "DISABLED" })}>
    <label className="management-field">标签名称<input className="text-input" required value={name} maxLength={24}
      onChange={(event) => setName(event.target.value)} /></label>
    <label><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />启用标签</label>
  </AdminForm>;
}

function TagMerge({ tags, save }: { tags: ManagedTag[]; save: (targetId: number) => Promise<void> }) {
  const [target, setTarget] = useState("");
  return <AdminForm label="确认合并" save={async () => {
    if (!target) throw new Error("请选择启用标签");
    if (!await confirmAction({ title: "合并标签", content: "已有帖子将改为引用目标标签。", confirmText: "合并" })) return false;
    await save(Number(target));
  }}>
    <label className="management-field">目标标签
      <DropdownSelect
        label="目标标签"
        value={target}
        required
        options={[
          { value: "", label: "请选择启用标签" },
          ...(tags.map(({ id, name }) => ({ value: id, label: name }))),
        ]}
        onChange={(nextValue) => setTarget(String(nextValue))}
      />
    </label>
  </AdminForm>;
}
