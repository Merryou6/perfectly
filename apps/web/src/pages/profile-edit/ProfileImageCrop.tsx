import { useEffect, useRef, useState } from "react";

export type ImageKind = "avatar" | "cover";

export function useObjectUrl(file?: File | null) {
  const [source, setSource] = useState<{ file: File; url: string }>();
  useEffect(() => {
    if (!file) { setSource(undefined); return; }
    const url = URL.createObjectURL(file);
    setSource({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return source && source.file === file ? source.url : undefined;
}

export function ProfileImageCrop({ kind, file, onCancel, onApply }: {
  kind: ImageKind; file: File; onCancel: () => void; onApply: (file: File) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [x, setX] = useState(50);
  const [y, setY] = useState(50);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const url = useObjectUrl(file);
  const ratio = kind === "avatar" ? 1 : 4;
  const frameWidth = Math.min(size.width, size.height * ratio) / zoom;
  const frameHeight = frameWidth / ratio;
  const left = (size.width - frameWidth) * x / 100;
  const top = (size.height - frameHeight) * y / 100;
  const label = kind === "avatar" ? "裁剪头像" : "裁剪封面";

  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);

  const apply = () => {
    if (!image.current || !frameWidth || saving) return;
    setSaving(true);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(Math.min(kind === "avatar" ? 512 : 1440, frameWidth)));
    canvas.height = Math.max(1, Math.round(canvas.width / ratio));
    const context = canvas.getContext("2d");
    if (!context) { setError("无法裁剪这张图片"); setSaving(false); return; }
    context.drawImage(image.current, left, top, frameWidth, frameHeight, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) { setError("无法保存裁剪结果"); setSaving(false); return; }
      onApply(new File([blob], kind + (blob.type === "image/webp" ? ".webp" : ".png"), { type: blob.type }));
    }, "image/webp", .9);
  };

  return <dialog ref={dialog} className="profile-crop" aria-labelledby="crop-title" onCancel={(event) => { event.preventDefault(); if (!saving) onCancel(); }}>
    <h2 id="crop-title">{label}</h2>
    <div className={kind === "avatar" ? "profile-crop__frame profile-crop__frame--avatar" : "profile-crop__frame"} style={{ aspectRatio: ratio }}>
      {url ? <img ref={image} src={url} alt="裁剪预览" onLoad={(event) => {
        const { naturalWidth, naturalHeight } = event.currentTarget;
        setSize({ width: naturalWidth, height: naturalHeight });
      }} onError={() => setError("无法读取这张图片，请换一张再试")}
        style={frameWidth ? { width: size.width / frameWidth * 100 + "%", height: size.height / frameHeight * 100 + "%",
          left: -left / frameWidth * 100 + "%", top: -top / frameHeight * 100 + "%" } : { visibility: "hidden" }} /> : null}
    </div>
    <div className="profile-crop__controls">
      <label>缩放<input type="range" min="1" max="3" step=".05" value={zoom} disabled={!frameWidth || saving} onChange={(event) => setZoom(Number(event.target.value))} /></label>
      <label>左右位置<input type="range" min="0" max="100" value={x} disabled={size.width - frameWidth < 1 || saving} onChange={(event) => setX(Number(event.target.value))} /></label>
      <label>上下位置<input type="range" min="0" max="100" value={y} disabled={size.height - frameHeight < 1 || saving} onChange={(event) => setY(Number(event.target.value))} /></label>
    </div>
    {error ? <p className="form-error" role="alert">{error}</p> : null}
    <div className="profile-crop__actions">
      <button type="button" className="secondary-button" disabled={saving} onClick={onCancel}>取消</button>
      <button type="button" className="primary-button" disabled={!frameWidth || saving} onClick={apply}>应用裁剪</button>
    </div>
  </dialog>;
}
