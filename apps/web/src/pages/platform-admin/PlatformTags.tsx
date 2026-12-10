import { useState } from "react";
import type { Tag } from "@perfectly/contracts";
import { AdminForm, AdminPager, AdminRead, useAdminRead } from "@/components/management/AdminUi";
import { platformAdminApi } from "@/services/platform-admin";

export function PlatformTags() {
  const [page, setPage] = useState(1);
  const [selection, select] = useState<Tag | null>();
  const rows = useAdminRead((signal) => platformAdminApi.tags({ page }, signal), [page]);
  return <>
    <p>标签全平台共享；停用不会删除历史帖子的标签。</p>
    <button type="button" className="secondary-button" onClick={() => select(null)}>新增全局标签</button>
    {selection !== undefined ? <TagForm key={selection?.id ?? "new"} existing={selection} save={async (tag) => {
      await platformAdminApi.saveTag(selection?.id, tag);
      select(undefined);
      rows.retry();
    }} /> : null}
    <AdminRead result={rows}>{(data) => <>
      <ul className="management-list" aria-label="全局标签列表">{data.items.map((tag) => <li key={tag.id} className="management-item-heading">
        <span>{tag.name} · {tag.active ? "启用" : "停用"}</span>
        <button type="button" className="secondary-button" onClick={() => select(tag)}>编辑标签 {tag.name}</button>
      </li>)}</ul>
      {!data.items.length ? <p role="status">暂无全局标签</p> : null}
      <AdminPager result={data} onPage={setPage} />
    </>}</AdminRead>
  </>;
}

function TagForm({ existing, save }: { existing: Tag | null; save: (tag: Pick<Tag, "name" | "active">) => Promise<void> }) {
  const [name, setName] = useState(existing?.name ?? "");
  const [active, setActive] = useState(existing?.active ?? true);
  return <AdminForm label="保存全局标签" save={() => save({ name: name.trim(), active })}>
    <label className="management-field">标签名称<input className="text-input" maxLength={40} required value={name}
      onChange={(event) => setName(event.target.value)} /></label>
    <label><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />启用标签</label>
  </AdminForm>;
}
