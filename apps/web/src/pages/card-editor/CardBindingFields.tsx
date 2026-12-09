import type { ReactNode } from "react";
import type { CardBinding, CardInteraction, CardResources, CardSource, CommunityCard } from "@perfectly/contracts";
import { cardInteractions, cardSources } from "@/utils/community-cards";
import { HookAssist } from "@/components/HookAssist";

export function defaultBinding(source: CardSource): CardBinding {
  return { source, titleField: Object.keys(cardSources[source].fields)[0], pageSize: 5 };
}

function SelectField({ label, value, onChange, children }: {
  label: string; value: string | number; onChange: (value: string) => void; children: ReactNode;
}) {
  return <label className="editor-field field-label">{label}
    <select className="text-input" value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>
  </label>;
}

export function CardBindingFields({ card, communityId, resources, update }: {
  card: CommunityCard;
  communityId: number;
  resources?: CardResources;
  update: (patch: Partial<CommunityCard>) => void;
}) {
  const binding = card.binding ?? defaultBinding("posts");
  const fields = Object.entries(cardSources[binding.source].fields);
  const resourceOptions = binding.source === "custom-field" ? resources?.fields
    : binding.source === "leaderboard" ? resources?.leaderboards : undefined;
  const change = (patch: Partial<CardBinding>) => update({ binding: { ...binding, ...patch } });
  return <div className="editor-data-fields">
    <SelectField label="数据源" value={binding.source} onChange={(value) => update({
      binding: defaultBinding(value as CardSource),
      interaction: card.interaction === "post-detail" && value !== "posts" ? undefined : card.interaction,
    })}>
      {Object.entries(cardSources).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
    </SelectField>
    {(binding.source === "custom-field" || binding.source === "leaderboard") && <SelectField
      label="绑定资源" value={binding.resourceId ?? ""} onChange={(value) => change({ resourceId: value ? Number(value) : undefined })}>
      <option value="">选择公开资源</option>
      {binding.resourceId !== undefined && !resourceOptions?.some(({ id }) => id === binding.resourceId) &&
        <option value={binding.resourceId}>资源 {binding.resourceId} 已不可用</option>}
      {resourceOptions?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </SelectField>}
    <SelectField label="主字段" value={binding.titleField} onChange={(titleField) => change({ titleField })}>
      {fields.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </SelectField>
    <SelectField label="副字段" value={binding.detailField ?? ""} onChange={(value) => change({ detailField: value || undefined })}>
      <option value="">不显示</option>
      {fields.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </SelectField>
    <SelectField label="排序字段" value={binding.sortBy ?? ""} onChange={(value) =>
      change(value ? { sortBy: value, direction: "asc" } : { sortBy: undefined, direction: undefined })}>
      <option value="">数据源顺序</option>
      {fields.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </SelectField>
    {binding.sortBy && <SelectField label="排序方向" value={binding.direction ?? "asc"}
      onChange={(value) => change({ direction: value === "desc" ? "desc" : "asc" })}>
      <option value="asc">升序</option><option value="desc">降序</option>
    </SelectField>}
    <label className="editor-field field-label">每页条数
      <input className="text-input" type="number" min={1} max={20} value={binding.pageSize}
        onChange={(event) => change({ pageSize: Number(event.target.value) })} />
    </label>
    <label className="editor-field field-label">默认筛选词
      <input className="text-input" maxLength={80} value={binding.filter ?? ""}
        onChange={(event) => change({ filter: event.target.value })} />
    </label>
    <SelectField label="展示条件" value={binding.visibility ?? "always"}
      onChange={(value) => change({ visibility: value === "with-data" ? "with-data" : "always" })}>
      <option value="always">始终展示</option><option value="with-data">有数据时展示</option>
    </SelectField>
    <SelectField label="可见范围" value={binding.audience ?? "public"}
      onChange={(value) => change({ audience: value === "members" ? "members" : "public" })}>
      <option value="public">公开</option><option value="members">社区成员</option>
    </SelectField>
    <SelectField label="数据卡动作" value={card.interaction ?? ""}
      onChange={(value) => update({ interaction: value ? value as CardInteraction : undefined })}>
      <option value="">无动作</option>
      {Object.entries(cardInteractions).filter(([value]) => value !== "post-detail" || binding.source === "posts")
        .map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </SelectField>
    <HookAssist key={binding.source} communityId={communityId} target={{ kind: "card-action", source: binding.source }}
      onUse={(draft) => { if (draft.kind === "card-action") update({ interaction: draft.action }); }} />
  </div>;
}
