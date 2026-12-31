"use client";

import { useEffect, useRef, useState } from "react";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { useConfirm } from "@/components/confirm-provider";
import { useToast } from "@/components/toast-provider";
import { fireCelebration } from "@/components/celebration";
import { Brush, Eraser, RotateCcw, Download, Users, Undo2, ImagePlus, Loader2 } from "lucide-react";
import { api } from "@/lib/api-client";
import { store } from "@/lib/storage";
import type { DrawAction } from "@/lib/drawing";
import { cn } from "@/lib/utils";

const colors = [
  "#FF8FA3", "#FFB6C1", "#FFD4B8", "#FFF1A8", "#B8F0D6",
  "#B8DCFF", "#D8C4FF", "#FFB8E0", "#2D2D3D", "#FFFFFF",
];

function paint(canvas: HTMLCanvasElement, action: DrawAction) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  if ("clear" in action) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  const sx = canvas.clientWidth / action.width;
  const sy = canvas.clientHeight / action.height;
  ctx.globalCompositeOperation = action.erasing ? "destination-out" : "source-over";
  ctx.strokeStyle = action.color;
  ctx.lineWidth = action.size * (action.erasing ? 4 : 1);
  ctx.beginPath();
  ctx.moveTo(action.x1 * sx, action.y1 * sy);
  ctx.lineTo(action.x2 * sx, action.y2 * sy);
  ctx.stroke();
}

