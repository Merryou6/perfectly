import { useState } from "react";
import { useDidHide, useDidShow, useRouter } from "@tarojs/taro";
import type { Channel, ChannelType, UpdateChannelInput } from "@perfectly/contracts";
import { AdminForm, AdminPager, AdminRead, ManagementFrame, useAdminRead } from "@/components/management/AdminUi";
import { PageState } from "@/components/PageState";
import { SessionState } from "@/components/SessionState";
import { channelsApi, channelsAvailable } from "@/services/channels";
import { confirmAction, useSignedInRoute } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";
import { ChannelRoom } from "./ChannelRoom";
import { LiveChannels } from "./LiveChannels";
import "./index.css";

const channelTypes: Record<ChannelType, string> = { TEXT: "文字", VOICE: "语音", MIXED: "混合" };

export default function ChannelsPage() {
  const { params } = useRouter();
  const signedIn = useSignedInRoute("/pages/channels/index", params, !channelsAvailable);
  const token = useAuthStore((state) => state.token);
  const id = Number(params.communityId);
  const [visible, setVisible] = useState(true);
  useDidHide(() => setVisible(false));
  useDidShow(() => setVisible(true));
  return <ManagementFrame title="社区频道">
    {!channelsAvailable ? <PageState kind="error" title="频道服务尚未接入" />
      : !signedIn ? <SessionState allowSwitch /> : !Number.isSafeInteger(id) || id < 1
        ? <PageState kind="error" title="社区不存在" /> : visible ? (__MOCK_MODE__ ? <ChannelDirectory key={`${id}:${token}`} communityId={id} />
          : <LiveChannels key={`${id}:${token}`} communityId={id} />) : null}
  </ManagementFrame>;
}

function ChannelDirectory({ communityId }: { communityId: number }) {
  const [page, setPage] = useState(1);
  const [choice, setChoice] = useState<number>();
  const [editing, setEditing] = useState<Channel | "NEW">();
  const list = useAdminRead((signal) => channelsApi.list(communityId, page, signal), [communityId, page]);
  return <AdminRead result={list}>{(data) => {
    const selected = data.items.find(({ id }) => id === choice) ?? data.items[0];
    return <>
      <div className="channels-layout">
        <nav className="channel-list" aria-label="社区频道">
          {data.items.map((channel) => <button type="button" className="secondary-button" key={channel.id}
            aria-pressed={channel.id === selected?.id} onClick={() => { setChoice(channel.id); setEditing(undefined); }}>
            {channel.name}{channel.status === "CLOSED" ? "（已关闭）" : ""}
            <small>{channelTypes[channel.type]} · {channel.memberOnly ? "社区成员" : "已登录用户"}</small>
          </button>)}
          {data.canManage ? <button type="button" className="secondary-button" onClick={() => setEditing("NEW")}>新建频道</button> : null}
          {data.total > data.pageSize ? <AdminPager result={data} onPage={setPage} /> : null}
        </nav>
        {selected ? <ChannelRoom key={selected.id} initialChannel={selected} onEdit={setEditing} />
          : <p role="status">当前没有可进入的频道</p>}
      </div>
      {editing ? <ChannelForm key={typeof editing === "string" ? editing : editing.id} channel={editing === "NEW" ? undefined : editing}
        onCancel={() => setEditing(undefined)} save={async (input) => {
          const saved = editing === "NEW" ? await channelsApi.create(communityId, input) : await channelsApi.update(editing.id, input);
          setChoice(saved.id);
          setEditing(undefined);
          list.retry();
        }} /> : null}
    </>;
  }}</AdminRead>;
}

function ChannelForm({ channel, save, onCancel }: {
  channel?: Channel; save: (value: UpdateChannelInput) => Promise<void>; onCancel: () => void;
}) {
  const [name, setName] = useState(channel?.name ?? "");
  const [description, setDescription] = useState(channel?.description ?? "");
  const [type, setType] = useState<ChannelType>(channel?.type ?? "TEXT");
  const [memberOnly, setMemberOnly] = useState(channel?.memberOnly ?? true);
  const [status, setStatus] = useState(channel?.status ?? "OPEN");
  return <AdminForm label={channel ? "保存频道" : "创建频道"} save={async () => {
    if (channel?.status === "OPEN" && status === "CLOSED" &&
        !await confirmAction({ title: "关闭频道", content: "关闭后停止接收新消息，语音会话将结束。", confirmText: "关闭" })) return false;
    await save({ name, description, memberOnly, status, type });
  }}>
    <label className="management-field">频道名称<input className="text-input" required maxLength={40} value={name} onChange={(event) => setName(event.target.value)} /></label>
    <label className="management-field">频道简介<textarea className="text-input" maxLength={200} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
    <label className="management-field">频道类型<select className="text-input" value={type} disabled={Boolean(channel)}
      onChange={(event) => setType(event.target.value as ChannelType)}>
      {Object.entries(channelTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    <label className="management-field">准入<select className="text-input" value={String(memberOnly)} onChange={(event) => setMemberOnly(event.target.value === "true")}>
      <option value="true">社区成员</option><option value="false">已登录用户</option>
    </select></label>
    {channel ? <label className="management-field">频道状态<select className="text-input" value={status} onChange={(event) => setStatus(event.target.value === "CLOSED" ? "CLOSED" : "OPEN")}>
      <option value="OPEN">开放</option><option value="CLOSED">关闭</option>
    </select></label> : null}
    <button type="button" className="secondary-button" onClick={onCancel}>取消</button>
  </AdminForm>;
}
