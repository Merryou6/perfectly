import { lazy, Suspense, useState } from "react";
import { HardDrive } from "lucide-react";
import type { DriveStoredFile } from "@perfectly/contracts";
import { DriveDialog } from "./DriveDialogs";

const DriveBrowser = lazy(() => import("./DriveBrowser").then(module => ({ default: module.DriveBrowser })));

export function DrivePicker({ communityId, disabled, remaining, excluded, onConfirm }: {
  communityId: number; disabled: boolean; remaining: number; excluded: string[]; onConfirm: (files: DriveStoredFile[]) => void;
}) {
  const [open, setOpen] = useState(false);
  return <div className="drive-picker"><div className="drive-picker__header">
    <button type="button" className="secondary-button drive-picker__trigger" disabled={disabled || !communityId || remaining <= 0}
      aria-expanded={open} onClick={() => setOpen(true)}><HardDrive size={17} aria-hidden="true" /><span>从社区云盘选择</span></button>
  </div>{open && <DriveDialog title="从社区云盘选择" className="drive-picker__panel" onClose={() => setOpen(false)}>
    <Suspense fallback={<p className="drive-state" role="status">正在打开云盘</p>}>
      <DriveBrowser communityId={communityId} picker={{ remaining, excluded, confirm: files => { onConfirm(files); setOpen(false); } }} />
    </Suspense>
  </DriveDialog>}</div>;
}