export function DrawBoard() {
  const { t, locale } = useI18n();
  const en = locale === "en";
  const askConfirm = useConfirm();
  const { toast } = useToast();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [savingAlbum, setSavingAlbum] = useState(false);
  const [color, setColor] = useState(colors[0]);
  const [size, setSize] = useState(4);
  const [erasing, setErasing] = useState(false);
  const pointer = useRef<number | null>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const batch = useRef<DrawAction[]>([]);
  const strokesRef = useRef<DrawAction[][]>([]);
  const currentStrokeRef = useRef<DrawAction[] | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const sending = useRef(Promise.resolve());
  const [failed, setFailed] = useState(false);

  // 本地立即绘制，网络按顺序批量提交，避免慢请求在清屏后重新绘制旧笔迹。
  const flush = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const actions = batch.current.splice(0);
    if (!actions.length) return;
    const viewer = store.myId();
    sending.current = sending.current.then(async () => {
      if (!viewer || store.myId() !== viewer) return;
      try { await api.draw({ actions }); }
      catch { setFailed(true); }
    });
  };

  const draw = (action: DrawAction) => {
    if (!canvasRef.current) return;
    paint(canvasRef.current, action);
    batch.current.push(action);
    if (batch.current.length >= 128 || "clear" in action) flush();
    else if (!timer.current) timer.current = setTimeout(flush, 60);
  };

  useEffect(() => {
    const canvas = canvasRef.current!;
    const resize = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      const dpr = window.devicePixelRatio || 1;
      const saved = document.createElement("canvas");
      saved.width = canvas.width;
      saved.height = canvas.height;
      saved.getContext("2d")?.drawImage(canvas, 0, 0);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.scale(dpr, dpr);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.drawImage(saved, 0, 0, width, height);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const receive = (event: Event) => {
      const payload = (event as CustomEvent).detail;
      for (const action of payload.actions ?? [payload]) paint(canvas, action);
    };
    window.addEventListener("ld:draw", receive);
    return () => {
      observer.disconnect();
      window.removeEventListener("ld:draw", receive);
      flush();
    };
  }, []);

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointer.current !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pos = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const start = last.current ?? pos;
    const seg: DrawAction = {
      x1: start.x, y1: start.y, x2: pos.x, y2: pos.y,
      width: rect.width, height: rect.height, color, size, erasing,
    };
    currentStrokeRef.current?.push(seg);
    draw(seg);
    last.current = pos;
  };
  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointer.current !== null || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointer.current = e.pointerId;
    currentStrokeRef.current = [];
    onMove(e);
  };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointer.current !== e.pointerId) return;
    pointer.current = null;
    last.current = null;
    if (currentStrokeRef.current && currentStrokeRef.current.length > 0) {
      strokesRef.current.push(currentStrokeRef.current);
      if (strokesRef.current.length > 40) strokesRef.current.shift();
      setCanUndo(strokesRef.current.length > 0);
    }
    currentStrokeRef.current = null;
    flush();
  };
  const undo = () => {
    const canvas = canvasRef.current;
    if (!canvas || strokesRef.current.length === 0) return;
    strokesRef.current.pop();
    setCanUndo(strokesRef.current.length > 0);
    paint(canvas, { clear: true });
    const replay: DrawAction[] = [{ clear: true }];
    for (const stroke of strokesRef.current) {
      for (const seg of stroke) {
        paint(canvas, seg);
        replay.push(seg);
      }
    }
    batch.current.push(...replay);
    flush();
  };
  const clear = async () => {
    if (!(await askConfirm(t("games.confirmClear")))) return;
    setFailed(false);
    strokesRef.current = [];
    setCanUndo(false);
    draw({ clear: true });
  };

  const save = () => {
    const c = canvasRef.current;
    if (!c) return;
    const url = c.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = url;
    a.download = `our-doodle-${Date.now()}.png`;
    a.click();
  };

  const saveToAlbum = async () => {
    const c = canvasRef.current;
    if (!c || savingAlbum) return;
    setSavingAlbum(true);
    try {
      // Composite onto a warm cream backdrop so transparent areas look lovely in Album
      const out = document.createElement("canvas");
      out.width = c.width;
      out.height = c.height;
      const ctx = out.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      ctx.fillStyle = "#fffaf8";
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(c, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Export failed");
      const file = new File([blob], `doodle-${Date.now()}.png`, { type: "image/png" });
      const uploaded = await api.uploadImage(file);
      const ok = await store.photos.add({
        url: uploaded.url,
        thumbnail: uploaded.thumbnail,
        caption: en ? "Our doodle together 🎨" : "我们的甜蜜涂鸦 🎨",
        album: en ? "Doodles" : "涂鸦画册",
      });
      if (ok) {
        fireCelebration("confetti");
        toast("success", en ? "Saved to Album (Doodles) 🎨" : "已保存到「涂鸦画册」啦 🎨");
      }
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Save failed" : "保存到相册失败");
    } finally {
      setSavingAlbum(false);
    }
  };

  return (
    <GlassCard variant="strong" className="p-5">
      <div className="flex items-center gap-2 mb-1">
        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-400 to-cyan-400 grid place-items-center text-white shadow-md">
          <Brush size={18} />
        </div>
        <h2 className="font-bold">{t("games.draw")}</h2>
        <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-green-100 dark:bg-green-900/40 text-green-600 flex items-center gap-1"><Users size={9} /> 实时同步</span>
      </div>
      <p className="text-xs opacity-70 mb-4 ml-11">{t("games.drawDesc")}</p>

      {failed && <p role="alert" className="text-xs text-rose-500 mb-2">{t("games.syncFailed")}</p>}
      <div className="glass-light glass-highlight rounded-2xl p-1 mb-3">
        <canvas
          ref={canvasRef}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onLostPointerCapture={onUp}
          style={{ touchAction: "none" }}
          className="w-full h-[360px] sm:h-[420px] rounded-xl bg-white/80 dark:bg-zinc-900/60 cursor-crosshair block"
        />
      </div>

      <div className="space-y-3">
        <div>
          <div className="text-xs opacity-70 mb-1.5">{t("games.drawColor")}</div>
          <div className="flex gap-1.5 flex-wrap">
            {colors.map((c) => (
              <button
                key={c}
                onClick={() => {
                  setColor(c);
                  setErasing(false);
                }}
                style={{ backgroundColor: c }}
                className={cn(
                  "w-8 h-8 rounded-full shadow-md transition-transform border-2",
                  color === c && !erasing
                    ? "border-white scale-110 ring-2 ring-rose-400"
                    : "border-white/60 hover:scale-105"
                )}
              />
            ))}
            <button
              onClick={() => setErasing(!erasing)}
              className={cn(
                "w-8 h-8 rounded-full grid place-items-center transition-all border-2",
                erasing
                  ? "bg-gradient-to-br from-rose-300 to-pink-400 text-white border-white scale-110"
                  : "bg-white/60 dark:bg-white/10 border-white/60 hover:scale-105"
              )}
            >
              <Eraser size={14} />
            </button>
          </div>
        </div>
        <div>
          <div className="text-xs opacity-70 mb-1.5">{t("games.drawSize")}: {size}px</div>
          <input
            type="range"
            min={1}
            max={20}
            value={size}
            onChange={(e) => setSize(+e.target.value)}
            className="w-full accent-rose-400"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!canUndo}
            onClick={undo}
            className="btn-glass text-sm px-3.5 flex items-center justify-center gap-1.5 disabled:opacity-40"
          >
            <Undo2 size={14} /> {en ? "Undo" : "撤销"}
          </button>
          <button onClick={clear} className="btn-glass text-sm px-3.5 flex items-center justify-center gap-1.5">
            <RotateCcw size={14} /> {t("games.drawClear")}
          </button>
          <button onClick={save} className="btn-glass text-sm flex-1 flex items-center justify-center gap-1.5">
            <Download size={14} /> {t("games.drawSave")}
          </button>
          <button
            type="button"
            disabled={savingAlbum}
            onClick={() => void saveToAlbum()}
            className="btn-macaron text-sm flex-1 flex items-center justify-center gap-1.5 disabled:opacity-60"
          >
            {savingAlbum ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}
            {en ? "Save to Album" : "存到相册"}
          </button>
        </div>
      </div>
    </GlassCard>
  );
}
