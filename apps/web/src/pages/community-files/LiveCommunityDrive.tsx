import Taro from "@tarojs/taro";
import { communityManagementPath } from "@/services/management";
import { useEffect, useState } from "react";
import { AdminPager, AdminRead, useAdminRead, useAdminWrite } from "@/components/management/AdminUi";
import { LiveAttachmentEditor, useLivePostMedia } from "@/components/media/LivePostMedia";
import { formatFileSize } from "@/components/media/DriveFile";
import { communitiesApi } from "@/services/api";
import { liveDrive, type SharedFile } from "@/services/live-drive";
import { communityFileUrl } from "@/services/community-files";
import { canManageCommunity, confirmAction, openLogin } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";
import { fullDate } from "@/utils/date";

export function LiveCommunityDrive({ communityId }: { communityId: number }) {
  const { user } = useAuthStore();
  const [page, setPage] = useState(1);
  const files = useAdminRead((signal) => liveDrive.list(communityId, page, signal), [communityId, page]);
  const role = useAdminRead(async () => {
    if (!user) return { upload: false, manage: false };
    const [community, viewer] = await Promise.all([communitiesApi.get(communityId), communitiesApi.viewer(communityId)]);
    const manage = canManageCommunity(user, community, viewer);
    return { manage, upload: manage || viewer.membership?.status === "APPROVED" };
  }, [communityId, user?.id]);
  const upload = useLivePostMedia(communityId, "CLOUD");
  const write = useAdminWrite();
  const uploaded = upload.files.length;
  const refresh = () => { if (page === 1) files.retry(); else setPage(1); };
  useEffect(() => { if (uploaded > 0) refresh(); }, [uploaded]);
  const remove = (file: SharedFile) => write.run(async () => {
    if (!await confirmAction({ title: "删除云盘文件", content: `删除「${file.name}」后，历史引用将不可用。`, confirmText: "删除" })) return false;
    await liveDrive.remove(file.id);
    if (files.data?.items.length === 1 && page > 1) setPage(page - 1);
    else files.retry();
  });
  const download = (id: string) => write.run(async () => {
    const url = new URL(await communityFileUrl(id), window.location.origin);
    url.searchParams.set("download", "1");
    const link = document.createElement("a");
    link.href = url.href;
    link.click();
  });
  return <>
    {role.data?.manage && <div className="management-actions">
      <button className="secondary-button" onClick={() => void Taro.navigateTo({ url: `${communityManagementPath}?communityId=${communityId}&tab=moderation&type=FILE` })}>查看文件审核</button>
      <button className="text-button" onClick={() => void Taro.navigateTo({ url: `${communityManagementPath}?communityId=${communityId}&tab=policy` })}>审核策略</button>
    </div>}
    {user ? <AdminRead result={role}>{({ upload: allowed }) => allowed
      ? <section className="management-panel drive-upload"><LiveAttachmentEditor media={upload} disabled={write.pending} /></section>
      : <p className="muted">社区成员可以上传文件</p>}</AdminRead>
      : <button type="button" className="secondary-button" onClick={openLogin}>登录后上传</button>}
    <AdminRead result={files}>{(data) => <section className="management-panel" aria-label="云盘文件">
      {write.error ? <p role="alert" className="form-error">{write.error}</p> : null}
      {data.items.length ? <ul className="drive-list">{data.items.map((file) => <li key={file.id}>
        <strong>{file.name}</strong><p>{formatFileSize(file.size)} · {file.uploader?.displayName ?? "社区成员"} · {fullDate(file.createdAt)}</p>
        <button type="button" className="text-button" disabled={write.pending} onClick={() => void download(file.id)}>下载 {file.name}</button>
        {user && (role.data?.manage || file.uploaderId === user.id) ? <button type="button"
          className="secondary-button drive-delete-btn" disabled={write.pending} onClick={() => void remove(file)}>删除 {file.name}</button> : null}
      </li>)}</ul> : <p role="status">当前社区还没有公开文件。</p>}
      {data.total > data.pageSize ? <AdminPager result={data} onPage={setPage} /> : null}
    </section>}</AdminRead>
  </>;
}
