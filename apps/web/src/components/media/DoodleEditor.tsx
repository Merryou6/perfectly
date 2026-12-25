import { DropdownSelect } from "@/components/DropdownSelect";
import { useEffect, useId, useRef, useState } from "react";
import { Eraser, PenTool, RotateCcw, Trash2 } from "lucide-react";
import { mediaApi } from "@/services/media";

interface DoodleChoice<Id> { id: Id; name: string; }
interface DoodleSource<Id> {
  list: (signal: AbortSignal) => Promise<DoodleChoice<Id>[]>;
  content: (id: Id, signal: AbortSignal) => Promise<Blob>;
}
interface Props<Id extends string | number> {
  disabled?: boolean;
  onFile: (file: File, doodle: { reusable: boolean; originalId?: Id }) => void;
  source: DoodleSource<Id>;
}
const mockSource: DoodleSource<number> = {
  list: mediaApi.reusableDoodles,
  content: (id, signal) => mediaApi.content(id, "original", signal),
};

export function MockDoodleEditor(props: Omit<Props<number>, "source">) {
  return <DoodleEditor {...props} source={mockSource} />;
}

export function DoodleEditor<Id extends string | number>({ disabled, onFile, source }: Props<Id>) {
  const reusableHintId = useId();
  const current = useRef({ disabled, onFile, mounted: true });
  current.current.disabled = disabled;
  current.current.onFile = onFile;
  const [reusable, setReusable] = useState(false);
  const [originalId, setOriginalId] = useState<Id>();
  const [choices, setChoices] = useState<DoodleChoice<Id>[]>();
  const reading = useRef<AbortController>();
  useEffect(() => {
    current.current.mounted = true;
    return () => { current.current.mounted = false; reading.current?.abort(); };
  }, []);
  async function loadOriginal(id?: Id) {
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    setError("");
    try {
      if (id === undefined) {
        const list = await source.list(controller.signal);
        if (!controller.signal.aborted) setChoices(list);
        return;
      }
      const blob = await source.content(id, controller.signal);
      const picture = await createImageBitmap(blob);
      try {
        if (controller.signal.aborted) return;
        const context = canvas.current?.getContext("2d");
        if (!context) return;
        history.current = [];
        context.drawImage(picture, 0, 0, 720, 360);
        setOriginalId(id);
        setPreview("");
      } finally { picture.close(); }
    } catch (err) { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "涂鸦读取失败"); }
  }
  const canvas = useRef<HTMLCanvasElement>(null); const drawing = useRef(false); const history = useRef<ImageData[]>([]); const [color, setColor] = useState("#183b2b"); const [eraser, setEraser] = useState(false); const [preview, setPreview] = useState(""); const [error, setError] = useState("");
  useEffect(() => { const context = canvas.current?.getContext("2d"); if (context) { context.fillStyle = "#ffffff"; context.fillRect(0, 0, 720, 360); context.lineCap = "round"; context.lineWidth = 4; } }, []);
  const point = (event: React.PointerEvent<HTMLCanvasElement>) => { const element = canvas.current!; const rect = element.getBoundingClientRect(); return { x: (event.clientX - rect.left) * element.width / rect.width, y: (event.clientY - rect.top) * element.height / rect.height }; };
  const remember = (context: CanvasRenderingContext2D) => {
    history.current.push(context.getImageData(0, 0, 720, 360));
    if (history.current.length > 20) history.current.shift();
  };
  const start = (event: React.PointerEvent<HTMLCanvasElement>) => { if (disabled) return; drawing.current = true; canvas.current?.setPointerCapture(event.pointerId); const context = canvas.current?.getContext("2d"); if (context) { remember(context); const { x, y } = point(event); context.strokeStyle = eraser ? "#ffffff" : color; context.lineWidth = eraser ? 18 : 4; context.beginPath(); context.moveTo(x, y); } };
  const move = (event: React.PointerEvent<HTMLCanvasElement>) => { if (!drawing.current) return; const context = canvas.current?.getContext("2d"); if (context) { const { x, y } = point(event); context.lineTo(x, y); context.stroke(); } };
  const clear = () => { const context = canvas.current?.getContext("2d"); if (context) { remember(context); context.fillStyle = "#ffffff"; context.fillRect(0, 0, 720, 360); } };
  const undo = () => { const context = canvas.current?.getContext("2d"); const previous = history.current.pop(); if (context && previous) context.putImageData(previous, 0, 0); };
  const save = () => { const image = canvas.current?.toDataURL("image/png"); if (image) setPreview(image); canvas.current?.toBlob((blob) => {
    if (!current.current.mounted || current.current.disabled) return;
    if (blob) current.current.onFile(new File([blob], `涂鸦-${Date.now()}.png`, { type: "image/png" }), { reusable, originalId });
    else setError("涂鸦导出失败");
  }, "image/png"); };
  return (
    <div className="doodle-editor">
      <div className="doodle-editor__header">
        <span className="doodle-editor__title">
          <PenTool size={15} aria-hidden="true" />
          涂鸦
        </span>
        <button type="button" className="text-button doodle-editor__reuse-btn" disabled={disabled} onClick={() => void loadOriginal()}>查找可复用涂鸦</button>
      </div>
      <div className="doodle-card">
        {choices && (choices.length ? (
          <label className="doodle-choice-field">复制公开作品
            <DropdownSelect
              label="复制公开作品"
              value={originalId ?? ""}
              disabled={disabled}
              options={[
                { value: "", label: "选择原作", disabled: true },
                ...(choices.map((file) => ({ value: file.id, label: file.name }))),
              ]}
              onChange={(nextValue) => { const choice = choices.find(({ id }) => String(id) === String(nextValue)); if (choice) void loadOriginal(choice.id); }}
            />
          </label>
        ) : <p className="doodle-empty doodle-hint" role="status">暂无可复用的公开涂鸦。仅在发布公开帖子或评论时勾选“允许他人复制这幅涂鸦”的作品会出现在这里。</p>)}
        <div className="doodle-canvas-wrap">
          <canvas ref={canvas} width={720} height={360} aria-label="涂鸦画布" onPointerDown={start} onPointerMove={move} onPointerUp={() => { drawing.current = false; }} onPointerCancel={() => { drawing.current = false; }} />
        </div>
        <div className="doodle-actions">
          <label className="doodle-color">
            <span className="doodle-color__swatch" style={{ backgroundColor: color }} aria-hidden="true" />
            <span>画笔颜色</span>
            <input type="color" value={color} disabled={disabled || eraser} onChange={(event) => setColor(event.target.value)} />
          </label>
          <button type="button" className="secondary-button doodle-tool-btn" disabled={disabled} aria-pressed={eraser} onClick={() => setEraser((value) => !value)}>
            {eraser ? <PenTool size={14} aria-hidden="true" /> : <Eraser size={14} aria-hidden="true" />}
            {eraser ? "使用画笔" : "橡皮擦"}
          </button>
          <button type="button" className="secondary-button doodle-tool-btn" disabled={disabled} onClick={undo}>
            <RotateCcw size={14} aria-hidden="true" />
            撤销
          </button>
          <button type="button" className="secondary-button doodle-tool-btn" disabled={disabled} onClick={clear}>
            <Trash2 size={14} aria-hidden="true" />
            清空
          </button>
        </div>
        <div className="doodle-footer">
          <label className="doodle-reusable">
            <input type="checkbox" checked={reusable} disabled={disabled} aria-describedby={reusableHintId} onChange={(event) => setReusable(event.target.checked)} />
            <span>允许他人复制这幅涂鸦</span>
          </label>
          <button type="button" className="secondary-button doodle-save-btn" disabled={disabled} onClick={save}>预览并保存涂鸦</button>
        </div>
        <p id={reusableHintId} className="account-field-hint doodle-hint">仅勾选后，该涂鸦随公开帖子或评论发布时才可被他人查找并复制。</p>
        {preview ? <img className="doodle-preview" src={preview} alt="涂鸦预览" /> : null}
        {error ? <p className="form-error" role="alert">{error}</p> : null}
      </div>
    </div>
  );
}
