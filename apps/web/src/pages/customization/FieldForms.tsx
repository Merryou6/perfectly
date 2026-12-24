import { DropdownSelect } from "@/components/DropdownSelect";
import { useEffect, useState } from "react";
import type { CustomField, CustomFieldInput, CustomFieldType, EditableProfileFields, FieldLimits, FieldValue } from "@perfectly/contracts";
import { AdminForm, AdminRead, useAdminRead } from "@/components/management/AdminUi";
import { customizationApi } from "@/services/customization";
import { PollDeadlinePicker } from "@/components/special-posts/PollDeadlinePicker";

export const periods = { ALL_TIME: "不限时间", WEEK: "最近 7 天", MONTH: "最近 30 天" };
const types = { TEXT: "文本", NUMBER: "数值", BOOLEAN: "布尔值", DATE: "日期" };
export const visibility = { PUBLIC: "公开", MEMBERS: "仅社区成员可见", PRIVATE: "私有" };
const fieldEditors = [["self", "用户本人"], ["admin", "管理员"], ["hook", "回调"]] as const;
const raw = (value: FieldValue) => value === null ? "" : String(value);

export function formatFieldValue(value: FieldValue) {
  if (value === null || (typeof value === "string" && !value.trim())) return "暂无";
  return typeof value === "boolean" ? (value ? "是" : "否") : String(value);
}

function parseValue(type: CustomFieldType, value: string): FieldValue {
  if (value === "") return null;
  if (type === "NUMBER") return Number(value);
  if (type === "BOOLEAN") return value === "true";
  return value;
}

function FieldValueInput({ label, field, value, change }: {
  label: string; field: Pick<CustomField, "type" | "limits">; value: string; change: (value: string) => void;
}) {
  const limits = field.limits ?? {};
  return field.type === "DATE" ? <PollDeadlinePicker label={label} title={`选择${label}`} hint="可留空" mode="date"
    value={value} minDate={limits.earliest} maxDate={limits.latest} onChange={change} disabled={false} /> : <label className="management-field">{label}
    {field.type === "BOOLEAN" ? <DropdownSelect
      label={label}
      value={value}
      options={[{ value: "", label: "未填写" }, { value: "true", label: "是" }, { value: "false", label: "否" }]}
      onChange={change}
    /> : <input className="text-input" type={field.type === "NUMBER" ? "number" : "text"}
      step={field.type === "NUMBER" ? "any" : undefined} value={value}
      min={limits.min ?? limits.earliest} max={limits.max ?? limits.latest} maxLength={limits.maxLength}
      onChange={(event) => change(event.target.value)} />}
  </label>;
}

export function ProfileValues({ id, target, onSaved, onDirty }: { onDirty?: (value: boolean) => void; id: number; target: number; onSaved?: () => void }) {
  const data = useAdminRead((signal) => customizationApi.fields(id, target, signal), [id, target]);
  return <AdminRead result={data}>{(profile) => <MemberFieldForm onDirty={onDirty} initial={profile} save={async (updates) => {
    const updated = await customizationApi.saveValues(id, target, updates);
    data.setData(updated);
    onSaved?.();
    return updated;
  }} />}</AdminRead>;
}

function MemberFieldForm({ initial, save, onDirty }: {
  onDirty?: (value: boolean) => void;
  initial: EditableProfileFields;
  save: (updates: Array<{ fieldId: number; value: FieldValue }>) => Promise<EditableProfileFields>;
}) {
  const [draft, setDraft] = useState<Record<number, string>>({});
  const changed = initial.items.some(({ field, value }) => draft[field.id] !== undefined && draft[field.id] !== raw(value));
  useEffect(() => onDirty?.(changed), [changed, onDirty]);
  return initial.items.length ? <AdminForm label="保存字段值" disabled={!changed} save={async () => {
    const updates = initial.items.filter(({ field, canEdit, value }) => canEdit && draft[field.id] !== undefined && draft[field.id] !== raw(value))
      .map(({ field }) => ({ fieldId: field.id, value: parseValue(field.type, draft[field.id]) }));
    if (!updates.length) return false;
    await save(updates);
    setDraft({});
  }}>
    {initial.items.map(({ field, value, canEdit }) => canEdit
      ? <div className="member-value" key={field.id}>
        <small>{visibility[field.visibility]}</small>
        <FieldValueInput label={field.name} field={field} value={draft[field.id] ?? raw(value)}
        change={(next) => setDraft((state) => ({ ...state, [field.id]: next }))} /></div>
      : <p key={field.id}>{field.name} · {formatFieldValue(value)}（{visibility[field.visibility]}，只读）</p>)}
  </AdminForm> : <p role="status">当前没有可用字段</p>;
}

