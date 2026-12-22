import { Pencil, Trash2 } from "lucide-react";
import { fullDate } from "@/utils/date";

export function ChannelMessageHeader({ name, createdAt, onEdit, editDisabled, onRemove }: {
  name: string;
  createdAt: string;
  onEdit?: () => void;
  editDisabled?: boolean;
  onRemove?: () => void;
}) {
  return <header className="channel-message__header">
    <strong title={name}>{name}</strong>
    <time dateTime={createdAt}>{fullDate(createdAt)}</time>
    {onEdit || onRemove ? <div className="channel-message__actions">
      {onEdit ? <button type="button" className="icon-button" aria-label="编辑消息" disabled={editDisabled} onClick={onEdit}>
        <Pencil size={16} aria-hidden="true" />
      </button> : null}
      {onRemove ? <button type="button" className="icon-button channel-message__remove" aria-label="移除消息" onClick={onRemove}>
        <Trash2 size={16} aria-hidden="true" />
      </button> : null}
    </div> : null}
  </header>;
}
