import { useState } from "react";
import type { ContentAttachment } from "@perfectly/contracts";
import { AdminPager, AdminRead, useAdminRead } from "@/components/management/AdminUi";
import { liveDrive } from "@/services/live-drive";

interface Props { communityId: number; disabled: boolean; onSelect: (file: ContentAttachment) => void }
export function LiveDrivePicker({ communityId, disabled, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  return <div className="publish-media">
    <button type="button" className="secondary-button" disabled={disabled} aria-expanded={open}
      onClick={() => setOpen(!open)}>从社区云盘选择</button>
    {open ? <Selection communityId={communityId} disabled={disabled}
      onSelect={(file) => { onSelect(file); setOpen(false); }} /> : null}
  </div>;
}
function Selection({ communityId, disabled, onSelect }: Props) {
  const [page, setPage] = useState(1);
  const list = useAdminRead((signal) => liveDrive.list(communityId, page, signal), [communityId, page]);
  return <AdminRead result={list}>{(data) => data.items.length ? <>
    <ul aria-label="可引用云盘文件">{data.items.map((file) => <li key={file.id}>
      <button type="button" className="text-button" disabled={disabled} onClick={() => onSelect(file)}>引用 {file.name}</button>
    </li>)}</ul>
    {data.total > data.pageSize ? <AdminPager result={data} onPage={setPage} /> : null}
  </> : <p role="status">当前社区没有可引用的文件</p>}</AdminRead>;
}
