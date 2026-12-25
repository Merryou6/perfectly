import { useCommunityPresence } from "@/services/presence";
import { CommunitySurface } from "@/decoration/CommunitySurface";
import { useRouter } from "@tarojs/taro";
import { useEffect, useRef, useState, type ReactNode } from "react";
import Taro from "@tarojs/taro";
import { ChevronDown, FolderPlus, Hash, House, Menu, MicOff, MoreHorizontal, Pencil, PhoneOff, Plus, Settings, Volume2, X } from "lucide-react";
import type { ChannelDirectory, ChannelGroup, ChannelGroupInput, ChannelSummary, ChannelType, CreateChannelInput, UpdateChannelInput, VoiceRoster } from "@perfectly/contracts";
import { Avatar } from "@/components/Avatar";
import { CommunityIcon } from "@/components/CommunityIcon";
import { DropdownSelect } from "@/components/DropdownSelect";
import { useAdminRead, useAdminWrite } from "@/components/management/AdminUi";
import { PageState } from "@/components/PageState";
import { listAllCommunities } from "@/services/api";
import { HOME_PATH } from "@/services/navigation";
import { subscribeVoiceRoster } from "@/services/channels";
import { readVoiceSettings, saveVoiceSettings, type VoiceSettings } from "@/services/voice-settings";
import type { VoiceLifecycle } from "./VoiceMembers";
import { VoiceSettingsDialog } from "./VoiceSettingsDialog";

interface DirectoryApi<T> {
  directory: (communityId: number, signal: AbortSignal) => Promise<ChannelDirectory<T>>;
  createGroup: (communityId: number, input: ChannelGroupInput) => Promise<ChannelGroup>;
  updateGroup: (communityId: number, groupId: number, input: ChannelGroupInput) => Promise<ChannelGroup>;
  create: (communityId: number, input: CreateChannelInput) => Promise<T>;
  update: (communityId: number, channelId: number, input: UpdateChannelInput) => Promise<T>;
}

type Modal = { mode: "group"; group?: ChannelGroup } | { mode: "create"; group: ChannelGroup } |
  { mode: "edit"; group: ChannelGroup; channel: ChannelSummary };

const ChannelIcon = ({ type }: { type: ChannelType }) => type === "VOICE"
  ? <Volume2 size={18} aria-hidden="true" /> : <Hash size={18} aria-hidden="true" />;

