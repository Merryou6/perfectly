import { DropdownSelect } from "@/components/DropdownSelect";
import { useState } from "react";
import type { BackendCommunityCard, CommunityCardBinding, CommunityCardDataSource } from "@perfectly/contracts";
import { liveCardEditor, type LiveBindingResources, type LiveDataRows } from "@/services/live-cards";
import { visibleFields } from "@/components/LiveCommunityCards";

const sources: Record<CommunityCardDataSource, string> = {
  community: "社区概览", posts: "帖子", members: "成员", leaderboard: "排行榜", "custom-fields": "自定义字段",
};
const fields = {
  community: ["name", "description", "memberCount", "postCount"],
  posts: ["id", "title", "body", "createdAt", "author", "section"],
  members: ["id", "displayName", "avatarUrl"],
  leaderboard: ["rank", "user", "value"],
  "custom-fields": ["fieldId", "key", "name", "value", "user"],
} satisfies Record<CommunityCardDataSource, string[]>;
const labels: Record<string, string> = {
  id: "编号", name: "名称", description: "介绍", memberCount: "成员数", postCount: "帖子数", title: "标题", body: "正文",
  createdAt: "创建时间", author: "作者", section: "分区", displayName: "成员昵称", avatarUrl: "头像链接",
  rank: "名次", user: "成员", value: "数值", fieldId: "字段编号", key: "字段标识",
};
export function LiveBindingFields({ card, resources, id, pageKey, update }: {
  card: BackendCommunityCard; resources?: LiveBindingResources; id: number; pageKey: string; update: (patch: Partial<BackendCommunityCard>) => void;
}) {
  const [preview, setPreview] = useState<LiveDataRows>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const binding = card.binding;
  const set = (patch: Partial<CommunityCardBinding>) => {
    if (!binding) return;
    setPreview(undefined); setError("");
    update({ binding: { ...binding, ...patch } });
  };
  const resourceList = binding?.source === "leaderboard" ? resources?.leaderboards.filter((board) => card.access === "members" || board.public)
    : binding?.source === "custom-fields" ? resources?.fields : undefined;
  const needsResource = binding?.source === "leaderboard" || binding?.source === "custom-fields";
  return <fieldset className="editor-live-binding" disabled={pending}>
    <label className="editor-field"><input type="checkbox" checked={card.enabled !== false}
      onChange={(event) => update({ enabled: event.target.checked ? undefined : false })} /> 显示此卡片</label>
    <legend>真实数据绑定</legend>
    <label className="editor-field field-label">访问范围
      <DropdownSelect
        label="访问范围"
        value={card.access ?? "public"}
        options={[{ value: "public", label: "所有访客" }, { value: "members", label: "仅社区成员" }]}
        onChange={(nextValue) => {
        setPreview(undefined); setError("");
        update({ access: nextValue === "members" ? "members" : "public" });
      }}
      />
    </label>
    <label className="editor-field field-label">实时数据源
      <DropdownSelect
        label="实时数据源"
        value={binding?.source ?? ""}
        options={[
          { value: "", label: "不绑定" },
          ...(Object.entries(sources).map(([value, name]) => ({ value, label: name }))),
        ]}
        onChange={(nextValue) => {
        const source = nextValue as CommunityCardDataSource | "";
        setPreview(undefined); setError("");
        update({ binding: source ? { source, limit: 10 } : undefined, ...(card.action === "refresh" && !source ? { action: "browse-posts" } : {}) });
      }}
      />
    </label>
    {binding ? <>
      {needsResource ? <label className="editor-field field-label">数据资源
        <DropdownSelect
          label="数据资源"
          value={binding.resourceId ?? ""}
          options={[
            { value: "", label: "请选择资源" },
            ...(binding.resourceId && !resourceList?.some(({ id }) => id === binding.resourceId) ? [{ value: binding.resourceId, label: `当前资源已不可用（${binding.resourceId}）` }] : []),
            ...(resourceList?.map(({ id, name }) => ({ value: id, label: name })) ?? []),
          ]}
          onChange={(nextValue) => set({ resourceId: Number(nextValue) || undefined })}
        />
      </label> : null}
      {binding.source === "posts" ? <label className="editor-field field-label">限定分区
        <DropdownSelect
          label="限定分区"
          value={binding.sectionId ?? ""}
          options={[
            { value: "", label: "全部分区" },
            ...(binding.sectionId && !resources?.sections.some(({ id }) => id === binding.sectionId) ? [{ value: binding.sectionId, label: `当前分区已不可用（${binding.sectionId}）` }] : []),
            ...(resources?.sections.map(({ id, name }) => ({ value: id, label: name })) ?? []),
          ]}
          onChange={(nextValue) => set({ sectionId: Number(nextValue) || undefined })}
        />
      </label> : null}
      {binding.source === "posts" ? <label className="editor-field field-label">帖子关键词
        <input className="text-input" maxLength={80} value={binding.query ?? ""} placeholder="按标题或正文筛选"
          onChange={(event) => set({ query: event.target.value || undefined })} />
      </label> : null}
      {binding.source !== "community" ? <label className="editor-field field-label">每页数据条数
        <input className="text-input" type="number" min={1} max={20} value={binding.limit ?? 10}
          onChange={(event) => set({ limit: Math.max(1, Math.min(20, Math.trunc(Number(event.target.value)) || 1)) })} />
      </label> : null}
      {(binding.source === "posts" || binding.source === "members") ? <label className="editor-field field-label">排列顺序
        <DropdownSelect
          label="排列顺序"
          value={binding.order ?? "newest"}
          options={[{ value: "newest", label: "最新在前" }, { value: "oldest", label: "最早在前" }]}
          onChange={(nextValue) => set({ order: nextValue === "oldest" ? "oldest" : "newest" })}
        />
      </label> : null}
      <div className="management-actions" aria-label="显示字段">{fields[binding.source].map((field) => <label key={field}>
        <input type="checkbox" checked={(binding.fields ?? []).includes(field)} onChange={(event) => set({
          fields: event.target.checked ? [...(binding.fields ?? []), field] : binding.fields?.filter((value) => value !== field),
        })} /> {labels[field]}
      </label>)}</div>
      <small>未勾选时显示默认字段。</small>
      <label className="editor-field"><input type="checkbox" checked={binding.hideWhenEmpty === true} onChange={(event) => set({ hideWhenEmpty: event.target.checked })} /> 没有数据时隐藏卡片</label>
      <button className="secondary-button" type="button" disabled={card.enabled === false || (needsResource && !binding.resourceId)} onClick={async () => {
        setPending(true); setError(""); setPreview(undefined);
        try {
          const [result] = await liveCardEditor.preview(id, pageKey, { version: 1, theme: { accent: "forest" }, cards: [card] });
          setPreview(result.data);
        } catch (err) { setError(err instanceof Error ? err.message : "无法预览卡片数据"); }
        finally { setPending(false); }
      }}>预览真实数据</button>
      {error ? <p role="alert" className="form-error">{error}</p> : null}
      {preview ? <div aria-label="实时数据预览">
        {preview.hidden ? <p>此卡片没有数据，公开页面将隐藏它。</p> : !preview.items.length ? <p>暂无数据</p> :
          <ul>{preview.items.map((row, index) => <li key={index}>{visibleFields(row).map(({ label, value }) =>
            <div key={label}>{label}：{value}</div>)}</li>)}</ul>}
      </div> : null}
    </> : null}
  </fieldset>;
}
