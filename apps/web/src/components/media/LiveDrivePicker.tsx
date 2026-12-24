import type { ContentAttachment } from "@perfectly/contracts";
import { DrivePicker } from "./DrivePicker";

export function LiveDrivePicker({ communityId, disabled, remaining, excluded, onConfirm }: {
  communityId: number; disabled: boolean; remaining: number; excluded: string[]; onConfirm: (files: ContentAttachment[]) => void;
}) {
  return <DrivePicker communityId={communityId} disabled={disabled} remaining={remaining} excluded={excluded}
    onConfirm={files => onConfirm(files.map(file => ({ ...file, shared: true, url: file.available ? "/api/v1/files/" + file.id + "/content" : null })))} />;
}