export function ChannelWorkspace<T extends ChannelSummary>({ communityId, api, renderRoom, renderVoice }: {
  communityId: number; api: DirectoryApi<T>; renderRoom: (channel: T, canManage: boolean) => ReactNode;
  renderVoice: (channel: T, canManage: boolean, lifecycle: VoiceLifecycle) => ReactNode;
}) {
  const directory = useAdminRead((signal) => api.directory(communityId, signal), [communityId, api]);
  const [communities, setCommunities] = useState<Array<{ id: number; name: string }>>([]);
  const {params}=useRouter();
  const [selectedId, setSelectedId] = useState<number>(Number(params.channelId));
  const [voice, setVoice] = useState<{ id: number; attempt: number; joined: boolean }>();
  const [showVoice, setShowVoice] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [inputError, setInputError] = useState("");
  const [voiceRoster, setVoiceRoster] = useState<VoiceRoster>({});
  const [speakers, setSpeakers] = useState(() => new Map<string, number>());
  const [settings, setSettings] = useState(readVoiceSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const voiceAttempt = useRef(0);
  const lastTouchJoin = useRef(-Infinity);
  const lastTap = useRef<{ id: number; time: number }>();
  const [collapsedGroups, setCollapsedGroups] = useState<number[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [modal, setModal] = useState<Modal>();
  const [editMenu, setEditMenu] = useState<{ modal: Modal; x: number; y: number }>();
  const menuTrigger = useRef<HTMLElement>();
  const menuAction = useRef<HTMLButtonElement>(null);
  const drawerButton = useRef<HTMLButtonElement>(null);
  const drawerClose = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (drawerOpen) drawerClose.current?.focus();
  }, [drawerOpen]);
  useEffect(() => { if (editMenu) menuAction.current?.focus(); }, [editMenu]);
  useEffect(() => {
    let active = true;
    void listAllCommunities().then((items) => {
      if (active) setCommunities(items);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const data = directory.data;
  useCommunityPresence(data ? communityId : undefined);
  const voiceIds = data?.items.filter(({ type, status }) => type === "VOICE" && status === "OPEN").map(({ id }) => id).join(",");
  useEffect(() => {
    setVoiceRoster({});
    if (!voiceIds) return;
    const stop = new AbortController();
    subscribeVoiceRoster(communityId, voiceIds.split(",").map(Number), stop.signal, setVoiceRoster);
    return () => stop.abort();
  }, [communityId, voiceIds]);
  const textChannels = data?.items.filter(({ type }) => type === "TEXT") ?? [];
  const selectedText = textChannels.find(({ id }) => id === selectedId) ?? textChannels.find(({ status }) => status === "OPEN") ?? textChannels[0];
  const voiceChannel = data?.items.find(({ id, status, type }) => id === voice?.id && status === "OPEN" && type === "VOICE");
  const voiceJoined = Boolean(voice?.joined && voiceChannel);
  const speakingUsers = new Set(speakers.values());
  const voiceVisible = showVoice && Boolean(voiceChannel && voice?.joined);
  const selected = voiceVisible ? voiceChannel : selectedText;
  const selectedGroup = data?.groups.find(({ id }) => id === selected?.groupId);
  const currentCommunity = data?.community ?? communities.find(({ id }) => id === communityId);
  const railCommunities = currentCommunity && !communities.some(({ id }) => id === communityId)
    ? [currentCommunity, ...communities] : communities;

  function closeDrawer() {
    setDrawerOpen(false);
    drawerButton.current?.focus();
  }

  function leaveVoice() {
    voiceAttempt.current++;
    setVoice(undefined);
    setInputError("");
    setSpeakers(new Map());
    setShowVoice(false);
  }

  function joinVoice(channel: T) {
    if (channel.type !== "VOICE" || channel.status !== "OPEN" || voice?.id === channel.id) return;
    setVoice({ id: channel.id, attempt: ++voiceAttempt.current, joined: false });
    setSpeakers(new Map());
    setVoiceError("");
    setInputError("");
    setShowVoice(false);
  }

  function select(channel: T, keyboard: boolean) {
    if (channel.type === "VOICE") {
      if (voice?.id !== channel.id || !voice.joined) {
        if (keyboard) joinVoice(channel);
        return;
      }
      setShowVoice(true);
    } else {
      setSelectedId(channel.id);
      setShowVoice(false);
    }
    if (drawerOpen) closeDrawer();
  }

  function openEditMenu(target: Modal, x: number, y: number) {
    if (!data?.canManage) return;
    menuTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    setEditMenu({ modal: target, x: Math.max(8, Math.min(x, window.innerWidth - 160)),
      y: Math.max(8, Math.min(y, window.innerHeight - 56)) });
  }

  function closeEditMenu() {
    setEditMenu(undefined);
    menuTrigger.current?.focus();
  }

  function changeVoiceSettings(changes: Partial<VoiceSettings>) {
    const next = { ...settings, ...changes };
    setSettings(next);
    saveVoiceSettings(next);
  }

  return <CommunitySurface id={data ? communityId : undefined}><main className="channel-workspace" data-drawer-open={drawerOpen}
    onKeyDown={(event) => {
      if (event.key !== "Escape" || modal || settingsOpen) return;
      if (editMenu) closeEditMenu();
      else if (drawerOpen) closeDrawer();
    }}>
    <nav className="community-rail" aria-label="频道社区">
      <button className="icon-button channel-home" type="button" title="返回社区首页" aria-label="返回社区首页"
        onClick={() => void Taro.reLaunch({ url: `${HOME_PATH}?communityId=${communityId}` })}><House size={21} /></button>
      {railCommunities.map(({ id, name }) => <button className="community-shortcut" type="button" key={id}
        title={name} aria-label={name} aria-current={id === communityId}
        onClick={() => {
          if (id !== communityId) void Taro.redirectTo({ url: `/pages/channels/index?communityId=${id}` });
        }}><CommunityIcon id={id} name={name} size={19} /></button>)}
    </nav>
    <aside className="channel-sidebar" id="channel-sidebar">
      <header className="channel-sidebar__header">
        <h1>{currentCommunity?.name ?? "社区频道"}</h1>
        {data?.canManage ? <button type="button" className="icon-button" title="新建分组" aria-label="新建分组"
          onClick={() => setModal({ mode: "group" })}><FolderPlus size={19} /></button> : null}
        <button type="button" ref={drawerClose} className="icon-button channel-drawer-toggle" aria-label="收起频道列表" onClick={closeDrawer}><X size={18} /></button>
      </header>
      <nav className="channel-directory" aria-label="社区频道">
        {data?.groups.map((group) => {
          const expanded = !collapsedGroups.includes(group.id);
          const listId = `channel-group-${group.id}`;
          return <section key={group.id} aria-labelledby={`${listId}-name`}>
            <div className="channel-group-heading" onContextMenu={data.canManage ? (event) => {
              event.preventDefault();
              openEditMenu({ mode: "group", group }, event.clientX, event.clientY);
            } : undefined}>
              <button type="button" id={`${listId}-name`} aria-expanded={expanded} aria-controls={listId}
                onClick={() => setCollapsedGroups((groups) => expanded ? [...groups, group.id] : groups.filter((id) => id !== group.id))}>
                <ChevronDown size={15} aria-hidden="true" /><span>{group.name}</span>
              </button>
              {data.canManage ? <button type="button" className="icon-button channel-group-add" title="新建频道"
                aria-label={`在${group.name}新建频道`} onClick={() => setModal({ mode: "create", group })}><Plus size={17} /></button> : null}
              {data.canManage ? <button type="button" className="icon-button channel-entry-options" aria-label={`${group.name}分组操作`}
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  openEditMenu({ mode: "group", group }, rect.left, rect.bottom);
                }}><MoreHorizontal size={17} /></button> : null}
            </div>
            <ul className="channel-list" id={listId} hidden={!expanded}>
              {data.items.filter(({ groupId }) => groupId === group.id).map((channel) => <li key={channel.id}
                onContextMenu={data.canManage ? (event) => {
                  event.preventDefault();
                  openEditMenu({ mode: "edit", group, channel }, event.clientX, event.clientY);
                } : undefined}>
                <div className="channel-list__row">
                <button type="button" className="channel-entry" aria-current={channel.id === selected?.id}
                  disabled={channel.type === "VOICE" && channel.status === "CLOSED"}
                  title={channel.type === "VOICE" && channel.id !== voice?.id && channel.status === "OPEN" ? "双击加入语音" : undefined}
                  onClick={(event) => select(channel, event.detail === 0)}
                  onDoubleClick={channel.type === "VOICE" ? (event) => {
                    // 触屏连续轻点后，部分浏览器还会合成 dblclick。
                    if (event.timeStamp - lastTouchJoin.current > 450) joinVoice(channel);
                  } : undefined}
                  onPointerUp={channel.type === "VOICE" ? (event) => {
                    if (event.pointerType !== "touch") return;
                    const previous = lastTap.current;
                    if (previous?.id === channel.id && event.timeStamp - previous.time < 450) {
                      lastTouchJoin.current = event.timeStamp;
                      lastTap.current = undefined;
                      joinVoice(channel);
                    } else lastTap.current = { id: channel.id, time: event.timeStamp };
                  } : undefined}>
                  <ChannelIcon type={channel.type} /><span>{channel.name}</span>
                  {channel.status === "CLOSED" ? <small>已关闭</small> : voice?.id === channel.id && voice.joined
                    ? <small className="channel-entry__voice" aria-hidden="true">已加入</small>
                    : channel.type === "VOICE" ? <small className="channel-entry__hint" aria-hidden="true">双击加入</small> : null}
                </button>
                {data.canManage ? <button className="icon-button channel-entry-options" type="button"
                  aria-label={`${channel.name}频道操作`} onClick={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    openEditMenu({ mode: "edit", group, channel }, rect.left, rect.bottom);
                  }}><MoreHorizontal size={17} /></button> : null}
                </div>
                {channel.type === "VOICE" && channel.status === "OPEN" && voiceRoster[channel.id]?.length ?
                  <ul className="channel-voice-roster" aria-label={`${channel.name}的在线用户`}>
                    {voiceRoster[channel.id].map(({ user, muted }) => {
                      const speaking = voiceJoined && voice?.id === channel.id && speakingUsers.has(user.id);
                      return <li key={user.id} data-speaking={speaking || undefined}>
                        <Avatar size="small" name={user.displayName} src={user.avatarUrl} fileId={user.avatarFileId} />
                        <span className="channel-voice-roster__name">{user.displayName}</span>
                        {muted && !speaking ? <MicOff className="channel-voice-roster__muted" size={13} aria-label="麦克风关闭" /> : null}
                      </li>;
                    })}
                  </ul> : null}
              </li>)}
            </ul>
          </section>;
        })}
      </nav>
      {drawerOpen && voiceError ? <p className="channel-voice-feedback form-error" role="alert">{voiceError}</p> : null}
      <footer className="channel-voice-footer" data-joined={voiceJoined}>
        <div><strong>{voiceChannel?.name ?? "语音"}</strong>
          <p role="status">{voiceJoined ? "已加入语音" : voiceChannel ? "正在加入语音" : "未加入语音"}</p></div>
        <div className="channel-voice-footer__actions">
          <button type="button" className="icon-button" aria-label="语音设置" title="语音设置"
            aria-haspopup="dialog" onClick={() => setSettingsOpen(true)}><Settings size={19} /></button>
          {voiceChannel && !voiceJoined ? <button type="button" className="icon-button" aria-label="取消加入语音"
            title="取消加入语音" onClick={leaveVoice}><X size={19} /></button> : null}
          <button type="button" className="icon-button channel-voice-exit" aria-label="退出语音" title="退出语音"
            disabled={!voiceJoined} onClick={leaveVoice}><PhoneOff size={19} /></button>
        </div>
      </footer>
    </aside>
    {drawerOpen ? <button className="channel-drawer-scrim" type="button" aria-label="关闭频道列表" tabIndex={-1} onClick={closeDrawer} /> : null}
    <div className="channel-pane">
      <header className="channel-toolbar">
        <button type="button" ref={drawerButton} className="icon-button channel-drawer-toggle" aria-label="展开频道列表"
          aria-expanded={drawerOpen} aria-controls="channel-sidebar" onClick={() => setDrawerOpen(true)}><Menu size={20} /></button>
        {selected ? <ChannelIcon type={selected.type} /> : null}
        <h2>{selected?.name ?? "社区频道"}</h2>
        {selected?.description ? <p>{selected.description}</p> : null}
        {data?.canManage && selected && selectedGroup ? <button type="button" className="icon-button channel-toolbar__edit" title="编辑频道"
          aria-label="编辑频道" onClick={() => setModal({ mode: "edit", channel: selected, group: selectedGroup })}><Pencil size={18} /></button> : null}
      </header>
      {!drawerOpen && voiceError ? <p className="channel-voice-feedback form-error" role="alert">{voiceError}</p> : null}
      <div className="channel-text-pane" hidden={voiceVisible}>
      {directory.loading ? <PageState kind="loading" message="正在读取频道" /> : directory.error
        ? <PageState kind="error" title="无法读取社区频道" message={directory.error} retry={directory.retry} />
        : selectedText && data && selectedText.status === "OPEN" ? renderRoom(selectedText, data.canManage)
          : <PageState kind="empty" title={selectedText ? "频道已关闭" : "双击列表里的语音频道加入"} />}
      </div>
      {voice && voiceChannel && data ? <div key={voice.attempt} className="channel-voice-pane" hidden={!voiceVisible}>
        {renderVoice(voiceChannel, data.canManage, {
          settings,
          onInputError: setInputError,
          onJoined: () => setVoice((current) => current?.attempt === voice.attempt ? { ...current, joined: true } : current),
          onSpeaking: (peerId, userId, speaking) => {
            if (voiceAttempt.current !== voice.attempt) return;
            setSpeakers((current) => {
              if (speaking ? current.get(peerId) === userId : !current.has(peerId)) return current;
              const next = new Map(current);
              if (speaking) next.set(peerId, userId);
              else next.delete(peerId);
              return next;
            });
          },
          onDisconnected: (message) => {
            if (voiceAttempt.current !== voice.attempt) return;
            leaveVoice();
            setVoiceError(message);
          },
        })}
      </div> : null}
    </div>
    {editMenu ? <>
      <button type="button" className="channel-menu-dismiss" tabIndex={-1} aria-label="关闭频道操作" onClick={closeEditMenu} />
      <div className="channel-edit-menu" style={{ left: editMenu.x, top: editMenu.y }}>
        <button ref={menuAction} type="button" onClick={() => { closeEditMenu(); setModal(editMenu.modal); }}>
          <Pencil size={16} aria-hidden="true" />{editMenu.modal.mode === "group" ? "编辑分组" : "编辑频道信息"}
        </button>
      </div>
    </> : null}
    {settingsOpen ? <VoiceSettingsDialog error={inputError || voiceError} settings={settings} change={changeVoiceSettings} close={() => setSettingsOpen(false)} /> : null}
    {modal ? <ChannelModal modal={modal} dismiss={() => setModal(undefined)} save={async ({ name, description, memberOnly, type, status }) => {
      if (modal.mode === "group") {
        const group = modal.group
          ? await api.updateGroup(communityId, modal.group.id, { name })
          : await api.createGroup(communityId, { name });
        directory.setData((current) => current && { ...current, groups: modal.group
          ? current.groups.map((item) => item.id === group.id ? group : item) : [...current.groups, group] });
      } else {
        const settings = { name, description, memberOnly };
        const channel = modal.mode === "create"
          ? await api.create(communityId, { ...settings, groupId: modal.group.id, type })
          : await api.update(communityId, modal.channel.id, { ...settings, status });
        directory.setData((current) => current && {
          ...current,
          items: modal.mode === "create" ? [...current.items, channel] : current.items.map((item) => item.id === channel.id ? channel : item),
        });
        if (channel.type === "TEXT" && modal.mode === "create") {
          setSelectedId(channel.id);
          setShowVoice(false);
        } else if (channel.id === voice?.id && channel.status === "CLOSED") leaveVoice();
        setCollapsedGroups((groups) => groups.filter((id) => id !== modal.group.id));
      }
      setModal(undefined);
    }} /> : null}
  </main></CommunitySurface>;
}

type FormValues = UpdateChannelInput & { type: ChannelType };

function ChannelModal({ modal, dismiss, save }: {
  modal: Modal; dismiss: () => void; save: (values: FormValues) => Promise<void>;
}) {
  const channel = modal.mode === "edit" ? modal.channel : undefined;
  const group = modal.mode === "group" ? modal.group : undefined;
  const [status, setStatus] = useState(channel?.status ?? "OPEN");
  const heading = modal.mode === "group" ? group ? "编辑分组" : "新建分组" : channel ? "编辑频道" : "创建频道";
  const buttonLabel = modal.mode === "group" ? group ? "保存分组" : "创建分组" : channel ? "保存频道" : "创建频道";
  const dialog = useRef<HTMLDialogElement>(null);
  const write = useAdminWrite();
  useEffect(() => {
    const element = dialog.current!;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    element.showModal();
    element.querySelector<HTMLInputElement>("input[name=name]")?.focus();
    return () => { element.close(); trigger?.focus(); };
  }, []);
  return <dialog className="channel-modal" ref={dialog} aria-labelledby="channel-modal-title"
    onCancel={(event) => { event.preventDefault(); if (!write.pending) dismiss(); }}
    onClick={(event) => { if (event.target === dialog.current && !write.pending) dismiss(); }}>
    <form onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const name = String(fields.get("name") ?? "").trim();
      const description = String(fields.get("description") ?? "").trim();
      void write.run(async () => {
        if (!name) throw new Error(modal.mode === "group" ? "请填写分组名称" : "请填写频道名称");
        if (channel?.status === "OPEN" && status === "CLOSED" && !window.confirm("关闭后将结束实时连接，保留历史消息。确定关闭频道？")) return false;
        await save({ name, description, status, memberOnly: true,
          type: fields.get("type") === "VOICE" ? "VOICE" : "TEXT" });
      });
    }}>
      <header className="channel-modal__header">
        <div><h2 id="channel-modal-title">{heading}</h2>{modal.mode !== "group" ? <p>分组：{modal.group.name}</p> : null}</div>
        <button className="icon-button" type="button" aria-label="关闭弹窗" disabled={write.pending} onClick={dismiss}><X size={19} /></button>
      </header>
      <fieldset className="channel-modal__fields" disabled={write.pending}>
        {modal.mode !== "group" ? <fieldset className="channel-type-picker" disabled={Boolean(channel)}>
          <legend>频道类型</legend>
          {(["TEXT", "VOICE"] as const).map((type) => <label key={type}>
            <input type="radio" name="type" value={type} defaultChecked={(channel?.type ?? "TEXT") === type} />
            <ChannelIcon type={type} />{type === "TEXT" ? "文字频道" : "语音频道"}
          </label>)}
        </fieldset> : null}
        <label className="management-field">{modal.mode === "group" ? "分组名称" : "频道名称"}
          <input className="text-input" name="name" required maxLength={40} defaultValue={channel?.name ?? group?.name} />
        </label>
        {modal.mode !== "group" ? <>
          <label className="management-field">频道简介<textarea className="text-input" name="description" rows={2} maxLength={255} defaultValue={channel?.description} /></label>
          {channel ? <label className="management-field">频道状态
            <DropdownSelect label="频道状态" value={status} disabled={write.pending}
              options={[{ value: "OPEN", label: "开放" }, { value: "CLOSED", label: "关闭" }]}
              onChange={setStatus} />
          </label> : null}
        </> : null}
        {write.error ? <p className="form-error" role="alert">{write.error}</p> : null}
      </fieldset>
      <footer className="channel-modal__actions">
        <button type="button" className="secondary-button" disabled={write.pending} onClick={dismiss}>取消</button>
        <button type="submit" className="primary-button" disabled={write.pending}>{write.pending ? "正在保存" : buttonLabel}</button>
      </footer>
    </form>
  </dialog>;
}
