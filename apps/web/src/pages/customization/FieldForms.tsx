import { useState } from "react";
import type { CustomField, CustomFieldInput, CustomFieldType, EditableProfileFields, FieldLimits, FieldValue } from "@perfectly/contracts";
import { AdminForm, AdminRead, useAdminRead } from "@/components/management/AdminUi";
import { customizationApi } from "@/services/customization";

export const periods = { ALL_TIME: "不限时间", WEEK: "最近 7 天", MONTH: "最近 30 天" };
const types = { TEXT: "文本", NUMBER: "数值", BOOLEAN: "布尔值", DATE: "日期" };
const visibility = { PUBLIC: "公开", MEMBERS: "仅社区成员可见", PRIVATE: "私有" };
const raw = (value: FieldValue) => value === null ? "" : String(value);

export function formatFieldValue(value: FieldValue) {
  if (value === null) return "暂无";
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
  return <label className="management-field">{label}
    {field.type === "BOOLEAN" ? <select className="text-input" value={value} onChange={(event) => change(event.target.value)}>
      <option value="">未填写</option><option value="true">是</option><option value="false">否</option>
    </select> : <input className="text-input" type={field.type === "NUMBER" ? "number" : field.type === "DATE" ? "date" : "text"}
      step={field.type === "NUMBER" ? "any" : undefined} value={value}
      min={limits.min ?? limits.earliest} max={limits.max ?? limits.latest} maxLength={limits.maxLength}
      onChange={(event) => change(event.target.value)} />}
  </label>;
}

export function ProfileValues({ id, target, onSaved }: { id: number; target: number; onSaved?: () => void }) {
  const data = useAdminRead((signal) => customizationApi.fields(id, target, signal), [id, target]);
  return <AdminRead result={data}>{(profile) => <MemberFieldForm initial={profile} save={async (updates) => {
    const updated = await customizationApi.saveValues(id, target, updates);
    data.setData(updated);
    onSaved?.();
    return updated;
  }} />}</AdminRead>;
}

function MemberFieldForm({ initial, save }: {
  initial: EditableProfileFields;
  save: (updates: Array<{ fieldId: number; value: FieldValue }>) => Promise<EditableProfileFields>;
}) {
  const [draft, setDraft] = useState<Record<number, string>>({});
  return initial.items.length ? <AdminForm label="保存字段值" save={async () => {
    const updates = initial.items.filter(({ field, canEdit }) => canEdit && Object.prototype.hasOwnProperty.call(draft, field.id))
      .map(({ field }) => ({ fieldId: field.id, value: parseValue(field.type, draft[field.id]) }));
    if (!updates.length) return false;
    await save(updates);
    setDraft({});
  }}>
    {initial.items.map(({ field, value, canEdit }) => canEdit
      ? <FieldValueInput key={field.id} label={field.name} field={field} value={draft[field.id] ?? raw(value)}
        change={(next) => setDraft((state) => ({ ...state, [field.id]: next }))} />
      : <p key={field.id}>{field.name} · {formatFieldValue(value)}（由管理员编辑）</p>)}
  </AdminForm> : <p role="status">当前没有可用字段</p>;
}

export function FieldDefinitionForm({ field, save, cancel }: {
  field?: CustomField; save: (value: CustomFieldInput) => Promise<void>; cancel: () => void;
}) {
  const [draft, setDraft] = useState<CustomFieldInput>(field ?? {
    key: "", name: "", type: "TEXT", defaultValue: null, description: "", visibility: "PUBLIC", editableBy: "USER", required: false, limits: {},
  });
  const [defaultValue, setDefault] = useState(raw(draft.defaultValue));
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
    <label className="management-field">字段类型<select className="text-input" disabled={Boolean(field)} value={draft.type} onChange={(event) => {
      update({ type: event.target.value as CustomFieldType, limits: {} });
      setDefault("");
    }}>{Object.entries(types).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    {__MOCK_MODE__ ? <label className="management-field">字段说明<input className="text-input" maxLength={200} value={draft.description} onChange={(event) => update({ description: event.target.value })} /></label> : null}
    <label className="management-field">可见范围<select className="text-input" value={draft.visibility} onChange={(event) => update({ visibility: event.target.value as CustomFieldInput["visibility"] })}>
      {Object.entries(visibility).filter(([value]) => __MOCK_MODE__ || value !== "MEMBERS").map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    <label className="management-field">值编辑权限<select className="text-input" value={draft.editableBy} onChange={(event) => update({ editableBy: event.target.value === "ADMIN" ? "ADMIN" : "USER" })}>
      <option value="USER">本人和管理员</option><option value="ADMIN">仅管理员</option>
    </select></label>
    {__MOCK_MODE__ ? <label><input type="checkbox" checked={draft.required} onChange={(event) => update({ required: event.target.checked })} /> 必填</label> : null}
    {draft.type === "TEXT" ? <label className="management-field">最大字数<input className="text-input" type="number" min={1} max={__MOCK_MODE__ ? 1000 : 500}
      value={draft.limits.maxLength ?? ""} onChange={(event) => setLimit("maxLength", event.target.value, true)} /></label> : null}
    {draft.type === "NUMBER" ? <>
      <label className="management-field">最小值<input className="text-input" type="number" step="any" value={draft.limits.min ?? ""} onChange={(event) => setLimit("min", event.target.value, true)} /></label>
      <label className="management-field">最大值<input className="text-input" type="number" step="any" value={draft.limits.max ?? ""} onChange={(event) => setLimit("max", event.target.value, true)} /></label>
    </> : null}
    {draft.type === "DATE" ? <>
      <label className="management-field">最早日期<input className="text-input" type="date" value={draft.limits.earliest ?? ""} onChange={(event) => setLimit("earliest", event.target.value, false)} /></label>
      <label className="management-field">最晚日期<input className="text-input" type="date" value={draft.limits.latest ?? ""} onChange={(event) => setLimit("latest", event.target.value, false)} /></label>
    </> : null}
    <FieldValueInput label="默认值" field={draft} value={defaultValue} change={setDefault} />
    <button type="button" className="secondary-button" onClick={cancel}>取消</button>
  </AdminForm>;
}
