import { DropdownSelect } from "@/components/DropdownSelect";
import { useState, type ReactNode } from "react";
import { type CommunityAdminDetail, type CommunitySettingsInput, type ConfigurablePostType,
  type ManagedSection, type ManagedTag, type SaveTagInput, type SectionStatus } from "@perfectly/contracts";
import { AdminForm, confirmDiscard, useAdminWrite } from "@/components/management/AdminUi";
import { Plus } from "lucide-react";
import { communityAdminApi } from "@/services/management";
import { confirmAction } from "@/services/navigation";
import { configurablePostTypes } from "@/utils/post-types";
import { SectionOrderList } from "./SectionOrderList";

export function CommunitySettingsForm({ initial, label = "保存社区资料", save, children, onDirty }: {
  onDirty?: (dirty: boolean) => void;
  initial: CommunitySettingsInput; label?: string; save: (data: CommunitySettingsInput) => Promise<void>; children?: ReactNode;
}) {
  const [form, updateForm] = useState(() => ({
    name: initial.name, description: initial.description,
    joinApprovalRequired: initial.joinApprovalRequired, memberPostingOnly: initial.memberPostingOnly,
  }));
  const changed = (value: CommunitySettingsInput) => Object.keys(value).some(key => value[key as keyof CommunitySettingsInput] !== initial[key as keyof CommunitySettingsInput]);
  const setForm = (next: CommunitySettingsInput) => {
    updateForm(next);
    onDirty?.(changed(next));
  };
  return <AdminForm label={label} disabled={onDirty ? !changed(form) : undefined} save={() => save(form)}>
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
    {onDirty && <p className="admin-hint">{form.joinApprovalRequired ? "加入需管理员批准" : "用户可以直接加入"}，{form.memberPostingOnly ? "仅成员可发帖" : "登录后即可发帖"}。访客仍可阅读公开内容。</p>}
  </AdminForm>;
}

type Update = (data: CommunityAdminDetail) => void;
const typeNames: Record<ConfigurablePostType, string> = {
  NORMAL: "普通", POLL: "投票", SCORE: "打分", QA: "问答", PREDICTION: "竞猜", LOTTERY: "抽奖",
};

function allowedTypesLabel(allowedTypes?: ConfigurablePostType[]) {
  if (!allowedTypes?.length || configurablePostTypes.every(type => allowedTypes.includes(type))) return "全部类型";
  return allowedTypes.map(type => typeNames[type]).join("、");
}

export function SectionsPanel({ community, update, onDirty }: { community: CommunityAdminDetail; update: Update; onDirty: (value: boolean) => void }) {
  const [selected, setSelected] = useState<number | null>();
  const current = community.sections.find(({ id }) => id === selected);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState("");
  const [order, setOrder] = useState<number[]>();
  const sort = useAdminWrite();
  const savedOrder = community.sections.map(({ id }) => id);
  const changed = order !== undefined;
  const sectionsById = new Map(community.sections.map(section => [section.id, section]));
  const ordered = (order ?? savedOrder).map(id => sectionsById.get(id)!);
  const setDraft = (ids?: number[]) => {
    setOrder(ids);
    sort.clearError();
    onDirty(ids !== undefined);
  };
  const move = (from: number, to: number) => {
    const next = [...(order ?? savedOrder)];
    next.splice(to, 0, next.splice(from, 1)[0]);
    setDraft(next.some((id, index) => id !== savedOrder[index]) ? next : undefined);
    setNotice(`已将“${ordered[from].name}”移到第 ${to + 1} 位`);
  };
  const close = () => { setSelected(undefined); setDirty(false); onDirty(false); };
  if (selected !== undefined) return <div className="admin-editor" onChangeCapture={() => { setDirty(true); onDirty(true); }}>
    <div className="admin-editor-heading"><h3>{current ? "编辑分区 · " + current.name : "新增分区"}</h3>
      <button className="text-button" onClick={async () => {
        if (!dirty || await confirmDiscard()) close();
      }}>返回分区列表</button></div>
    <SectionEditor section={current} onChange={() => { setDirty(true); onDirty(true); }} save={async data => {
      update(await communityAdminApi.section(community.id, selected, data));
      setNotice(`已保存分区“${data.name}”`);
      close();
    }} />
  </div>;
  return <div className="section-order">
    <div className="section-order__toolbar">
      <p id="section-order-help">{ordered.length > 1 ? "拖动调整顺序。这里从上到下，对应社区分区栏从左到右。" : "新增分区会排在列表末尾。"}</p>
      <button type="button" className="secondary-button section-order__add" disabled={changed}
        onClick={() => setSelected(null)}><Plus size={16} aria-hidden="true" />新增分区</button>
    </div>
    {ordered.length ? <SectionOrderList sections={ordered} disabled={sort.pending} onMove={move}>
      {section => <>
        <div className="section-order__info"><strong>{section.name}</strong>
          <small>{section.status === "NORMAL" ? "启用" : "已归档"} · {allowedTypesLabel(section.postingRules?.allowedTypes)} · {section.postingRules?.reviewRequired ? "人工审核" : "跟随社区策略"}</small>
        </div>
        <button type="button" className="text-button section-order__edit" disabled={changed} aria-label={"编辑分区 " + section.name}
          onClick={() => setSelected(section.id)}>编辑规则</button>
      </>}
    </SectionOrderList> : <p className="admin-hint">还没有分区</p>}
    <div className="section-order__footer">
      <p role="status" className="section-order__status">{changed ? (notice || "分区顺序尚未保存") + "，尚未保存" : notice}</p>
      {changed && <div className="section-order__actions">
        <button type="button" className="text-button" disabled={sort.pending} onClick={() => { setDraft(); setNotice("已恢复原顺序"); }}>取消排序</button>
        <button type="button" className="primary-button" disabled={sort.pending} onClick={() => void sort.run(async () => {
          const sections = await communityAdminApi.reorderSections(community.id, { sectionIds: order });
          update({ ...community, sections });
          setDraft();
          setNotice("分区顺序已保存");
        })}>{sort.pending ? "正在保存" : "保存顺序"}</button>
      </div>}
    </div>
    {sort.error && <p className="form-error" role="alert">{sort.error}</p>}
  </div>;
}

