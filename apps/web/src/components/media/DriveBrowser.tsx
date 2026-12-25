import Taro from "@tarojs/taro";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Archive, ArrowUp, ChevronRight, Clock, Download, File, FileAudio, FileImage, FileText, FileVideo,
  Folder, FolderPlus, Grid2X2, List, MoreHorizontal, PanelLeft, Search, Upload, UserRound } from "lucide-react";
import type { DriveCategory, DriveEntriesQuery, DriveEntry, DriveFolder, DriveStoredFile } from "@perfectly/contracts";
import { AdminPager, useAdminRead } from "@/components/management/AdminUi";
import { downloadWorkspaceFile, driveWorkspace, verifyDriveReference } from "@/services/drive-workspace";
import { communityManagementPath } from "@/services/management";
import { confirmAction } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";
import { fullDate } from "@/utils/date";
import { DriveDialog, DriveMediaPreview, DriveNameForm, DrivePolicyEditor, DriveThumb, FolderTree, isMissingFolder } from "./DriveDialogs";
import { formatFileSize } from "@/utils/file-size";
import { useDriveUploads } from "./useDriveUploads";
import "./drive-browser.css";

const categories = { IMAGE: ["图片", FileImage], VIDEO: ["视频", FileVideo], AUDIO: ["音频", FileAudio],
  DOCUMENT: ["文档", FileText], ARCHIVE: ["压缩包", Archive], OTHER: ["其他", File] } as const;
const statuses = { queued: "等待上传", sending: "正在上传", processing: "处理中", published: "上传成功", pending: "待审核", failed: "上传失败", cancelled: "已取消" };
const dragType = "application/x-perfectly-drive";
const emptySelection = new Set<string>();
const errorText = (error: unknown) => error instanceof Error ? error.message : "操作失败";
const size = (bytes: number) => bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(2) + " GB" : formatFileSize(bytes);
type Picker = { remaining: number; excluded: string[]; confirm: (files: DriveStoredFile[]) => void };
type Dialog = { type: "create" } | { type: "menu"; entry?: DriveEntry } | { type: "rename"; entry: DriveEntry }
  | { type: "policy"; folder: DriveFolder } | { type: "move"; entries: DriveEntry[]; target?: string };

