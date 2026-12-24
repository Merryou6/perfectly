import Taro from "@tarojs/taro";
import { DropdownSelect } from "@/components/DropdownSelect";
import { useCallback, useState } from "react";
import type { CustomField, Leaderboard, LeaderboardInput } from "@perfectly/contracts";
import { AdminForm, AdminRead, AdminTabs, confirmDiscard, useAdminRead, useAdminWrite } from "@/components/management/AdminUi";
import { customizationApi } from "@/services/customization";
import { communityAdminApi } from "@/services/management";
import { confirmAction } from "@/services/navigation";
import { ThemeSettings } from "./ThemeSettings";
import { FieldDefinitionForm, periods, ProfileValues, visibility } from "./FieldForms";

const memberTabs = [
  { id: "fields", label: "字段定义" }, { id: "values", label: "成员字段值" },
] as const;
const tabs = [
  ...memberTabs, { id: "boards", label: "排行榜设置" },
  { id: "theme", label: "社区主题" },
] as const;
const visibleTabs = tabs.filter(({ id }) => !__MOCK_MODE__ || id !== "theme");

type MemberView = "fields" | "values" | "boards";
export type BoardDraft = { board?: Leaderboard; initial: LeaderboardInput; value: LeaderboardInput; changed: boolean };
type BoardState = { boardDraft?: BoardDraft; setBoardDraft: (value?: BoardDraft) => void };

export function CustomizationAdmin({ id, view, onSelect, username, onBack, onDirty, boardDraft, setBoardDraft }: Partial<BoardState> & {
  onDirty?: (dirty: boolean) => void;
  onBack?: () => void;
  id: number; view?: MemberView; onSelect?: (tab: MemberView) => void; username?: string;
}) {
  const [local, setTab] = useState<(typeof tabs)[number]["id"]>("fields");
  const [localBoard, setLocalBoard] = useState<BoardDraft>();
  const [dirty, setDirty] = useState(false);
  const changed = useCallback((value: boolean) => { setDirty(value); onDirty?.(value); }, [onDirty]);
  const tab = view ?? local;
  const state = useAdminRead((signal) => customizationApi.management(id, signal), [id]);
  return <AdminRead result={state}>{({ fields, boards }) => <>
    {view ? view !== "boards" && <AdminTabs selected={view} tabs={memberTabs} onSelect={next => onSelect?.(next)} />
      : <AdminTabs selected={tab} tabs={visibleTabs} onSelect={async next => { if (!dirty || await confirmDiscard()) { setDirty(false); setTab(next); } }} />}
    <section className="management-panel" aria-label={tabs.find((item) => item.id === tab)?.label}>
      {tab === "fields" && boardDraft && <div className="admin-resume">
        <span>正在编辑榜单 · {boardDraft.value.name || "新排行榜"}</span>
        <button type="button" className="text-button" onClick={() => onSelect?.("boards")}>返回编辑榜单</button>
      </div>}
      {tab === "fields" ? <FieldDefinitions id={id} fields={fields} dirty={dirty} onDirty={changed} refresh={state.retry} /> : null}
      {onBack && <button className="text-button" onClick={onBack}>返回成员管理</button>}
      {tab === "values" ? <MemberValues id={id} username={username} dirty={dirty} onDirty={changed} /> : null}
      {tab === "theme" ? <ThemeSettings id={id} /> : null}
      {view === "boards" && <div className="management-actions board-links">
        <button className="text-button" onClick={() => onSelect?.("fields")}>管理排名字段</button>
        <button className="text-button" onClick={() => void Taro.navigateTo({ url: `/pages/customization/index?communityId=${id}` })}>查看社区排行榜</button>
      </div>}
      {tab === "boards" ? <BoardSettings boardDraft={boardDraft ?? localBoard} setBoardDraft={setBoardDraft ?? setLocalBoard} id={id} fields={fields} boards={boards} refresh={state.retry} /> : null}
    </section>
  </>}</AdminRead>;
}

type EditState = { dirty: boolean; onDirty: (value: boolean) => void };

