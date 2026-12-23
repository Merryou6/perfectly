import { DropdownSelect } from "@/components/DropdownSelect";
import { useState } from "react";
import type { CustomField, Leaderboard, LeaderboardInput } from "@perfectly/contracts";
import { AdminForm, AdminRead, AdminTabs, useAdminRead, useAdminWrite } from "@/components/management/AdminUi";
import { customizationApi } from "@/services/customization";
import { communityAdminApi } from "@/services/management";
import { confirmAction } from "@/services/navigation";
import { ThemeSettings } from "./ThemeSettings";
import { FieldDefinitionForm, periods, ProfileValues } from "./FieldForms";

const tabs = [
  { id: "fields", label: "字段定义" }, { id: "values", label: "成员字段值" },
  { id: "card", label: "资料卡片设置" }, { id: "boards", label: "排行榜设置" },
  { id: "theme", label: "社区主题" },
] as const;
const visibleTabs = tabs.filter(({ id }) => !__MOCK_MODE__ || id !== "theme");

export function CustomizationAdmin({ id }: { id: number }) {
  const [tab, setTab] = useState<(typeof tabs)[number]["id"]>("fields");
  const state = useAdminRead((signal) => customizationApi.management(id, signal), [id]);
  return <AdminRead result={state}>{({ fields, fieldIds, boards }) => <>
    <AdminTabs selected={tab} tabs={visibleTabs} onSelect={setTab} />
    <section className="management-panel" aria-label={tabs.find((item) => item.id === tab)?.label}>
      {tab === "fields" ? <FieldDefinitions id={id} fields={fields} refresh={state.retry} /> : null}
      {tab === "values" ? <MemberValues id={id} /> : null}
      {tab === "card" ? <CardSettings id={id} fields={fields} initial={fieldIds} /> : null}
      {tab === "theme" ? <ThemeSettings id={id} /> : null}
      {tab === "boards" ? <BoardSettings id={id} fields={fields} boards={boards} refresh={state.retry} /> : null}
    </section>
  </>}</AdminRead>;
}

function FieldDefinitions({ id, fields, refresh }: { id: number; fields: CustomField[]; refresh: () => void }) {
  const [editor, setEditor] = useState<CustomField | "NEW">();
  const write = useAdminWrite();
  return <>
    <button type="button" className="primary-button" onClick={() => setEditor("NEW")}>新增自定义字段</button>
    {editor ? <FieldDefinitionForm key={typeof editor === "string" ? editor : editor.id} field={editor === "NEW" ? undefined : editor}
      cancel={() => setEditor(undefined)} save={async (input) => {
        if (editor === "NEW") await customizationApi.createField(id, input);
        else await customizationApi.updateField(id, editor.id, input);
        setEditor(undefined);
        refresh();
      }} /> : null}
    {write.error ? <p className="form-error" role="alert">{write.error}</p> : null}
    <ul className="management-list">{fields.map((field) => <li key={field.id}>
      <strong>{field.name}</strong> <span>{field.key} · {field.active ? "已启用" : "已停用"}</span>
      <div className="management-actions">
        <button type="button" className="secondary-button" onClick={() => setEditor(field)}>编辑 {field.name}</button>
        <button type="button" className="secondary-button" disabled={write.pending} onClick={() => void write.run(async () => {
          if (field.active && !await confirmAction({ title: "停用字段", content: "资料卡片和排行榜将停止展示该字段，历史值会保留。", confirmText: "停用" })) return false;
          await customizationApi.updateField(id, field.id, { active: !field.active });
          refresh();
        })}>{field.active ? "停用" : "启用"} {field.name}</button>
      </div>
    </li>)}</ul>
  </>;
}

function MemberValues({ id }: { id: number }) {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<number>();
  const members = useAdminRead((signal) => communityAdminApi.members(id, { keyword: query, pageSize: 20 }, signal), [id, query]);
  return <>
    <form className="management-actions" onSubmit={(event) => { event.preventDefault(); setSelected(undefined); setQuery(text.trim()); }}>
      <input className="text-input" aria-label="成员用户名" value={text} onChange={(event) => setText(event.target.value)} />
      <button className="secondary-button" type="submit">查找成员</button>
    </form>
    <AdminRead result={members}>{({ items }) => <label className="management-field">选择成员
      <DropdownSelect
        label="选择成员"
        value={selected ?? ""}
        options={[
          { value: "", label: "请选择成员" },
          ...(items.filter(({ status }) => status === "APPROVED").map(({ user }) => ({ value: user.id, label: `${user.displayName} @${user.username}` }))),
        ]}
        onChange={(nextValue) => setSelected(Number(nextValue) || undefined)}
      />
    </label>}</AdminRead>
    {selected ? <ProfileValues key={selected} id={id} target={selected} /> : null}
  </>;
}