export function DriveBrowser({ communityId, picker, initialFile }: { communityId: number; picker?: Picker; initialFile?: string }) {
  const userId = useAuthStore(state => state.user?.id);
  const [query, setQuery] = useState<DriveEntriesQuery>({ view: initialFile ? "SEARCH" : "FOLDER", fileId: initialFile });
  const [keyword, setKeyword] = useState("");
  const [grid, setGrid] = useState(false);
  const [sidebar, setSidebar] = useState(false);
  const sidebarButton = useRef<HTMLButtonElement>(null);
  const sidebarPanel = useRef<HTMLElement>(null);
  const content = useRef<HTMLElement>(null);
  useEffect(() => {
    const area = content.current;
    if (!sidebar || !area) return;
    const wide = matchMedia("(min-width: 901px)");
    const onResize = () => { if (wide.matches) setSidebar(false); };
    const trigger = sidebarButton.current;
    area.inert = true;
    sidebarPanel.current?.querySelector<HTMLButtonElement>("button")?.focus();
    wide.addEventListener("change", onResize);
    return () => {
      wide.removeEventListener("change", onResize);
      area.inert = false;
      trigger?.focus({ preventScroll: true });
    };
  }, [sidebar]);
  const [folded, setFolded] = useState(false);
  const [selection, setSelection] = useState(new Map<string, DriveEntry>());
  const [dialog, setDialog] = useState<Dialog>();
  const [preview, setPreview] = useState<DriveStoredFile>();
  const [jobsOpen, setJobsOpen] = useState(false);
  const [results, setResults] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const operation = useRef<AbortController>();
  const anchor = useRef<string>();
  const ancestors = useRef<string[]>([]);
  const held = useRef(false);
  const linked = useRef(false);
  const hold = useRef<ReturnType<typeof setTimeout>>();
  const reload = () => setRefresh(value => value + 1);
  const uploads = useDriveUploads(communityId, reload);
  const listing = useAdminRead(async signal => {
    try { return await driveWorkspace.list(communityId, query, signal); }
    catch (error) {
      if (!query.folderId || !isMissingFolder(error)) throw error;
      for (const folderId of [...ancestors.current.slice(0, -1).reverse(), undefined]) {
        try {
          const data = await driveWorkspace.list(communityId, { ...query, folderId, page: 1 }, signal);
          if (!signal.aborted) setQuery(current => ({ ...current, folderId, page: 1 }));
          return data;
        } catch (failure) { if (!isMissingFolder(failure)) throw failure; }
      }
      throw error;
    }
  }, [communityId, query, refresh]);
  const data = listing.data;
  const path = data?.path ?? [];
  const root = data?.path[0];
  const current = data?.path.at(-1);
  const activeFolder = !listing.loading && query.view === "FOLDER" && current?.id === (query.folderId ?? root?.id) ? current : undefined;
  const expanded = useMemo(() => new Set(data?.path.map(folder => folder.id)), [data?.path]);
  const selectable = (entry: DriveEntry) => !picker || entry.type === "FILE" && !picker.excluded.includes(entry.file.id) &&
    (entry.file.available || entry.file.reviewStatus === "PENDING" && entry.owner?.id === userId);
  const rows = (data?.items ?? []).filter(entry => !picker || entry.type === "FOLDER" || selectable(entry));
  const picked = [...selection.values()];

  useEffect(() => { if (data?.path.length) ancestors.current = data.path.map(folder => folder.id); }, [data?.path]);
  useEffect(() => () => { operation.current?.abort(); clearTimeout(hold.current); }, []);
  useEffect(() => {
    if (!initialFile || listing.loading || linked.current) return;
    linked.current = true;
    const entry = data?.items.find(item => item.type === "FILE" && item.file.id === initialFile);
    if (entry?.type === "FILE") {
      setSelection(new Map([[entry.id, entry]]));
      if (entry.file.available && entry.file.kind !== "FILE") setPreview(entry.file);
    }
  }, [initialFile, listing.loading]);

  const navigate = (next: DriveEntriesQuery) => {
    setKeyword(next.keyword ?? "");
    setQuery({ ...next, page: 1 }); setSidebar(false); setDialog(undefined); setResults("");
    if (!picker) setSelection(new Map());
  };
  const openFolder = (folderId?: string) => navigate({ view: "FOLDER", folderId });
  const select = (entries: DriveEntry[], replace = false) => setSelection(previous => {
    const next = replace && !picker ? new Map<string, DriveEntry>() : new Map(previous);
    const all = entries.every(entry => next.has(entry.id));
    for (const entry of entries.filter(selectable)) {
      if (all) next.delete(entry.id);
      else if (!picker || next.size < picker.remaining) next.set(entry.id, entry);
    }
    return next;
  });
  const activate = (entry: DriveEntry) => {
    if (entry.type === "FOLDER") openFolder(entry.id);
    else if (entry.file.available && entry.file.kind !== "FILE") setPreview(entry.file);
    else select([entry]);
  };
  const perform = async (action: (signal: AbortSignal) => Promise<void>) => {
    if (operation.current) return;
    const controller = new AbortController(); operation.current = controller; setBusy(true); setResults("");
    try { await action(controller.signal); }
    catch (error) { if (!controller.signal.aborted) setResults(errorText(error)); }
    finally { operation.current = undefined; if (!controller.signal.aborted) setBusy(false); }
  };
  const batch = (entries: DriveEntry[], action: (entry: DriveEntry, signal: AbortSignal) => Promise<boolean>, changed = false) => perform(async signal => {
    const failures = new Map<string, DriveEntry>();
    const messages: string[] = [];
    const parentIds = new Set(changed ? entries.filter(entry => entry.type === "FOLDER" && entry.canManage).map(entry => entry.id) : []);
    const effective = entries.filter(entry => !entry.path.some(folder => parentIds.has(folder.id)));
    let completed = 0;
    for (const entry of effective) {
      signal.throwIfAborted();
      try { if (await action(entry, signal)) completed += 1; else failures.set(entry.id, entry); }
      catch (error) { failures.set(entry.id, entry); messages.push(entry.name + "：" + errorText(error)); }
    }
    setSelection(failures); setDialog(undefined);
    setResults([completed ? (changed ? "已处理" : "已发起下载") + completed + "项" : "", ...messages].filter(Boolean).join("\n"));
    if (changed) reload();
  });
  const download = (entries: DriveEntry[]) => batch(entries, async (entry, signal) => {
    if (entry.type !== "FILE" || !entry.file.available) throw new Error("该项目不可下载");
    await downloadWorkspaceFile(entry.file, communityId, signal); return true;
  });
  const remove = async (entries: DriveEntry[]) => {
    setDialog(undefined);
    const names = entries.slice(0, 3).map(entry => "「" + entry.name + "」").join("、");
    const target = entries.length > 3 ? names + "等" + entries.length + "项" : names;
    if (!await confirmAction({ title: entries.length > 1 ? "删除所选的" + entries.length + "项？" : "删除云盘项目",
      content: target + "删除后，已有引用会失效。", confirmText: "继续" })) return;
    await batch(entries, async entry => {
      if (!entry.canRemove) throw new Error("没有删除权限");
      if (entry.type === "FILE") await driveWorkspace.deleteFile(communityId, entry.file.id);
      else {
        const scope = await driveWorkspace.deletePreview(communityId, entry.id);
        if (!await confirmAction({ title: "永久删除「" + entry.name + "」", confirmText: "永久删除",
          content: "下级目录" + scope.folders + "个，文件" + scope.files + "个，其中待审" + scope.pending + "个。将释放" + size(scope.releasedBytes) + "。" })) return false;
        await driveWorkspace.deleteFolder(communityId, entry.id, scope.revision);
      }
      return true;
    }, true);
  };
  const addUploads = (files: File[]) => {
    if (activeFolder && data?.canUpload && files.length) {
      setJobsOpen(true); uploads.add(files, activeFolder.id, activeFolder.name);
    }
  };
  const dropMove = (folderId: string, event: DragEvent) => {
    const id = event.dataTransfer.getData(dragType);
    if (!id) return;
    event.preventDefault(); event.stopPropagation();
    setDialog({ type: "move", entries: selection.has(id) ? picked : rows.filter(row => row.id === id), target: folderId });
  };
  const search = () => keyword.trim() ? navigate({ view: "SEARCH", keyword: keyword.trim() }) : openFolder(query.folderId);
  const closeDialog = () => setDialog(undefined);
  const menu = dialog?.type === "menu" ? dialog.entry : undefined;

  if (listing.error) return <div className="drive-state"><p role="alert">{listing.error}</p><button type="button" className="secondary-button" onClick={listing.retry}>重试</button></div>;
  return <div className={"drive-workspace" + (picker ? " drive-workspace--picker" : "") + (folded ? " is-folded" : "")}
    onKeyDown={event => { if (event.key === "Escape" && !dialog && !preview && (sidebar || selection.size)) {
      event.preventDefault(); event.stopPropagation(); if (sidebar) setSidebar(false); else setSelection(new Map());
    } }}>
    {sidebar && <button type="button" className="drive-sidebar-scrim" aria-label="关闭目录" onClick={() => setSidebar(false)} />}
    <aside ref={sidebarPanel} className={"drive-sidebar" + (sidebar ? " is-open" : "")} aria-label="目录与容量">
      <div className="drive-sidebar__scroll">
        <div className="drive-sidebar__section"><button type="button" aria-pressed={query.view === "RECENT"} onClick={() => navigate({ view: "RECENT" })}><Clock size={17} />最近上传</button>
          <button type="button" aria-pressed={query.view === "MINE"} onClick={() => navigate({ view: "MINE" })}><UserRound size={17} />我的上传</button></div>
        {root && <ul className="drive-tree"><FolderTree communityId={communityId} folder={{ ...root, hasChildren: true }} active={query.view === "FOLDER" ? current?.id ?? "" : ""}
          expanded={expanded} onChoose={folder => openFolder(folder.id)} onDrop={picker ? undefined : dropMove} refresh={refresh} /></ul>}
        <div className="drive-sidebar__section"><p>文件分类</p>{Object.entries(categories).map(([key, [label, Icon]]) => <button type="button" key={key}
          aria-pressed={query.category === key} onClick={() => navigate({ view: "CATEGORY", category: key as DriveCategory })}><Icon size={16} />{label}</button>)}</div>
        {!picker && data?.canManage && root && <div className="drive-sidebar__section"><p>云盘管理</p>
          <button type="button" onClick={() => setDialog({ type: "policy", folder: { ...root, hasChildren: true } })}>根目录设置</button>
          <button type="button" onClick={() => void Taro.navigateTo({ url: communityManagementPath + "?communityId=" + communityId + "&tab=moderation&type=FILE" })}>查看文件审核</button>
          <button type="button" onClick={() => void Taro.navigateTo({ url: communityManagementPath + "?communityId=" + communityId + "&tab=policy" })}>审核策略</button></div>}
      </div>
      {!picker && data && <div className="drive-sidebar__quota"><p>已用 {size(data.quota.usedBytes)} / {size(data.quota.maxBytes)}</p>
        <progress aria-label="云盘用量" max={data.quota.maxBytes} value={Math.min(data.quota.maxBytes, data.quota.usedBytes)} /></div>}
    </aside>
    <section ref={content} className="drive-content" aria-label={picker ? "可引用云盘文件" : "云盘文件"}
      onDragOver={!picker && data?.canUpload && activeFolder ? event => event.preventDefault() : undefined}
      onDrop={!picker && data?.canUpload && activeFolder ? event => {
        event.preventDefault(); if (event.dataTransfer.getData(dragType)) return;
        const incoming = Array.from(event.dataTransfer.items);
        if (incoming.some(item => item.webkitGetAsEntry()?.isDirectory)) setResults("暂不支持上传文件夹");
        addUploads(incoming.length ? incoming.flatMap(item => {
          const file = item.getAsFile(); return file && !item.webkitGetAsEntry()?.isDirectory ? [file] : [];
        }) : Array.from(event.dataTransfer.files));
      } : undefined}>
      <div className="drive-toolbar">
        <button ref={sidebarButton} aria-expanded={sidebar} type="button" className="icon-button drive-sidebar-toggle" aria-label="目录导航" onClick={() => setSidebar(!sidebar)}><PanelLeft size={19} /></button>
        <button type="button" className="icon-button drive-sidebar-fold" aria-label={folded ? "展开侧栏" : "折叠侧栏"} onClick={() => setFolded(!folded)}><PanelLeft size={19} /></button>
        {!picker && data?.canUpload && query.view === "FOLDER" && <><input className="drive-upload-input" type="file" aria-label="上传云盘文件" ref={input} multiple disabled={!activeFolder}
          onChange={event => { addUploads(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ""; }} />
          <button type="button" className="primary-button" disabled={!activeFolder} onClick={() => input.current?.click()}><Upload size={16} />上传</button></>}
        {!picker && data?.canCreateFolder && query.view === "FOLDER" && <button type="button" className="secondary-button drive-new-folder" disabled={!activeFolder}
          aria-label="新建文件夹" title="新建文件夹" onClick={() => setDialog({ type: "create" })}><FolderPlus size={17} /><span>新建文件夹</span></button>}
        <div className="drive-search"><Search size={16} /><input aria-label="搜索云盘文件" placeholder="搜索云盘文件" value={keyword}
          onChange={event => setKeyword(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); search(); } }} />
          <button type="button" className="text-button" onClick={search}>搜索</button></div>
        <select aria-label="排序方式" value={query.sortBy ?? (query.view === "RECENT" ? "UPLOADED" : "NAME")}
          onChange={event => setQuery({ ...query, page: 1, sortBy: event.target.value as DriveEntriesQuery["sortBy"] })}>
          <option value="NAME">名称</option><option value="SIZE">大小</option><option value="UPLOADED">上传时间</option><option value="UPDATED">修改时间</option></select>
        <button type="button" className="icon-button drive-order" aria-label="切换排序方向" data-desc={(query.order ?? (query.view === "RECENT" ? "desc" : "asc")) === "desc"}
          onClick={() => setQuery({ ...query, page: 1, order: (query.order ?? (query.view === "RECENT" ? "desc" : "asc")) === "desc" ? "asc" : "desc" })}><ArrowUp size={16} /></button>
        <button type="button" className="icon-button" aria-label="列表" aria-pressed={!grid} onClick={() => setGrid(false)}><List size={17} /></button>
        <button type="button" className="icon-button" aria-label="网格" aria-pressed={grid} onClick={() => setGrid(true)}><Grid2X2 size={16} /></button>
      </div>
      <nav className="drive-breadcrumb" aria-label="当前路径">
        {query.view === "FOLDER" ? <>
          {path.length > 1 && <button type="button" className="icon-button" aria-label="上一级" onClick={() => openFolder(path.at(-2)?.id)}><ArrowUp size={16} /></button>}
          {path.map((folder, i) => {
            if (path.length > 4 && i > 1 && i < path.length - 2) return null;
            if (path.length > 4 && i === 1) return <span key={folder.id}><ChevronRight size={14} />
              <select aria-label="中间目录" value="" onChange={event => openFolder(event.target.value)}>
                <option value="" disabled>…</option>{path.slice(1, -2).map(parent => <option key={parent.id} value={parent.id}>{parent.name}</option>)}
              </select></span>;
            return <span key={folder.id}>{i > 0 && <ChevronRight size={14} />}<button type="button" className="text-button" title={folder.name}
              aria-current={i === path.length - 1 ? "page" : undefined} onClick={() => openFolder(folder.id)}>{folder.name}</button></span>;
          })}
        </> : <><button type="button" className="text-button" onClick={() => openFolder()}>全部文件</button><ChevronRight size={14} />
          <span>{query.view === "RECENT" ? "最近上传" : query.view === "MINE" ? "我的上传" : query.category ? categories[query.category][0] : "搜索结果"}</span>
          {query.view === "MINE" && <select aria-label="审核状态" value={query.reviewStatus ?? ""}
            onChange={event => setQuery({ ...query, page: 1, reviewStatus: (event.target.value || undefined) as DriveEntriesQuery["reviewStatus"] })}>
            <option value="">全部状态</option><option value="PENDING">待审核</option><option value="PUBLISHED">已通过</option><option value="HIDDEN">已驳回</option></select>}</>}
      </nav>
      {results && <p className="drive-results" role="status">{results}</p>}
      <div className="drive-file-area" onContextMenu={picker ? undefined : event => { if (event.target === event.currentTarget) { event.preventDefault(); setDialog({ type: "menu" }); } }}>
        {listing.loading ? <p className="drive-state" role="status">正在读取云盘</p> : rows.length ? <>
          <div className={grid ? "drive-file-labels is-grid" : "drive-file-labels"}><input type="checkbox" aria-label="选择当前页" checked={rows.some(selectable) && rows.filter(selectable).every(row => selection.has(row.id))} onChange={() => select(rows.filter(selectable))} />
            <span>{grid ? "全选本页" : "名称"}</span>{!grid && <><span>大小</span><span>上传者</span><span>上传时间</span><span /></>}</div>
          <ul className={grid ? "drive-grid" : "drive-rows"}>{rows.map(entry => {
            const file = entry.type === "FILE" ? entry.file : null;
            const Icon = file ? categories[file.category][1] : Folder;
            return <li key={entry.id} className={selection.has(entry.id) ? "is-selected" : undefined} draggable={!picker && entry.canManage}
              onDragStart={event => event.dataTransfer.setData(dragType, entry.id)}
              onDragOver={file ? undefined : event => { if (event.dataTransfer.types.includes(dragType)) event.preventDefault(); }} onDrop={file ? undefined : event => dropMove(entry.id, event)}
              onContextMenu={picker ? undefined : event => { event.preventDefault(); setDialog({ type: "menu", entry }); }}>
              {selectable(entry) ? <input type="checkbox" checked={selection.has(entry.id)} aria-label={(picker ? "引用 " : "选择 ") + entry.name} onChange={() => select([entry])} /> : <span />}
              <button type="button" className="drive-row__name" title={entry.name} aria-label={entry.name} onDoubleClick={() => activate(entry)}
                onClick={event => {
                  if (held.current) { held.current = false; return; }
                  if (event.detail === 0 || window.matchMedia("(pointer: coarse)").matches) { activate(entry); return; }
                  const start = rows.findIndex(row => row.id === anchor.current);
                  const end = rows.indexOf(entry);
                  select(event.shiftKey && start !== -1 ? rows.slice(Math.min(start, end), Math.max(start, end) + 1) : [entry], !event.ctrlKey && !event.metaKey && !event.shiftKey);
                  anchor.current = entry.id;
                }} onPointerDown={event => { held.current = false; if (event.pointerType === "touch" && selectable(entry)) hold.current = setTimeout(() => { held.current = true; select([entry]); }, 450); }}
                onPointerUp={() => clearTimeout(hold.current)} onPointerCancel={() => clearTimeout(hold.current)} onPointerMove={() => clearTimeout(hold.current)}>
                <span className={"drive-entry-icon" + (!file ? " drive-entry-icon--folder" : "")}><Icon size={19} />{grid && file && <DriveThumb file={file} />}</span>
                <span className="drive-row__summary"><EntryName name={entry.name} file={Boolean(file)} />{file?.reviewStatus === "PENDING" && <small>待审核</small>}
                  {file?.reviewStatus === "HIDDEN" && <small>已驳回{file.error ? " · " + file.error : ""}</small>}
                  {query.view !== "FOLDER" && entry.path.length > 1 && <small>{entry.path.map(folder => folder.name).join(" / ")}</small>}
                  <small className="drive-row__mobile">{file && size(file.size) + " · "}{entry.owner?.displayName ?? "—"} · {fullDate(entry.createdAt)}</small></span>
              </button><span className="drive-column">{file ? size(file.size) : "—"}</span><span className="drive-column">{entry.owner?.displayName ?? "—"}</span><time className="drive-column">{fullDate(entry.createdAt)}</time>
              {!picker ? <button type="button" className="icon-button drive-row__menu" aria-label={"更多 " + entry.name} onClick={() => setDialog({ type: "menu", entry })}><MoreHorizontal size={18} /></button>
                : file?.available && file.kind !== "FILE" ? <button type="button" className="text-button drive-row__menu" onClick={() => setPreview(file)}>预览</button> : <span />}
            </li>;
          })}</ul>
        </> : <div className="drive-state"><Folder size={30} /><strong>{query.view === "SEARCH" ? "没有符合条件的项目" : picker ? "没有可选文件" : "当前没有文件"}</strong>
          {query.view === "SEARCH" && <button type="button" className="text-button" onClick={() => openFolder()}>清除搜索</button>}</div>}
        {data && data.total > data.pageSize && <AdminPager result={data} onPage={page => setQuery({ ...query, page })} />}
      </div>
      <footer className="drive-footer"><span>{picked.length ? "已选" + picked.length + "项" : (data?.total ?? 0) + "个项目"}
        {picker ? " · 可再添加" + Math.max(0, picker.remaining - picked.length) + "项" : ""}</span>
        {picked.length > 0 && <button type="button" className="text-button" onClick={() => setSelection(new Map())}>取消选择</button>}
        <div>{picker ? <button type="button" className="primary-button" disabled={busy || !picked.length} onClick={() => void perform(async signal => {
          const files = picked.flatMap(entry => entry.type === "FILE" ? [entry.file] : []);
          if (files.length > picker.remaining) throw new Error("选中的文件超过剩余名额");
          for (const file of files) await verifyDriveReference(file, signal);
          picker.confirm(files);
        })}>确认引用</button> : <>
          {picked.some(entry => entry.type === "FILE" && entry.file.available) && <button type="button" className="secondary-button" disabled={busy} onClick={() => void download(picked)}><Download size={16} />下载</button>}
          {picked.some(entry => entry.canManage) && <button type="button" className="secondary-button" disabled={busy} onClick={() => setDialog({ type: "move", entries: picked })}>移动到</button>}
          {picked.some(entry => entry.canRemove) && <button type="button" className="secondary-button" disabled={busy} onClick={() => void remove(picked)}>删除</button>}
          <button type="button" className="text-button" aria-expanded={jobsOpen} onClick={() => setJobsOpen(!jobsOpen)}>上传任务{uploads.jobs.length > 0 ? " · " + uploads.jobs.length : ""}</button></>}</div>
      </footer>
    </section>
    {jobsOpen && !picker && <aside className="drive-jobs" aria-label="上传任务"><header><strong>上传任务</strong><button type="button" className="text-button" onClick={() => {
        uploads.clear();
        if (!uploads.jobs.some(job => ["queued", "sending", "processing"].includes(job.status))) setJobsOpen(false);
      }}>清除结束项</button>
      <button type="button" className="text-button" onClick={() => setJobsOpen(false)}>收起</button></header><ul>{uploads.jobs.map(job => <li key={job.key}>
        <strong title={job.file.name}>{job.file.name}</strong><small>{job.folderName} · {statuses[job.status]}</small>
        {job.status === "sending" && <progress max="100" value={job.percent} aria-label={"上传进度 " + job.file.name} />}
        {job.error && <small role="alert">{job.error}</small>}
        {["queued", "sending", "processing"].includes(job.status) && <button type="button" className="text-button" onClick={() => uploads.cancel(job.key)}>取消</button>}
        {["failed", "cancelled"].includes(job.status) && <button type="button" className="text-button" onClick={() => uploads.retry(job.key)}>重试</button>}
      </li>)}</ul></aside>}
    {dialog?.type === "menu" && <DriveDialog key="menu" title={menu?.name ?? "目录操作"} onClose={closeDialog}><div className="drive-dialog__form">
      {!menu ? <><button type="button" className="secondary-button" onClick={() => { closeDialog(); input.current?.click(); }}>上传</button>
        {data?.canCreateFolder && <button type="button" className="secondary-button" onClick={() => setDialog({ type: "create" })}>新建文件夹</button>}
        <button type="button" className="secondary-button" onClick={() => { closeDialog(); setGrid(!grid); }}>切换列表和网格</button>
        <button type="button" className="secondary-button" onClick={() => { setQuery({ ...query, order: query.order === "desc" ? "asc" : "desc", page: 1 }); closeDialog(); }}>切换排序方向</button></> : <>
        {query.view !== "FOLDER" && <button type="button" className="secondary-button" onClick={() => openFolder(menu.parentId)}>打开所在目录</button>}
        {menu.type === "FILE" && menu.file.available && <><button type="button" className="secondary-button" aria-label={"下载 " + menu.name} onClick={() => { closeDialog(); void download([menu]); }}>下载</button>
          <button type="button" className="secondary-button" onClick={() => { closeDialog(); void perform(async () => {
            const link = new URL(window.location.href); const query = new URLSearchParams({ communityId: String(communityId), fileId: menu.file.id });
            if (link.hash.startsWith("#/")) link.hash = "#/pages/community-files/index?" + query; else { link.pathname = "/pages/community-files/index"; link.search = query.toString(); }
            await navigator.clipboard.writeText(link.href); setResults("已复制文件链接");
          }); }}>复制链接</button></>}
        {menu.canManage && <><button type="button" className="secondary-button" onClick={() => setDialog({ type: "move", entries: [menu] })}>移动到</button>
          <button type="button" className="secondary-button" onClick={() => setDialog({ type: "rename", entry: menu })}>重命名</button>
          {menu.type === "FOLDER" && <button type="button" className="secondary-button" onClick={() => setDialog({ type: "policy", folder: { id: menu.id, name: menu.name, hasChildren: true } })}>文件夹设置</button>}</>}
        {menu.canRemove && <button type="button" className="secondary-button drive-remove" onClick={() => void remove([menu])}
          aria-label={menu.type === "FILE" && menu.file.reviewStatus === "PENDING" ? "撤回" : "删除 " + menu.name}>
          {menu.type === "FILE" && menu.file.reviewStatus === "PENDING" ? "撤回" : "删除"}
        </button>}
      </>}</div></DriveDialog>}
    {dialog?.type === "create" && current && <DriveDialog key="create" title="新建文件夹" onClose={closeDialog}><DriveNameForm action="新建" save={async name => {
      await driveWorkspace.createFolder(communityId, current.id, name); closeDialog(); reload();
    }} /></DriveDialog>}
    {dialog?.type === "rename" && <DriveDialog key="rename" title="重命名" onClose={closeDialog}><DriveNameForm action="保存名称" initial={dialog.entry.name} save={async name => {
      await driveWorkspace.change(communityId, dialog.entry.id, { name }); closeDialog(); setSelection(new Map()); reload();
    }} /></DriveDialog>}
    {dialog?.type === "policy" && <DriveDialog key="policy" title={dialog.folder.name + " · 文件夹设置"} onClose={closeDialog}>
      <DrivePolicyEditor communityId={communityId} folder={dialog.folder} onSave={() => { closeDialog(); reload(); }} /></DriveDialog>}
    {dialog?.type === "move" && root && <DriveDialog key="move" title="移动到" onClose={closeDialog}>
      <MoveTarget communityId={communityId} root={{ ...root, hasChildren: true }} initial={dialog.target} busy={busy} onMove={(parentId, onConflict) => void batch(dialog.entries, async entry => {
        if (!entry.canManage) throw new Error("没有移动权限");
        if ((await driveWorkspace.change(communityId, entry.id, { parentId, onConflict })).skipped) throw new Error("目标目录已有同名项，已跳过");
        return true;
      }, true)} /></DriveDialog>}
    {preview && <DriveMediaPreview file={preview} onClose={() => setPreview(undefined)}
      onDownload={picker ? undefined : signal => downloadWorkspaceFile(preview, communityId, signal)} />}
  </div>;
}

