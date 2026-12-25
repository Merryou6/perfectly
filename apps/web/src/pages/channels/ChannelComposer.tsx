import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Paperclip, Send } from "lucide-react";

export function ChannelComposer({ draft, onDraft, inputLabel, inputDisabled, placeholder,
  tools, attachments, attachmentCount, toolsDisabled, sendDisabled, sendLabel = "发送", submit, feedback }: {
  draft: string;
  onDraft: (text: string) => void;
  inputLabel: string;
  inputDisabled: boolean;
  placeholder: string;
  tools: ReactNode;
  attachments?: ReactNode;
  attachmentCount: number;
  toolsDisabled?: boolean;
  sendDisabled: boolean;
  sendLabel?: string;
  submit: () => void;
  feedback?: ReactNode;
}) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  useEffect(() => {
    if (!toolsOpen) return;
    const outside = (event: PointerEvent) => {
      if (!form.current?.contains(event.target as Node)) setToolsOpen(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [toolsOpen]);
  return <form ref={form} className="channel-compose" onBlur={(event) => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setToolsOpen(false);
  }} onSubmit={(event) => {
    event.preventDefault();
    if (!sendDisabled) { setToolsOpen(false); submit(); }
  }}>
    <div className="channel-compose__tools" id={id} hidden={!toolsOpen}>{toolsOpen ? tools : null}</div>
    {attachments ? <div className="channel-compose__attachments">{attachments}</div> : null}
    {feedback ? <div className="channel-compose__feedback">{feedback}</div> : null}
    <div className="channel-compose__bar">
      <button type="button" className="icon-button" title="附件工具"
        aria-label={attachmentCount ? `附件工具，已选 ${attachmentCount} 项` : "附件工具"} aria-expanded={toolsOpen} aria-controls={id}
        disabled={toolsDisabled} onClick={() => { input.current?.focus(); setToolsOpen(true); }}>
        <Paperclip size={19} aria-hidden="true" />{attachmentCount ? <small>{attachmentCount}</small> : null}
      </button>
      <textarea ref={input} aria-label={inputLabel} placeholder={placeholder} rows={1} maxLength={2000}
        value={draft} disabled={inputDisabled} onChange={(event) => onDraft(event.target.value)}
        onFocus={() => { if (!toolsDisabled) setToolsOpen(true); }}
        onClick={() => { if (!toolsDisabled) setToolsOpen(true); }}
        onKeyDown={(event) => {
          if (event.key === "Escape") { setToolsOpen(false); return; }
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          if (!sendDisabled) event.currentTarget.form?.requestSubmit();
        }} />
      <button type="submit" className="primary-button" disabled={sendDisabled} aria-label={sendLabel} title={sendLabel}>
        {sendLabel === "发送" ? <Send size={17} aria-hidden="true" /> : sendLabel}
      </button>
    </div>
  </form>;
}
