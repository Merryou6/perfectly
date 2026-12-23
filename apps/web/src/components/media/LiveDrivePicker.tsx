import { useState } from "react";
import { HardDrive } from "lucide-react";
import type { ContentAttachment } from "@perfectly/contracts";
import { AdminPager, AdminRead, useAdminRead } from "@/components/management/AdminUi";
import { liveDrive } from "@/services/live-drive";

interface Props { communityId: number; disabled: boolean; onSelect: (file: ContentAttachment) => void }
export function LiveDrivePicker({ communityId, disabled, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  return <div className="drive-picker">
    <div className="drive-picker__header">
      <button type="button" className="secondary-button drive-picker__trigger" disabled={disabled} aria-expanded={open}
        onClick={() => setOpen(!open)}>
        <HardDrive size={17} aria-hidden="true" />
        <span>从社区云盘选择</span>
      </button>
    </div>
    {open ? <div className="drive-picker__panel"><Selection communityId={communityId} disabled={disabled}
      onSelect={(file) => { onSelect(file); setOpen(false); }} /></div> : null}
  </div>;
}
function Selection({ communityId, disabled, onSelect }: Props) {
  const [page, setPage] = useState(1);
  const list = useAdminRead((signal) => liveDrive.list(communityId, page, signal), [communityId, page]);
  return <AdminRead result={list}>{(data) => data.items.length ? <>
    <ul className="drive-picker__list" aria-label="可引用云盘文件">{data.items.map((file) => <li key={file.id} className="drive-picker__item">
      <button type="button" className="text-button drive-picker__link" disabled={disabled} onClick={() => onSelect(file)}>引用 {file.name}</button>
    </li>)}</ul>
    {data.total > data.pageSize ? <AdminPager result={data} onPage={setPage} /> : null}
  </> : <p className="drive-picker__empty" role="status">当前社区没有可引用的文件</p>}</AdminRead>;
}