function EntryName({ name, file }: { name: string; file: boolean }) {
  const suffix = file && name.length > 24 ? name.match(/\.[^./]{1,12}$/)?.[0] : undefined;
  return suffix ? <strong className="drive-row__long-name"><span>{name.slice(0, -suffix.length)}</span><span>{suffix}</span></strong> : <strong>{name}</strong>;
}

function MoveTarget({ communityId, root, initial, busy, onMove }: { communityId: number; root: DriveFolder; initial?: string; busy: boolean;
  onMove: (id: string, conflict: "SKIP" | "AUTO_RENAME") => void;
}) {
  const [target, setTarget] = useState(initial ?? root.id);
  const [conflict, setConflict] = useState<"SKIP" | "AUTO_RENAME">("SKIP");
  return <div className="drive-dialog__form"><ul className="drive-tree"><FolderTree communityId={communityId} folder={root} active={target}
    expanded={emptySelection} onChoose={folder => setTarget(folder.id)} refresh={0} /></ul>
    <label>遇到同名项目<select value={conflict} onChange={event => setConflict(event.target.value as typeof conflict)}><option value="SKIP">跳过</option><option value="AUTO_RENAME">自动重命名</option></select></label>
    <button type="button" className="primary-button" disabled={busy} onClick={() => onMove(target, conflict)}>移动到此处</button></div>;
}