function FieldDefinitions({ id, fields, refresh, dirty, onDirty }: EditState & { id: number; fields: CustomField[]; refresh: () => void }) {
  const [editor, setEditor] = useState<CustomField | "NEW">();
  const close = async () => {
    if (dirty && !await confirmDiscard()) return;
    setEditor(undefined);
    onDirty(false);
  };
  const write = useAdminWrite();
  return <>
    {!editor && <button type="button" className="primary-button" onClick={() => setEditor("NEW")}>新增自定义字段</button>}
    {editor && <div className="admin-editor-heading"><h3>{editor === "NEW" ? "新增自定义字段" : "编辑字段 · " + editor.name}</h3>
      <button className="text-button" onClick={close}>返回字段列表</button></div>}
    {editor ? <FieldDefinitionForm key={typeof editor === "string" ? editor : editor.id} field={editor === "NEW" ? undefined : editor}
      onDirty={onDirty} cancel={close} save={async (input) => {
        if (editor === "NEW") await customizationApi.createField(id, input);
        else await customizationApi.updateField(id, editor.id, input);
        onDirty(false);
        setEditor(undefined);
        refresh();
      }} /> : null}
    {write.error ? <p className="form-error" role="alert">{write.error}</p> : null}
    {!editor && !fields.length && <p role="status">还没有字段。可先添加一个用于成员资料卡或排行榜的字段。</p>}
    {!editor && <ul className="management-list">{fields.map((field) => <li key={field.id}>
      <div><strong>{field.name}</strong><small>{visibility[field.visibility]} · {field.key} · {field.active ? "已启用" : "已停用"}</small></div>
      <div className="management-actions">
        <button type="button" className="secondary-button" aria-label={"编辑 " + field.name} onClick={() => setEditor(field)}>编辑</button>
        <button type="button" className="secondary-button" aria-label={(field.active ? "停用 " : "启用 ") + field.name} disabled={write.pending} onClick={() => void write.run(async () => {
          if (field.active && !await confirmAction({ title: "停用字段", content: "资料卡片和排行榜将停止展示该字段，历史值会保留。", confirmText: "停用" })) return false;
          await customizationApi.updateField(id, field.id, { active: !field.active });
          refresh();
        })}>{field.active ? "停用" : "启用"}</button>
      </div>
    </li>)}</ul>}
  </>;
}

function MemberValues({ id, username = "", dirty, onDirty }: EditState & { id: number; username?: string }) {
  const [picking, setPicking] = useState(!username);
  const [text, setText] = useState(username);
  const [query, setQuery] = useState(username);
  const [selected, setSelected] = useState<number | null>();
  const members = useAdminRead((signal) => communityAdminApi.members(id, { keyword: query, pageSize: 20 }, signal), [id, query]);
  const target = selected !== undefined ? selected : (query === username && username ? members.data?.items.find(item => item.user.username === username && item.status === "APPROVED")?.user.id : undefined);
  const person = members.data?.items.find(item => item.user.id === target)?.user;
  const switchMember = async (next: () => void) => {
    if (dirty && !await confirmDiscard()) return;
    onDirty(false);
    next();
  };
  return <>
    {person && <div className="admin-editor-heading">
      <h3>{person.displayName} · @{person.username}</h3>
      <button className="text-button" aria-expanded={picking} onClick={() => setPicking(!picking)}>{picking ? "收起查找" : "切换成员"}</button>
    </div>}
    {(picking || !person) && <div className="member-picker">
    <form className="management-actions admin-search" onSubmit={(event) => {
      event.preventDefault();
      void switchMember(() => { setSelected(null); setQuery(text.trim()); });
    }}>
      <label className="management-field">成员用户名<input className="text-input" value={text} onChange={(event) => setText(event.target.value)} /></label>
      <button className="secondary-button" type="submit">查找成员</button>
    </form>
    <AdminRead result={members}>{({ items }) => <label className="management-field">选择成员
      <DropdownSelect
        label="选择成员"
        value={target ?? ""}
        options={[
          { value: "", label: "请选择成员" },
          ...(items.filter(({ status }) => status === "APPROVED").map(({ user }) => ({ value: user.id, label: `${user.displayName} @${user.username}` }))),
        ]}
        onChange={nextValue => {
          if (Number(nextValue) !== target) void switchMember(() => { setSelected(Number(nextValue) || null); setPicking(!nextValue); });
        }}
      />
    </label>}</AdminRead></div>}
    {target ? <ProfileValues onDirty={onDirty} key={target} id={id} target={target} /> : null}
  </>;
}

