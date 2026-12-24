import { useCommunityPresence } from "@/services/presence";
import { LiveCommunityDrive } from "./LiveCommunityDrive";
import { useEffect, useState } from "react";
import { useDidShow, useRouter } from "@tarojs/taro";
import type { DriveFile, DriveFileList } from "@perfectly/contracts";
import { AdminPager, AdminRead, ManagementFrame, useAdminRead, useAdminWrite } from "@/components/management/AdminUi";
import { DriveFileDownload, formatFileSize } from "@/components/media/DriveFile";
import { AttachmentEditor } from "@/components/media/AttachmentEditor";
import { useUploads } from "@/components/media/useUploads";
import { PageState } from "@/components/PageState";
import { driveApi, driveAvailable } from "@/services/drive";
import { confirmAction, openLogin } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";
import { fullDate } from "@/utils/date";
import "./index.css";

export default function CommunityFilesPage() {
  const { params } = useRouter();
  const id = Number(params.communityId);
  useCommunityPresence(id);
  const token = useAuthStore((state) => state.token);
  return <ManagementFrame title="社区云盘">
    {driveAvailable && Number.isSafeInteger(id) && id > 0 ? (__MOCK_MODE__ ? <Drive key={`${id}:${token}`} communityId={id} signedIn={Boolean(token)} />
      : <LiveCommunityDrive key={`${id}:${token}`} communityId={id} />)
      : <PageState kind="error" title={driveAvailable ? "社区不存在" : "云盘服务尚未接入"} />}
  </ManagementFrame>;
}

function Drive({ communityId, signedIn }: { communityId: number; signedIn: boolean }) {
  const [page, setPage] = useState(1);
  const files = useAdminRead((signal) => driveApi.list(communityId, { page }, signal), [communityId, page]);
  useDidShow(() => files.retry());
  return <>
    {files.loading && !files.data?.canUpload ? null : <section className="management-panel drive-upload" aria-label="上传">
      {files.data?.canUpload ? <CloudUpload communityId={communityId} onComplete={() => {
        if (page === 1) files.retry();
        else setPage(1);
      }} /> : signedIn ? <p className="muted">社区成员可以上传文件</p>
        : <button type="button" className="secondary-button" onClick={openLogin}>登录后上传</button>}
    </section>}
    <AdminRead result={files}>{(data) => <DriveList data={data} communityId={communityId} onPage={setPage} refresh={files.retry} />}</AdminRead>
  </>;
}

function CloudUpload({ communityId, onComplete }: { communityId: number; onComplete: () => void }) {
  const uploads = useUploads("DRIVE", false, communityId);
  const finished = uploads.items.filter(({ phase }) => phase === "UPLOADED").length;
  useEffect(() => { if (finished) onComplete(); }, [finished]);
  return <AttachmentEditor uploads={uploads} label="上传云盘文件" uploadOnly />;
}

function DriveList({ data, communityId, onPage, refresh }: {
  data: DriveFileList; communityId: number; onPage: (page: number) => void; refresh: () => void;
}) {
  const write = useAdminWrite();
  const remove = (file: DriveFile) => write.run(async () => {
    if (!await confirmAction({ title: "删除云盘文件", content: `删除「${file.name}」后，帖子和评论中的已有引用将不可下载。`, confirmText: "删除" })) return false;
    await driveApi.remove(communityId, file.id);
    if (data.items.length === 1 && data.page > 1) onPage(data.page - 1);
    else refresh();
  });
  return <section className="management-panel" aria-label="云盘文件">
    {data.canUpload ? <>
      <p className="drive-quota">已用 {formatFileSize(data.quota.usedBytes)} / {formatFileSize(data.quota.maxBytes)}</p>
      <div className="drive-quota__bar" aria-hidden="true">
        <span className="drive-quota__fill" style={{ width: `${Math.min(100, Math.max(0, data.quota.maxBytes ? (data.quota.usedBytes / data.quota.maxBytes) * 100 : 0))}%` }} />
      </div>
    </> : null}
    {write.error ? <p className="form-error" role="alert">{write.error}</p> : null}
    {data.items.length ? <ul className="drive-list">{data.items.map((file) => <li key={file.id}>
      <DriveFileDownload file={file} />
      <p>{file.uploadedBy.displayName} · {fullDate(file.uploadedAt)}</p>
      {file.canRemove ? <button type="button" className="secondary-button drive-delete-btn" disabled={write.pending} onClick={() => void remove(file)}>删除 {file.name}</button> : null}
    </li>)}</ul> : <p role="status">当前社区还没有公开文件。</p>}
    {data.total > data.pageSize ? <AdminPager result={data} onPage={onPage} /> : null}
  </section>;
}
