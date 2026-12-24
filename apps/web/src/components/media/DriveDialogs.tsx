import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, Folder, X } from "lucide-react";
import type { DriveFolder, DriveFolderPolicy, DriveStoredFile, PageResult, UserSummary } from "@perfectly/contracts";
import { useAdminRead } from "@/components/management/AdminUi";
import { drivePreviewUrl, driveWorkspace } from "@/services/drive-workspace";
import { request } from "@/services/request";
import { ApiError } from "@/services/transport";
import { videoPoster } from "@/utils/video-poster";
import { MediaViewer } from "./MediaViewer";

export function DriveDialog({ title, children, onClose, className = "" }: {
  title: string; children: ReactNode; onClose: () => void; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.showModal();
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  return <dialog ref={ref} className={"drive-dialog " + className} aria-label={title} onClose={onClose}
    onCancel={event => event.stopPropagation()} onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
    <div className="drive-dialog__body">
      <header><h2>{title}</h2><button type="button" className="icon-button" aria-label="关闭" onClick={() => ref.current?.close()}><X size={20} /></button></header>
      {children}
    </div>
  </dialog>;
}

export function FolderTree({ communityId, folder, active, expanded, onChoose, onDrop, refresh, level = 0 }: {
  communityId: number; folder: DriveFolder; active: string; expanded: Set<string>; onChoose: (folder: DriveFolder) => void;
  onDrop?: (folderId: string, event: React.DragEvent) => void; refresh: number; level?: number;
}) {
  const [open, setOpen] = useState(expanded.has(folder.id));
  useEffect(() => { if (expanded.has(folder.id)) setOpen(true); }, [expanded, folder.id]);
  const children = useAdminRead(signal => open && (folder.hasChildren || level === 0)
    ? driveWorkspace.folders(communityId, folder.id, signal) : Promise.resolve([]), [communityId, folder.id, open, refresh, folder.hasChildren]);
  return <li>
    <div className={"drive-tree__line" + (active === folder.id ? " is-current" : "")}
      style={{ paddingInlineStart: Math.min(level, 8) * 11 }}
      onDragOver={onDrop && (event => { if (event.dataTransfer.types.includes("application/x-perfectly-drive")) event.preventDefault(); })}
      onDrop={onDrop && (event => onDrop(folder.id, event))}>
      {folder.hasChildren || level === 0 ? <button type="button" className="drive-tree__toggle" aria-label={(open ? "折叠 " : "展开 ") + folder.name}
        aria-expanded={open} onClick={() => setOpen(!open)}><ChevronRight size={15} /></button> : <span className="drive-tree__spacer" />}
      <button type="button" className="drive-tree__label" aria-current={active === folder.id ? "location" : undefined}
        onClick={() => onChoose(folder)} title={folder.name}><Folder size={15} /><span>{folder.name}</span></button>
    </div>
    {open && children.data?.length ? <ul>{children.data.map(child => <FolderTree key={child.id} communityId={communityId} folder={child} active={active}
      expanded={expanded} onChoose={onChoose} onDrop={onDrop} refresh={refresh} level={level + 1} />)}</ul> : null}
  </li>;
}

export function DriveMediaPreview({ file, onClose, onDownload }: {
  file: DriveStoredFile; onClose: () => void; onDownload?: (signal: AbortSignal) => Promise<void>;
}) {
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const download = useRef<AbortController>();
  useEffect(() => {
    const controller = new AbortController();
    let release: (() => void) | undefined;
    void drivePreviewUrl(file, controller.signal).then(value => {
      if (controller.signal.aborted) { value.release(); return; }
      release = value.release;
      setSrc(value.url);
    }, error => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "预览加载失败"); });
    return () => { controller.abort(); release?.(); };
  }, [file, attempt]);
  useEffect(() => () => download.current?.abort(), [file.id]);
  const startDownload = () => {
    if (!onDownload || download.current) return;
    const controller = new AbortController();
    download.current = controller;
    setDownloadError("");
    void onDownload(controller.signal).catch(error => { if (!controller.signal.aborted) setDownloadError(message(error)); })
      .finally(() => { download.current = undefined; });
  };
  return file.kind === "FILE" ? null : <MediaViewer src={src} poster="" name={file.name} fileName={file.name} kind={file.kind} error={error}
    downloadError={downloadError} onRetry={() => { setError(""); setAttempt(attempt + 1); }} onClose={onClose}
    onDownload={onDownload ? startDownload : undefined} localDownload={false} />;
}

