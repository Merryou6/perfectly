import { AttachmentEditor } from "@/components/media/AttachmentEditor";
import { useUploads } from "@/components/media/useUploads";

export function ThemeBackgroundField({ communityId, selected, onSelect }: {
  communityId: number;
  selected?: number;
  onSelect: (id?: number) => void;
}) {
  const uploads = useUploads("COMMUNITY_BACKGROUND", true, communityId);
  const pending = uploads.references[0]?.fileId;
  return (
    <div className="editor-field">
      <AttachmentEditor uploads={uploads} single label="选择背景图片" />
      <div className="editor-preview-controls">
        {pending && pending !== selected ? (
          <button type="button" className="secondary-button" onClick={() => onSelect(pending)}>使用此背景</button>
        ) : null}
        {selected ? (
          <button type="button" className="secondary-button" onClick={() => onSelect()}>移除背景</button>
        ) : null}
      </div>
    </div>
  );
}