function BoardSettings({ id, fields, boards, refresh, boardDraft: editor, setBoardDraft }: BoardState & { id: number; fields: CustomField[]; boards: Leaderboard[]; refresh: () => void }) {
  const open = (board?: Leaderboard) => {
    const initial: LeaderboardInput = board ?? {
      name: "", description: "", fieldId: choices[0]?.id ?? 0, period: "ALL_TIME", sort: "DESC", limit: 10,
    };
    setBoardDraft({ board, initial, value: initial, changed: false });
  };
  const close = async () => { if (!editor?.changed || await confirmDiscard()) setBoardDraft(); };
  const write = useAdminWrite();
  const choices = fields.filter((field) => field.active && field.visibility === "PUBLIC" && field.type === "NUMBER");
  return <>
    {!editor && <button type="button" className="primary-button" disabled={!choices.length} onClick={() => open()}>新增排行榜</button>}
    {!choices.length ? <p role="status">需先启用一个公开数值字段</p> : null}
    {editor && <div className="admin-editor-heading"><h3>{editor.board ? "编辑排行榜 · " + editor.board.name : "新增排行榜"}{editor.changed && <small>未保存</small>}</h3>
      <button className="text-button" onClick={close}>返回榜单列表</button></div>}
    {editor && <BoardForm choices={choices} boardDraft={editor} setBoardDraft={setBoardDraft} cancel={close}
      save={async data => {
        if (editor.board) await customizationApi.updateLeaderboard(id, editor.board.id, data);
        else await customizationApi.createLeaderboard(id, data);
        setBoardDraft();
        refresh();
      }} />}
    {write.error ? <p className="form-error" role="alert">{write.error}</p> : null}
    {!editor && !boards.length && !!choices.length && <p role="status">还没有排行榜。新建时可以选择公开的数值字段作为排名依据。</p>}
    {!editor && <ul className="management-list">{boards.map((board) => <li key={board.id}>
      <div><strong>{board.name}</strong><small>{fields.find(field => field.id === board.fieldId)?.name ?? "未关联字段"} · 前{board.limit}名 · {board.active && choices.some(({ id }) => id === board.fieldId) ? board.public === false ? "仅成员可见" : "公开" : "未展示"}</small></div>
      <div className="management-actions">
        <button type="button" className="secondary-button" aria-label={"编辑 " + board.name} onClick={() => open(board)}>编辑</button>
        <button type="button" className="secondary-button" aria-label={(board.active ? "停用 " : "启用 ") + board.name} disabled={write.pending} onClick={() => void write.run(async () => {
          if (board.active && !await confirmAction({ title: "停用排行榜", content: board.name + "将停止展示，配置会保留。", confirmText: "停用" })) return false;
          await customizationApi.updateLeaderboard(id, board.id, { active: !board.active });
          refresh();
        })}>{board.active ? "停用" : "启用"}</button>
        <button type="button" className="text-button admin-danger" aria-label={"删除 " + board.name} disabled={write.pending} onClick={() => void write.run(async () => {
          if (!await confirmAction({ title: "删除排行榜", content: `确定删除「${board.name}」？`, confirmText: "删除" })) return false;
          await customizationApi.deleteLeaderboard(id, board.id);
          refresh();
        })}>删除</button>
      </div>
    </li>)}</ul>}
  </>;
}

function BoardForm({ choices, boardDraft, setBoardDraft, save, cancel }: Required<BoardState> & {
  choices: CustomField[]; save: (data: LeaderboardInput) => Promise<void>; cancel: () => void;
}) {
  const { value: draft, board, initial } = boardDraft;
  const update = (patch: Partial<LeaderboardInput>) => {
    const value = { ...draft, ...patch };
    setBoardDraft({ board, initial, value, changed: JSON.stringify(value) !== JSON.stringify(initial) });
  };
  const validField = choices.some(({ id }) => id === draft.fieldId);
  return <AdminForm label={board ? "保存排行榜" : "创建排行榜"} save={() => {
    if (!validField) throw new Error("请选择公开数值字段");
    return save(draft);
  }}>
    <label className="management-field">榜单名称<input className="text-input" required maxLength={__MOCK_MODE__ ? 60 : 40} value={draft.name} onChange={(event) => update({ name: event.target.value })} /></label>
    <label className="management-field">榜单说明<input className="text-input" maxLength={200} value={draft.description} onChange={(event) => update({ description: event.target.value })} /></label>
    <label className="management-field">排名字段
      <DropdownSelect
        label="排名字段"
        value={validField ? draft.fieldId : ""}
        required
        options={[
          { value: "", label: "选择公开数值字段", disabled: true },
          ...(choices.map(({ id, name }) => ({ value: id, label: name }))),
        ]}
        onChange={(nextValue) => update({ fieldId: Number(nextValue) })}
      />
    </label>
    {__MOCK_MODE__ ? <label className="management-field">统计周期
      <DropdownSelect
        label="统计周期"
        value={draft.period}
        options={Object.entries(periods).map(([value, label]) => ({ value, label }))}
        onChange={(nextValue) => update({ period: nextValue as LeaderboardInput["period"] })}
      />
    </label> : <p>按当前已填写数值排名，不限时间。</p>}
    {!__MOCK_MODE__ ? <label><input type="checkbox" checked={draft.public !== false} onChange={(event) => update({ public: event.target.checked })} /> 对所有人公开（取消则仅成员可见）</label> : null}
    <label className="management-field">排序方向
      <DropdownSelect
        label="排序方向"
        value={draft.sort}
        options={[{ value: "DESC", label: "从高到低" }, { value: "ASC", label: "从低到高" }]}
        onChange={(nextValue) => update({ sort: nextValue === "ASC" ? "ASC" : "DESC" })}
      />
    </label>
    <label className="management-field">展示人数<input className="text-input" required type="number" min={1} max={100} value={draft.limit} onChange={(event) => update({ limit: Number(event.target.value) })} /></label>
    <button type="button" className="secondary-button" onClick={cancel}>取消</button>
  </AdminForm>;
}