function CardSettings({ id, fields, initial }: { id: number; fields: CustomField[]; initial: number[] }) {
  const choices = fields.filter(({ active, visibility }) => active && visibility !== "PRIVATE");
  const [ids, setIds] = useState(initial.filter((item) => choices.some(({ id }) => id === item)));
  const replace = (index: number, direction: -1 | 1) => {
    const next = [...ids];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    setIds(next);
  };
  return <AdminForm label="保存资料卡片设置" save={async () => {
    if (!__MOCK_MODE__ && ids.length > 20) throw new Error("显式选择最多 20 个公开字段");
    await customizationApi.saveProfileCard(id, ids);
  }}>
    {choices.map((field) => <label key={field.id}>
      <input type="checkbox" disabled={!__MOCK_MODE__ && ids.length >= 20 && !ids.includes(field.id)} checked={ids.includes(field.id)} onChange={(event) =>
        setIds(event.target.checked ? [...ids, field.id] : ids.filter((id) => id !== field.id))} /> {field.name}
    </label>)}
    {ids.length ? <ol aria-label="字段展示顺序">{ids.map((fieldId, index) => {
      const name = choices.find(({ id }) => id === fieldId)?.name;
      return <li key={fieldId}>{name}
        <button type="button" className="text-button" disabled={!index} onClick={() => replace(index, -1)}>上移 {name}</button>
        <button type="button" className="text-button" disabled={index === ids.length - 1} onClick={() => replace(index, 1)}>下移 {name}</button>
      </li>;
    })}</ol> : null}
  </AdminForm>;
}

function BoardSettings({ id, fields, boards, refresh }: { id: number; fields: CustomField[]; boards: Leaderboard[]; refresh: () => void }) {
  const [editor, setEditor] = useState<Leaderboard | "NEW">();
  const write = useAdminWrite();
  const choices = fields.filter((field) => field.active && field.visibility === "PUBLIC" && field.type === "NUMBER");
  return <>
    <button type="button" className="primary-button" disabled={!choices.length} onClick={() => setEditor("NEW")}>新增排行榜</button>
    {!choices.length ? <p role="status">需先启用一个公开数值字段</p> : null}
    {editor ? <BoardForm key={typeof editor === "string" ? editor : editor.id} choices={choices} board={editor === "NEW" ? undefined : editor}
      cancel={() => setEditor(undefined)} save={async (data) => {
        if (editor === "NEW") await customizationApi.createLeaderboard(id, data);
        else await customizationApi.updateLeaderboard(id, editor.id, data);
        setEditor(undefined);
        refresh();
      }} /> : null}
    {write.error ? <p className="form-error" role="alert">{write.error}</p> : null}
    <ul className="management-list">{boards.map((board) => <li key={board.id}>
      <strong>{board.name}</strong> · {board.active && choices.some(({ id }) => id === board.fieldId) ? board.public === false ? "仅成员可见" : "公开" : "未展示"}
      <div className="management-actions">
        <button type="button" className="secondary-button" onClick={() => setEditor(board)}>编辑 {board.name}</button>
        <button type="button" className="secondary-button" disabled={write.pending} onClick={() => void write.run(async () => {
          await customizationApi.updateLeaderboard(id, board.id, { active: !board.active });
          refresh();
        })}>{board.active ? "停用" : "启用"} {board.name}</button>
        <button type="button" className="secondary-button" disabled={write.pending} onClick={() => void write.run(async () => {
          if (!await confirmAction({ title: "删除排行榜", content: `确定删除「${board.name}」？`, confirmText: "删除" })) return false;
          await customizationApi.deleteLeaderboard(id, board.id);
          refresh();
        })}>删除 {board.name}</button>
      </div>
    </li>)}</ul>
  </>;
}

function BoardForm({ choices, board, save, cancel }: {
  choices: CustomField[]; board?: Leaderboard; save: (data: LeaderboardInput) => Promise<void>; cancel: () => void;
}) {
  const [draft, setDraft] = useState<LeaderboardInput>(board ?? {
    name: "", description: "", fieldId: choices[0]?.id ?? 0, period: "ALL_TIME", sort: "DESC", limit: 10,
  });
  const update = (value: Partial<LeaderboardInput>) => setDraft((current) => ({ ...current, ...value }));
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
