import type { CardBinding, CardInteraction, CardResources, CardSource, CommunityCard } from "@perfectly/contracts";
import { cardInteractions, cardSources } from "@/utils/community-cards";
import { DropdownSelect } from "@/components/DropdownSelect";
import { HookAssist } from "@/components/HookAssist";

export function defaultBinding(source: CardSource): CardBinding {
  return { source, titleField: Object.keys(cardSources[source].fields)[0], pageSize: 5 };
}

function SelectField({ label, value, onChange, options }: {
  label: string; value: string | number; onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return <label className="editor-field field-label">{label}
    <DropdownSelect label={label} value={value} options={options} onChange={onChange} />
  </label>;
}

export function CardBindingFields({ card, communityId, resources, update }: {
  card: CommunityCard;
  communityId: number;
  resources?: CardResources;
  update: (patch: Partial<CommunityCard>) => void;
}) {
  const binding = card.binding ?? defaultBinding("posts");
  const fields = Object.entries(cardSources[binding.source].fields).map(([value, label]) => ({ value, label }));
  const resourceOptions = binding.source === "custom-field" ? resources?.fields
    : binding.source === "leaderboard" ? resources?.leaderboards : undefined;
  const change = (patch: Partial<CardBinding>) => update({ binding: { ...binding, ...patch } });
  return <div className="editor-data-fields">
    <SelectField label="数据源" value={binding.source}
      options={Object.entries(cardSources).map(([value, { label }]) => ({ value, label }))}
      onChange={(value) => update({
      binding: defaultBinding(value as CardSource),
      interaction: card.interaction === "post-detail" && value !== "posts" ? undefined : card.interaction,
    })} />
    {(binding.source === "custom-field" || binding.source === "leaderboard") && <SelectField
      label="绑定资源" value={binding.resourceId ?? ""} onChange={(value) => change({ resourceId: value ? Number(value) : undefined })}
      options={[
        { value: "", label: "选择公开资源" },
        ...(binding.resourceId !== undefined && !resourceOptions?.some(({ id }) => id === binding.resourceId)
          ? [{ value: String(binding.resourceId), label: `资源 ${binding.resourceId} 已不可用` }] : []),
        ...(resourceOptions?.map(({ id, name }) => ({ value: String(id), label: name })) ?? []),
      ]} />}
    <SelectField label="主字段" value={binding.titleField} options={fields} onChange={(titleField) => change({ titleField })} />
    <SelectField label="副字段" value={binding.detailField ?? ""} options={[{ value: "", label: "不显示" }, ...fields]}
      onChange={(value) => change({ detailField: value || undefined })} />
    <SelectField label="排序字段" value={binding.sortBy ?? ""} options={[{ value: "", label: "数据源顺序" }, ...fields]}
      onChange={(value) => change(value ? { sortBy: value, direction: "asc" } : { sortBy: undefined, direction: undefined })} />
    {binding.sortBy && <SelectField label="排序方向" value={binding.direction ?? "asc"}
      options={[{ value: "asc", label: "升序" }, { value: "desc", label: "降序" }]}
      onChange={(value) => change({ direction: value === "desc" ? "desc" : "asc" })} />}
    <label className="editor-field field-label">每页条数
      <input className="text-input" type="number" min={1} max={20} value={binding.pageSize}
        onChange={(event) => change({ pageSize: Number(event.target.value) })} />
    </label>
    <label className="editor-field field-label">默认筛选词
      <input className="text-input" maxLength={80} value={binding.filter ?? ""}
        onChange={(event) => change({ filter: event.target.value })} />
    </label>
    <SelectField label="展示条件" value={binding.visibility ?? "always"}
      options={[{ value: "always", label: "始终展示" }, { value: "with-data", label: "有数据时展示" }]}
      onChange={(value) => change({ visibility: value === "with-data" ? "with-data" : "always" })} />
    <SelectField label="可见范围" value={binding.audience ?? "public"}
      options={[{ value: "public", label: "公开" }, { value: "members", label: "社区成员" }]}
      onChange={(value) => change({ audience: value === "members" ? "members" : "public" })} />
    <SelectField label="数据卡动作" value={card.interaction ?? ""}
      options={[{ value: "", label: "无动作" }, ...Object.entries(cardInteractions)
        .filter(([value]) => value !== "post-detail" || binding.source === "posts")
        .map(([value, label]) => ({ value, label }))]}
      onChange={(value) => update({ interaction: value ? value as CardInteraction : undefined })} />
    <HookAssist key={binding.source} communityId={communityId} target={{ kind: "card-action", source: binding.source }}
      onUse={(draft) => { if (draft.kind === "card-action") update({ interaction: draft.action }); }} />
  </div>;
}
