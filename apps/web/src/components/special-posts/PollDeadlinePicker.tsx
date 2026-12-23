import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";
import { fullDate } from "@/utils/date";
import { DropdownSelect } from "../DropdownSelect";

const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
const dayOffsets: Record<string, number | undefined> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
const longDate = new Intl.DateTimeFormat("zh-CN", { dateStyle: "full" });
const twoDigits = (value: string | number) => String(value).padStart(2, "0");

function dateKey(date: Date) {
  return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
}

function shiftDays(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function PollDeadlinePicker({ value, onChange, disabled, label = "截止时间", title = "投票截止时间",
  hint = "本地时间 · 可留空", mode = "datetime", allowClear = true, futureOnly = false, required = false,
  minDate, maxDate, showYearMonth = false }: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  label?: string;
  title?: string;
  hint?: string;
  mode?: "date" | "datetime";
  allowClear?: boolean;
  futureOnly?: boolean;
  required?: boolean;
  minDate?: string;
  maxDate?: string;
  showYearMonth?: boolean;
}) {
  const hintId = useId();
  const dialogId = useId();
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cursorButton = useRef<HTMLButtonElement>(null);
  const focusDay = useRef(false);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(() => shiftDays(new Date(), 0));
  const [day, setDay] = useState(cursor);
  const [hour, setHour] = useState("");
  const [minute, setMinute] = useState("");
  const [error, setError] = useState("");
  const [yearInput, setYearInput] = useState<string>();

  useLayoutEffect(() => {
    if (focusDay.current) cursorButton.current?.focus({ preventScroll: true });
    focusDay.current = false;
  }, [cursor]);

  const today = shiftDays(new Date(), 0);
  const month = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const minKey = futureOnly ? [minDate, dateKey(today)].filter(Boolean).sort().at(-1) : minDate;
  const minMonth = minKey?.slice(0, 7);
  const maxMonth = maxDate?.slice(0, 7);
  const firstDay = shiftDays(month, -((month.getDay() + 6) % 7));
  const entries = Array.from({ length: 42 }, (_, index) => shiftDays(firstDay, index));
  const displayedValue = value && Number.isFinite(parseValue(value).getTime())
    ? mode === "date" ? `${parseValue(value).getFullYear()}年${parseValue(value).getMonth() + 1}月${parseValue(value).getDate()}日` : fullDate(value)
    : "";

  function parseValue(input: string) {
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(input);
    return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4] ?? 0), Number(match[5] ?? 0)) : new Date(NaN);
  }

  function show() {
    const now = Date.now();
    let initial = parseValue(value);
    if (!Number.isFinite(initial.getTime()) || (futureOnly && initial.getTime() <= now)) {
      initial.setTime(now);
      if (mode === "datetime") initial.setMinutes(60, 0, 0);
    }
    if (showYearMonth) {
      const key = dateKey(initial);
      if (minKey && key < minKey) initial = parseValue(minKey);
      else if (maxDate && key > maxDate) initial = parseValue(maxDate);
    }
    const initialDay = shiftDays(initial, 0);
    setDay(initialDay);
    setCursor(initialDay);
    setHour(mode === "datetime" ? twoDigits(initial.getHours()) : "");
    setMinute(mode === "datetime" ? twoDigits(initial.getMinutes()) : "");
    setError("");
    setYearInput(undefined);
    focusDay.current = true;
    dialog.current?.showModal();
    setOpen(true);
  }

  function hide() {
    dialog.current?.close();
  }

  function changeMonth(offset: number) {
    const next = new Date(month.getFullYear(), month.getMonth() + offset, 1);
    setYearInput(undefined);
    setCursor(futureOnly && next < today ? today : next);
  }

  function monthDisabled(date: Date) {
    const key = dateKey(date).slice(0, 7);
    return Boolean((minMonth && key < minMonth) || (maxMonth && key > maxMonth));
  }

  function changeYear(value: string) {
    setYearInput(value);
    if (value.length !== 4 || Number(value) < 1000) return;
    const requested = new Date(Number(value), month.getMonth(), 1);
    const requestedMonth = dateKey(requested).slice(0, 7);
    const boundary = minMonth && requestedMonth < minMonth ? minMonth : maxMonth && requestedMonth > maxMonth ? maxMonth : undefined;
    if (boundary && boundary.slice(0, 4) !== value) return;
    setCursor(boundary ? parseValue(boundary + "-01") : requested);
  }

  function moveDay(event: KeyboardEvent<HTMLButtonElement>) {
    const offset = dayOffsets[event.key];
    if (offset === undefined) return;
    event.preventDefault();
    const next = shiftDays(cursor, offset);
    if (dayDisabled(next)) return;
    focusDay.current = true;
    setCursor(next);
  }

  function confirm() {
    if (mode === "date") {
      if (dayDisabled(day)) {
        setError("所选日期不在允许范围内");
        return;
      }
      onChange(dateKey(day));
      hide();
      return;
    }
    const next = `${dateKey(day)}T${twoDigits(hour)}:${twoDigits(minute)}`;
    const date = new Date(next);
    if (!hour || !minute || Number(hour) > 23 || Number(minute) > 59 ||
        date.getHours() !== Number(hour) || date.getMinutes() !== Number(minute)) {
      setError("请输入有效的24小时制时间");
      return;
    }
    if (futureOnly && date.getTime() <= Date.now()) {
      setError("请选择晚于当前时间的截止时间");
      return;
    }
    onChange(next);
    hide();
  }

  const cursorKey = dateKey(cursor);
  const selectedKey = dateKey(day);
  function dayDisabled(entry: Date) {
    const key = dateKey(entry);
    return Boolean((minKey && key < minKey) || (maxDate && key > maxDate));
  }
  return <div className="special-field poll-deadline">
    <div className="special-field__heading"><span>{label}</span><small id={hintId}>{hint}</small></div>
    <button type="button" className="poll-deadline__trigger" aria-haspopup="dialog" aria-expanded={open} aria-controls={dialogId}
      aria-label={displayedValue ? `${label} ${displayedValue}` : `选择${label}`} aria-describedby={hintId}
      data-empty={!displayedValue} onClick={show} disabled={disabled}>
      <CalendarDays size={18} aria-hidden="true" />
      <span>{displayedValue || `选择${label}`}</span>
      <ChevronDown size={16} aria-hidden="true" />
    </button>
    <dialog ref={dialog} id={dialogId} aria-labelledby={titleId} className="poll-deadline__dialog"
      onClose={() => setOpen(false)}
      onCancel={(event) => { event.preventDefault(); hide(); }}
      onClick={(event) => { if (event.target === event.currentTarget) hide(); }}>
      <div className="poll-deadline__panel">
        <header className="poll-deadline__header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="poll-deadline__icon" aria-label="取消选择" onClick={hide}>
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="poll-deadline__month">
          <button type="button" className="poll-deadline__icon" aria-label="上个月"
            disabled={(futureOnly && month <= today) || (showYearMonth && monthDisabled(new Date(month.getFullYear(), month.getMonth() - 1, 1)))}
            onClick={() => changeMonth(-1)}>
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          {showYearMonth ? <div className="poll-deadline__period">
            <label><input aria-label="年份" inputMode="numeric" maxLength={4}
              value={yearInput ?? String(month.getFullYear())}
              onChange={(event) => changeYear(event.target.value.replace(/[^0-9]/g, ""))}
              onBlur={() => setYearInput(undefined)} />年</label>
            <DropdownSelect label="月份" value={month.getMonth() + 1}
              options={Array.from({ length: 12 }, (_, index) => ({ value: index + 1, label: (index + 1) + "月",
                disabled: monthDisabled(new Date(month.getFullYear(), index, 1)) }))}
              onChange={(value) => setCursor(new Date(month.getFullYear(), value - 1, 1))} />
          </div> : <span aria-live="polite">{month.getFullYear()}年{month.getMonth() + 1}月</span>}
          <button type="button" className="poll-deadline__icon" aria-label="下个月"
            disabled={showYearMonth && monthDisabled(new Date(month.getFullYear(), month.getMonth() + 1, 1))} onClick={() => changeMonth(1)}>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="poll-deadline__calendar" role="group" aria-label="日历">
          {weekdays.map((name) => <span key={name} className="poll-deadline__weekday" aria-hidden="true">{name}</span>)}
          {entries.map((entry) => {
            const key = dateKey(entry);
            const active = key === cursorKey;
            return <button key={key} ref={active ? cursorButton : undefined} type="button" className="poll-deadline__day"
              aria-label={longDate.format(entry)} aria-pressed={key === selectedKey} aria-current={entry.getTime() === today.getTime() ? "date" : undefined}
              data-outside={entry.getMonth() !== month.getMonth()} tabIndex={active ? 0 : -1} disabled={dayDisabled(entry)}
              onKeyDown={moveDay} onClick={() => { focusDay.current = true; setCursor(entry); setDay(entry); setError(""); }}>
              {entry.getDate()}
            </button>;
          })}
        </div>
        {mode === "datetime" && <div className="poll-deadline__time" role="group" aria-label="截止时刻">
          <span>截止时刻</span>
          <div className="poll-deadline__clock" onKeyDown={(event) => {
            if (event.key === "Enter") { event.preventDefault(); confirm(); }
          }}>
            <input aria-label="小时" inputMode="numeric" maxLength={2} value={hour} onChange={(event) => {
              setHour(event.target.value.replace(/\D/g, "")); setError("");
            }} />
            <span aria-hidden="true">:</span>
            <input aria-label="分钟" inputMode="numeric" maxLength={2} value={minute} onChange={(event) => {
              setMinute(event.target.value.replace(/\D/g, "")); setError("");
            }} />
          </div>
        </div>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="poll-deadline__actions">
          {allowClear && <button type="button" className="text-button" onClick={() => { onChange(""); hide(); }}>清空日期</button>}
          <button type="button" className="primary-button" onClick={confirm}>确定</button>
        </footer>
      </div>
    </dialog>
  </div>;
}