export function FieldDefinitionForm({ field, save, cancel, onDirty }: {
  onDirty?: (value: boolean) => void;
  field?: CustomField; save: (value: CustomFieldInput) => Promise<void>; cancel: () => void;
}) {
  const [draft, setDraft] = useState<CustomFieldInput>(field ?? {
    key: "", name: "", type: "TEXT", defaultValue: null, description: "", visibility: "PUBLIC",
    editPermissions: { self: true, admin: true, hook: false }, required: false, limits: {},
  });
  const [defaultValue, setDefault] = useState(raw(draft.defaultValue));
  const [original] = useState(draft);
  const changed = JSON.stringify(draft) !== JSON.stringify(original) || defaultValue !== raw(original.defaultValue);
  useEffect(() => onDirty?.(changed), [changed, onDirty]);
  const update = (value: Partial<CustomFieldInput>) => setDraft((current) => ({ ...current, ...value }));
  function setLimit(key: keyof FieldLimits, value: string, numeric: boolean) {
    const limits = { ...draft.limits };
    if (!value) delete limits[key];
    else Object.assign(limits, { [key]: numeric ? Number(value) : value });
    update({ limits });
  }
  return <AdminForm label={field ? "保存字段定义" : "创建字段"} save={() => save({ ...draft, defaultValue: parseValue(draft.type, defaultValue) })}>
    <label className="management-field">字段名称<input className="text-input" required maxLength={__MOCK_MODE__ ? 60 : 40} value={draft.name} onChange={(event) => update({ name: event.target.value })} /></label>
    <label className="management-field">字段标识<input className="text-input" required pattern={__MOCK_MODE__ ? "[A-Za-z][A-Za-z0-9_]*" : "[a-z][a-z0-9_]*"} maxLength={40} readOnly={Boolean(field)}
      value={draft.key} onChange={(event) => update({ key: event.target.value })} /></label>
    <label className="management-field">字段类型
      <DropdownSelect
        label="字段类型"
        value={draft.type}
        disabled={Boolean(field)}
        options={Object.entries(types).map(([value, label]) => ({ value, label }))}
        onChange={(nextValue) => {
          update({ type: nextValue as CustomFieldType, limits: {},
            editPermissions: { ...draft.editPermissions, hook: nextValue === "NUMBER" && draft.editPermissions.hook } });
          setDefault("");
      }}
      />
    </label>
    {__MOCK_MODE__ ? <label className="management-field">字段说明<input className="text-input" maxLength={200} value={draft.description} onChange={(event) => update({ description: event.target.value })} /></label> : null}
    <label className="management-field">可见范围
      <DropdownSelect
        label="可见范围"
        value={draft.visibility}
        options={Object.entries(visibility).filter(([value]) => __MOCK_MODE__ || value !== "MEMBERS").map(([value, label]) => ({ value, label }))}
        onChange={(nextValue) => update({ visibility: nextValue as CustomFieldInput["visibility"] })}
      />
    </label>
    <div className="management-field management-wide" role="group" aria-labelledby="field-edit-permissions" aria-describedby="field-edit-permissions-hint">
      <span id="field-edit-permissions">值编辑权限</span>
      <div className="management-checks">
        {fieldEditors.map(([key, label]) => <label key={key}>
          <input type="checkbox" checked={draft.editPermissions[key]} disabled={key === "hook" && draft.type !== "NUMBER"}
            onChange={(event) => update({ editPermissions: { ...draft.editPermissions, [key]: event.target.checked } })} />{label}
        </label>)}
      </div>
      <small id="field-edit-permissions-hint">{draft.type === "NUMBER" ? "用户本人只能编辑自己的值。全部取消后，字段值只读。" : "回调只支持修改数值字段。"}</small>
    </div>
    {__MOCK_MODE__ ? <label><input type="checkbox" checked={draft.required} onChange={(event) => update({ required: event.target.checked })} /> 必填</label> : null}
    {draft.type === "TEXT" ? <label className="management-field">最大字数<input className="text-input" type="number" min={1} max={__MOCK_MODE__ ? 1000 : 500}
      value={draft.limits.maxLength ?? ""} onChange={(event) => setLimit("maxLength", event.target.value, true)} /></label> : null}
    {draft.type === "NUMBER" ? <>
      <label className="management-field">最小值<input className="text-input" type="number" step="any" value={draft.limits.min ?? ""} onChange={(event) => setLimit("min", event.target.value, true)} /></label>
      <label className="management-field">最大值<input className="text-input" type="number" step="any" value={draft.limits.max ?? ""} onChange={(event) => setLimit("max", event.target.value, true)} /></label>
    </> : null}
    {draft.type === "DATE" ? <>
      <PollDeadlinePicker label="最早日期" title="选择最早日期" hint="可留空" mode="date" value={draft.limits.earliest ?? ""}
        onChange={(value) => setLimit("earliest", value, false)} disabled={false} />
      <PollDeadlinePicker label="最晚日期" title="选择最晚日期" hint="可留空" mode="date" value={draft.limits.latest ?? ""}
        onChange={(value) => setLimit("latest", value, false)} disabled={false} />
    </> : null}
    <FieldValueInput label="默认值" field={draft} value={defaultValue} change={setDefault} />
    <button type="button" className="secondary-button" onClick={cancel}>取消</button>
  </AdminForm>;
}