function SectionEditor({ section, save, onChange }: {
  onChange: () => void;
  section?: ManagedSection; save: (data: Parameters<typeof communityAdminApi.section>[2]) => Promise<void>;
}) {
  const rules = section?.scheduledRules?.rules ?? section?.postingRules;
  const [name, setName] = useState(section?.name ?? "");
  const [description, setDescription] = useState(section?.description ?? "");
  const [status, setStatus] = useState<SectionStatus>(section?.status ?? "NORMAL");
  const [allowedTypes, setAllowedTypes] = useState<ConfigurablePostType[]>(rules?.allowedTypes ?? [...configurablePostTypes]);
  const [reviewRequired, setReviewRequired] = useState(Boolean(rules?.reviewRequired));
  const [guidelines, setGuidelines] = useState(rules?.guidelines.join("\n") ?? "");

  return <AdminForm label="保存分区" save={async () => {
    if (!allowedTypes.length) throw new Error("请选择至少一种发帖类型");
    if (status === "ARCHIVED" && section?.status === "NORMAL" && !await confirmAction({
      title: "归档分区", content: "停止新发帖，历史帖子保留。", confirmText: "归档",
    })) return false;
    await save({ name, description, status,
      rules: { allowedTypes, reviewRequired, guidelines: guidelines.split("\n").map((line) => line.trim()).filter(Boolean) },
    });
  }}>
    <label className="management-field">分区名称<input className="text-input" required maxLength={32} value={name}
      onChange={(event) => setName(event.target.value)} /></label>
    <label className="management-field">分区说明<input className="text-input" maxLength={255} value={description}
      onChange={(event) => setDescription(event.target.value)} /></label>
    <label className="management-field">分区状态
      <DropdownSelect
        label="分区状态"
        value={status}
        options={[{ value: "NORMAL", label: "启用" }, { value: "ARCHIVED", label: "归档" }]}
        onChange={(nextValue) => { setStatus(nextValue as SectionStatus); onChange(); }}
      />
    </label>
    <label className="management-field management-wide">发帖说明（每行一条）<textarea className="text-input" value={guidelines}
      onChange={(event) => setGuidelines(event.target.value)} /></label>
    <div className="management-checks management-wide" role="group" aria-label="允许发布的帖子类型">
      <strong>发帖类型</strong>
      {configurablePostTypes.map((type) => <label key={type}><input type="checkbox" checked={allowedTypes.includes(type)}
        onChange={(event) => setAllowedTypes(event.target.checked ? [...allowedTypes, type] : allowedTypes.filter((item) => item !== type))} />{typeNames[type]}</label>)}
    </div>
    <div className="management-checks management-wide">
      <label><input type="checkbox" checked={reviewRequired} onChange={(event) => setReviewRequired(event.target.checked)} />此分区强制人工审核</label>
    </div>
    <p className="admin-hint">{allowedTypes.length ? "允许" + allowedTypes.map(type => typeNames[type]).join("、") : "请选择发帖类型"}，{reviewRequired ? "通过社区检查后仍需人工审核" : "跟随社区策略"}。保存后立即生效。</p>
  </AdminForm>;
}

export function TagsPanel({ community, update }: { community: CommunityAdminDetail; update: Update }) {
  const [selected, setSelected] = useState<number | null>();
  const [merging, setMerging] = useState<number>();
  const current = community.tags.find(({ id }) => id === selected);
  const mergeSource = community.tags.find(({ id }) => id === merging);
  const editing = selected !== undefined || !!mergeSource;
  return <>
    {editing ? <div className="admin-editor-heading"><h3>{mergeSource ? "合并标签 · " + mergeSource.name : current ? "编辑标签 · " + current.name : "新增标签"}</h3>
      <button className="text-button" onClick={() => { setSelected(undefined); setMerging(undefined); }}>返回标签列表</button></div> : <>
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
    </>}
    {selected !== undefined ? <TagEditor key={selected ?? "new"} tag={current} save={async (data) => {
      update(await communityAdminApi.tag(community.id, selected, data));
      setSelected(undefined);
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
