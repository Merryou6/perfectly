import { useId, useState, type ReactNode } from "react";
import { Paperclip, Send } from "lucide-react";

export function ChannelComposer({ draft, onDraft, inputLabel, inputDisabled, placeholder,
  tools, attachmentCount, toolsDisabled, sendDisabled, sendLabel = "发送", submit, feedback }: {
  draft: string;
  onDraft: (text: string) => void;
  inputLabel: string;
  inputDisabled: boolean;
  placeholder: string;
  tools: ReactNode;
  attachmentCount: number;
  toolsDisabled?: boolean;
  sendDisabled: boolean;
  sendLabel?: string;
  submit: () => void;
  feedback?: ReactNode;
}) {
  const id = useId();
  const [toolsOpen, setToolsOpen] = useState(false);
  return <form className="channel-compose" onSubmit={(event) => {
    event.preventDefault();
    if (!sendDisabled) { setToolsOpen(false); submit(); }
  }}>
    <div className="channel-compose__tools" id={id} hidden={!toolsOpen}>{toolsOpen ? tools : null}</div>
    {feedback ? <div className="channel-compose__feedback">{feedback}</div> : null}
    <div className="channel-compose__bar">
      <button type="button" className="icon-button" title="附件工具"
        aria-label={attachmentCount ? `附件工具，已选 ${attachmentCount} 项` : "附件工具"} aria-expanded={toolsOpen} aria-controls={id}
        disabled={toolsDisabled && !toolsOpen} onClick={() => setToolsOpen(!toolsOpen)}>
        <Paperclip size={19} aria-hidden="true" />{attachmentCount ? <small>{attachmentCount}</small> : null}
      </button>
      <textarea aria-label={inputLabel} placeholder={placeholder} rows={1} maxLength={2000}
        value={draft} disabled={inputDisabled} onChange={(event) => onDraft(event.target.value)}
        onKeyDown={(event) => {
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
