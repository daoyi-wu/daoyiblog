import { useEffect, useRef, useState } from "react";
import { ZoomIn, ZoomOut, RotateCcw, Check, X } from "lucide-react";

// 封面显示比例（与文章卡片封面 190×124 一致）
export const COVER_RATIO = 190 / 124;

export default function CoverCropper({
  file,
  onConfirm,
  onCancel,
}: {
  file: File;
  onConfirm: (blob: Blob) => void;
  onCancel: () => void;
}) {
  const [url] = useState(() => URL.createObjectURL(file));
  const imgRef = useRef<HTMLImageElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const [baseScale, setBaseScale] = useState(1);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);

  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  const clamp = (x: number, y: number, s: number) => {
    const img = imgRef.current;
    const stage = stageRef.current;
    if (!img || !stage) return { x, y };
    const w = img.naturalWidth * baseScale * s;
    const h = img.naturalHeight * baseScale * s;
    const maxX = Math.max(0, (w - stage.clientWidth) / 2);
    const maxY = Math.max(0, (h - stage.clientHeight) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  };

  const onLoad = () => {
    const img = imgRef.current;
    const stage = stageRef.current;
    if (!img || !stage) return;
    const b = Math.max(
      stage.clientWidth / img.naturalWidth,
      stage.clientHeight / img.naturalHeight,
    );
    setBaseScale(b);
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  const setZoom = (next: number) => {
    const s = Math.max(1, Math.min(4, next));
    setScale(s);
    setOffset((o) => clamp(o.x, o.y, s));
  };

  const onMouseDown = (e: React.MouseEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
  };
  useEffect(() => {
    const move = (e: MouseEvent) => {
      if (!drag.current) return;
      const d = drag.current;
      setOffset(clamp(d.ox + e.clientX - d.x, d.oy + e.clientY - d.y, scale));
    };
    const up = () => { drag.current = null; };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    return () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
  }, [baseScale, scale]);

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    setZoom(scale * (e.deltaY < 0 ? 1.08 : 0.92));
  };

  const commit = () => {
    const img = imgRef.current;
    const stage = stageRef.current;
    if (!img || !stage || busy) return;
    setBusy(true);
    try {
      const outW = 760;
      const outH = Math.round(outW / COVER_RATIO);
      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d")!;
      const k = outW / stage.clientWidth;
      const w = img.naturalWidth * baseScale * scale * k;
      const h = img.naturalHeight * baseScale * scale * k;
      const x = outW / 2 + offset.x * k - w / 2;
      const y = outH / 2 + offset.y * k - h / 2;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, outW, outH);
      ctx.drawImage(img, x, y, w, h);
      canvas.toBlob(
        (blob) => {
          if (blob) onConfirm(blob);
          else setBusy(false);
        },
        "image/jpeg",
        0.92,
      );
    } catch {
      setBusy(false);
    }
  };

  const img = imgRef.current;
  const dispW = img ? img.naturalWidth * baseScale * scale : 0;
  const dispH = img ? img.naturalHeight * baseScale * scale : 0;

  return (
    <div className="cover-cropper" role="dialog" aria-label="裁剪封面">
      <div className="cover-cropper-head">
        <strong>裁剪封面</strong>
        <span>拖动图片调整位置，下方滑块缩放，框内区域即为封面</span>
      </div>
      <div
        className="cover-crop-stage"
        ref={stageRef}
        onMouseDown={onMouseDown}
        onWheel={onWheel}
      >
        <img
          ref={imgRef}
          src={url}
          alt="待裁剪图片"
          onLoad={onLoad}
          draggable={false}
          style={{
            width: dispW || "100%",
            height: dispH || "100%",
            left: `calc(50% + ${offset.x}px)`,
            top: `calc(50% + ${offset.y}px)`,
          }}
        />
        <div className="cover-crop-guides" aria-hidden="true">
          <i /><i /><i /><i />
        </div>
      </div>
      <div className="cover-crop-controls">
        <ZoomOut size={16} />
        <input
          type="range"
          min={1}
          max={4}
          step={0.01}
          value={scale}
          onChange={(e) => setZoom(Number(e.target.value))}
          aria-label="缩放图片"
        />
        <ZoomIn size={16} />
        <button
          type="button"
          className="cover-crop-reset"
          onClick={() => { setScale(1); setOffset({ x: 0, y: 0 }); }}
          title="重置"
        >
          <RotateCcw size={14} /> 重置
        </button>
        <span className="cover-crop-zoom">{Math.round(scale * 100)}%</span>
      </div>
      <div className="cover-cropper-actions">
        <button type="button" className="cover-crop-cancel" onClick={onCancel}>
          <X size={15} /> 取消
        </button>
        <button type="button" className="cover-crop-ok" onClick={commit} disabled={busy}>
          <Check size={15} /> {busy ? "处理中…" : "用作封面"}
        </button>
      </div>
    </div>
  );
}