export function DriveThumb({ file }: { file: DriveStoredFile }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file.available || (file.kind !== "IMAGE" && file.kind !== "VIDEO")) return;
    const node = ref.current;
    const controller = new AbortController();
    let release: (() => void) | undefined;
    let poster: string | undefined;
    const read = async () => {
      const source = await drivePreviewUrl(file, controller.signal);
      release = source.release;
      if (controller.signal.aborted) { release(); return; }
      if (file.kind === "IMAGE") { setUrl(source.url); return; }
      const response = await fetch(source.url, { signal: controller.signal });
      if (!response.ok) return;
      const frame = await videoPoster(await response.blob(), controller.signal);
      if (controller.signal.aborted) return;
      poster = URL.createObjectURL(frame);
      setUrl(poster);
    };
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void read().catch(() => {});
    });
    if (node) observer.observe(node);
    return () => { controller.abort(); observer.disconnect(); release?.(); if (poster) URL.revokeObjectURL(poster); };
  }, [file.id, file.available, file.kind]);
  return <span className="drive-grid__media" ref={ref}>{url && <img className="drive-grid__thumb" src={url} alt="" onError={() => setUrl("")} />}</span>;
}

function message(error: unknown) {
  return error instanceof Error ? error.message : "保存失败";
}

export function DriveNameForm({ initial, action, save }: { initial?: string; action: string; save: (name: string) => Promise<void> }) {
  const [name, setName] = useState(initial ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = () => {
    if (busy || !name.trim()) return;
    setBusy(true); setError("");
    void save(name).catch(error => setError(message(error))).finally(() => setBusy(false));
  };
  return <div className="drive-dialog__form">
    <label>名称<input autoFocus value={name} maxLength={255} onChange={event => setName(event.target.value)}
      onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); submit(); } }} /></label>
    {error && <p role="alert" className="form-error">{error}</p>}
    <button type="button" className="primary-button" disabled={busy || !name.trim()} onClick={submit}>{action}</button>
  </div>;
}

type EligibleUser = UserSummary & { canCreateWithoutPolicy?: boolean };
export function DrivePolicyEditor({ communityId, folder, onSave }: { communityId: number; folder: DriveFolder; onSave: () => void }) {
  const saved = useAdminRead(() => driveWorkspace.getPolicy(communityId, folder.id), [communityId, folder.id]);
  const [policy, setPolicy] = useState<DriveFolderPolicy>();
  const [input, setInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [loaded, setLoaded] = useState<Map<number, string>>(new Map());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (saved.data) setPolicy(saved.data); }, [saved.data]);
  const users = useAdminRead(signal => keyword ? request<PageResult<EligibleUser>>({
    path: `/users/search?keyword=${encodeURIComponent(keyword)}&driveCommunityId=${communityId}`, auth: true, signal,
  }) : Promise.resolve(undefined), [communityId, keyword]);
  useEffect(() => {
    if (users.data) setLoaded(current => new Map([...current, ...users.data!.items.map(user => [user.id, user.displayName] as const)]));
  }, [users.data]);
  if (!policy) return <p role={saved.error ? "alert" : "status"}>{saved.error || "正在读取目录设置"}</p>;
  return <div className="drive-dialog__form">
    <fieldset><legend>允许哪些成员创建子文件夹</legend>
      {([ ["ADMIN_ONLY", "仅管理员"], ["SELECTED_USERS", "指定用户"], ["ALL_MEMBERS", "所有成员"] ] as const).map(([mode, label]) =>
        <label key={mode}><input type="radio" checked={policy.mode === mode} onChange={() => setPolicy({ ...policy, mode })} />{label}</label>)}
    </fieldset>
    {policy.mode === "SELECTED_USERS" && <>
      <div className="drive-dialog__search"><input aria-label="搜索用户名或昵称" placeholder="搜索用户名或昵称" value={input} onChange={event => setInput(event.target.value)}
        onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); setKeyword(input.trim()); } }} />
        <button type="button" className="secondary-button" onClick={() => setKeyword(input.trim())}>搜索</button></div>
      {users.error && <p role="alert">{users.error}</p>}
      <ul>{users.data?.items.filter(user => !user.canCreateWithoutPolicy && !policy.userIds.includes(user.id)).map(user => <li key={user.id}>
        <button type="button" className="text-button" onClick={() => setPolicy({ ...policy, userIds: [...policy.userIds, user.id] })}>{user.displayName}（{user.username}）</button>
      </li>)}</ul>
      <ul aria-label="已指定用户">{policy.userIds.map(id => <li key={id}>{loaded.get(id) ?? `用户 ${id}`}
        <button type="button" className="text-button" onClick={() => setPolicy({ ...policy, userIds: policy.userIds.filter(userId => userId !== id) })}>移除</button></li>)}</ul>
    </>}
    {error && <p role="alert" className="form-error">{error}</p>}
    <button type="button" className="primary-button" disabled={busy} onClick={() => {
      setBusy(true); setError("");
      void driveWorkspace.savePolicy(communityId, folder.id, policy).then(onSave, error => setError(message(error))).finally(() => setBusy(false));
    }}>保存设置</button>
  </div>;
}

export function isMissingFolder(error: unknown) { return error instanceof ApiError && error.statusCode === 404; }
