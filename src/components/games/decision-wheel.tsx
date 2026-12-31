"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { Dices, Plus, Sparkles, X, Send, RefreshCw } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { useToast } from "@/components/toast-provider";
import { request } from "@/lib/api-client";
import { store } from "@/lib/storage";
import { cn } from "@/lib/utils";

type Mode = "food" | "date" | "custom";

const DEFAULT_FOOD_ZH = ["火锅", "烤肉", "日料寿司", "泰餐", "意面披萨", "家常小炒", "奶茶甜品", "麻辣烫"];
const DEFAULT_FOOD_EN = ["Hotpot", "BBQ", "Sushi", "Thai Food", "Pasta & Pizza", "Home Cooking", "Boba & Dessert", "Ramen"];
const DEFAULT_DATE_ZH = ["看场电影", "城市漫步", "一起做顿饭", "逛美术馆", "去公园野餐", "桌游密室", "拍组情侣照", "咖啡馆发呆"];
const DEFAULT_DATE_EN = ["Movie night", "City walk", "Cook together", "Art gallery", "Park picnic", "Board games", "Photo walk", "Cozy café"];

const SLICE_COLORS = [
  "#FF9EB1",
  "#FFD4B8",
  "#FFF1A8",
  "#B8F0D6",
  "#B8DCFF",
  "#D8C4FF",
  "#FFB6C1",
  "#A8E6CF",
  "#C7CEEA",
  "#FFDAC1",
];

function polar(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function slicePath(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polar(cx, cy, r, endAngle);
  const end = polar(cx, cy, r, startAngle);
  const large = endAngle - startAngle <= 180 ? "0" : "1";
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${large} 0 ${end.x} ${end.y} Z`;
}

export function DecisionWheel() {
  const { locale } = useI18n();
  const { toast } = useToast();
  const en = locale === "en";
  const [mode, setMode] = useState<Mode>("food");
  const [options, setOptions] = useState<string[]>(() => (en ? DEFAULT_FOOD_EN : DEFAULT_FOOD_ZH));
  const [draft, setDraft] = useState("");
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [winner, setWinner] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const spinTimerRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => () => {
    if (spinTimerRef.current) clearTimeout(spinTimerRef.current);
  }, []);

  const switchMode = (next: Mode) => {
    setMode(next);
    setWinner(null);
    if (next === "food") setOptions(en ? DEFAULT_FOOD_EN : DEFAULT_FOOD_ZH);
    else if (next === "date") setOptions(en ? DEFAULT_DATE_EN : DEFAULT_DATE_ZH);
    else setOptions(en ? ["Option A", "Option B", "Option C", "Option D"] : ["选项 A", "选项 B", "选项 C", "选项 D"]);
  };

  const importFromData = async () => {
    if (importing) return;
    setImporting(true);
    try {
      if (mode === "food") {
        const res = await request<{
          mine: Array<{ category: string; label: string; value: string }>;
          partnerShared: Array<{ category: string; label: string; value: string }>;
        }>("/api/preferences");
        const all = [...res.mine, ...res.partnerShared];
        const dislikes = new Set(
          all
            .filter((x) => x.category === "dislike")
            .map((x) => x.value.trim().toLowerCase())
        );
        const foods = Array.from(
          new Set(
            all
              .filter((x) => x.category === "food" || x.category === "like")
              .map((x) => x.value.trim())
              .filter((v) => v.length > 0 && !dislikes.has(v.toLowerCase()))
          )
        ).slice(0, 10);
        if (foods.length >= 2) {
          setOptions(foods);
          setWinner(null);
          toast("success", en ? `Imported ${foods.length} favorites (dislikes filtered)` : `已导入 ${foods.length} 项偏好美食（已自动避雷）`);
        } else {
          toast("info", en ? "Add food preferences in Settings first!" : "偏好档案中暂无足够食物条目，可在设置中补充哦");
        }
      } else {
        const wishes = store.wishes.list().filter((w) => !w.done).map((w) => w.text.trim());
        const places = store.places.list().filter((p) => p.type === "wishlist").map((p) => p.name.trim());
        const combined = Array.from(new Set([...wishes, ...places])).filter(Boolean).slice(0, 10);
        if (combined.length >= 2) {
          setOptions(combined);
          setWinner(null);
          toast("success", en ? `Imported ${combined.length} ideas from Wishes & Map` : `已从心愿与想去足迹导入 ${combined.length} 个灵感`);
        } else {
          toast("info", en ? "Add uncompleted wishes or wishlist places first!" : "心愿清单或想去地点还不够 2 条，先去添加几个吧");
        }
      }
    } catch {
      toast("error", en ? "Import failed" : "导入失败");
    } finally {
      setImporting(false);
    }
  };

  const addOption = () => {
    const val = draft.trim();
    if (!val || options.length >= 12) return;
    if (!options.includes(val)) setOptions((prev) => [...prev, val]);
    setDraft("");
  };

  const removeOption = (idx: number) => {
    if (options.length <= 2) return;
    setOptions((prev) => prev.filter((_, i) => i !== idx));
  };

  const spin = () => {
    if (spinning || options.length < 2) return;
    setSpinning(true);
    setWinner(null);
    const chosenIdx = Math.floor(Math.random() * options.length);
    const sliceAngle = 360 / options.length;
    // 目标扇区中心角对齐到顶部指针（0° / 360°）
    const targetCenter = chosenIdx * sliceAngle + sliceAngle / 2;
    const jitter = (Math.random() - 0.5) * sliceAngle * 0.55;
    const targetMod = (360 - (targetCenter + jitter) + 360) % 360;
    const currentMod = ((rotation % 360) + 360) % 360;
    const delta = (targetMod - currentMod + 360) % 360;
    const nextRot = rotation + 5 * 360 + delta;
    setRotation(nextRot);
    if (spinTimerRef.current) clearTimeout(spinTimerRef.current);
    spinTimerRef.current = setTimeout(() => {
      setWinner(options[chosenIdx]);
      setSpinning(false);
    }, 3900);
  };

  const slices = useMemo(() => {
    const n = Math.max(2, options.length);
    const step = 360 / n;
    return options.map((label, i) => {
      const start = i * step;
      const end = (i + 1) * step;
      const mid = start + step / 2;
      const textPos = polar(120, 120, 74, mid);
      return {
        label,
        path: slicePath(120, 120, 114, start, end),
        color: SLICE_COLORS[i % SLICE_COLORS.length],
        textX: textPos.x,
        textY: textPos.y,
        mid,
      };
    });
  }, [options]);

  const announceText = winner
    ? mode === "food"
      ? en ? `🎡 Wheel decided! Let's have ${winner} today!` : `🎡 幸运转盘决定啦！今天去吃「${winner}」吧！`
      : en ? `🎡 Wheel decided! Let's go for "${winner}"!` : `🎡 幸运转盘决定啦！下次约会就选「${winner}」！`
    : "";

  return (
    <GlassCard variant="strong" className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-400 to-purple-400 grid place-items-center text-white shadow-md">
            <Dices size={18} />
          </div>
          <div>
            <h2 className="font-bold text-base">{en ? "Couple Decision Wheel" : "今天吃什么 · 恋爱决策转盘"}</h2>
            <p className="text-xs opacity-65">
              {en ? "Can't decide? Let fate pick for the two of you!" : "纠结吃什么、去哪玩？转动马卡龙转盘交给缘分决定"}
            </p>
          </div>
        </div>
        <div className="inline-flex gap-1 p-1 rounded-2xl glass-light text-xs">
          {(
            [
              ["food", en ? "Food" : "🍜 吃什么"],
              ["date", en ? "Date" : "🌸 去哪玩"],
              ["custom", en ? "Custom" : "✨ 自定义"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => switchMode(id)}
              className={cn(
                "px-2.5 py-1 rounded-xl font-medium transition-all",
                mode === id ? "bg-gradient-to-r from-rose-400 to-purple-400 text-white shadow-sm" : "opacity-75 hover:opacity-100"
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-5 items-center">
        {/* 转盘主体 */}
        <div className="flex flex-col items-center">
          <div className="relative w-64 h-64 sm:w-72 sm:h-72">
            {/* 顶部指针 */}
            <div className="absolute -top-2 left-1/2 -translate-x-1/2 z-20 drop-shadow-md">
              <div className="w-0 h-0 border-l-[10px] border-l-transparent border-r-[10px] border-r-transparent border-t-[18px] border-t-rose-500" />
            </div>
            <div
              className="w-full h-full rounded-full p-1.5 glass-strong shadow-glass-lg"
              style={{
                transform: `rotate(${rotation}deg)`,
                transition: spinning ? "transform 3.85s cubic-bezier(0.14, 0.88, 0.18, 1)" : "none",
              }}
            >
              <svg viewBox="0 0 240 240" className="w-full h-full rounded-full">
                {slices.map((s, idx) => (
                  <g key={idx}>
                    <path d={s.path} fill={s.color} stroke="rgba(255,255,255,0.8)" strokeWidth="1.5" />
                    <text
                      x={s.textX}
                      y={s.textY}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontSize={options.length > 8 ? "9" : "10.5"}
                      fontWeight="700"
                      fill="#2d2d3d"
                      transform={`rotate(${s.mid}, ${s.textX}, ${s.textY})`}
                    >
                      {s.label.length > 6 ? s.label.slice(0, 6) + "…" : s.label}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
            {/* 中心启动按钮 */}
            <button
              type="button"
              disabled={spinning}
              onClick={spin}
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-16 h-16 rounded-full bg-gradient-to-br from-rose-400 to-pink-500 text-white font-bold text-xs shadow-glow ring-4 ring-white/80 dark:ring-zinc-900/80 hover:scale-105 active:scale-95 transition-transform disabled:opacity-80"
            >
              {spinning ? "✨" : en ? "SPIN" : "开始"}
            </button>
          </div>

          <AnimatePresence>
            {winner && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.92 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0 }}
                className="mt-4 w-full glass-light glass-highlight rounded-2xl p-3 text-center space-y-2 border border-rose-300/50"
              >
                <div className="text-xs opacity-65 inline-flex items-center gap-1">
                  <Sparkles size={12} className="text-rose-400" />
                  {en ? "Selected!" : "缘分选中了"}
                </div>
                <div className="text-xl font-bold text-gradient-warm">{winner}</div>
                <div className="flex justify-center gap-2">
                  <button type="button" onClick={spin} className="btn-glass text-xs py-1 px-3 inline-flex items-center gap-1">
                    <RefreshCw size={11} /> {en ? "Spin again" : "再转一次"}
                  </button>
                  <Link
                    href={`/chat?prefill=${encodeURIComponent(announceText)}`}
                    className="btn-macaron text-xs py-1 px-3 inline-flex items-center gap-1"
                  >
                    <Send size={11} /> {en ? "Announce in Chat" : "发到悄悄话"}
                  </Link>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 候选池编辑 */}
        <div className="space-y-3">
          {mode !== "custom" && (
            <button
              type="button"
              disabled={importing}
              onClick={() => void importFromData()}
              className="btn-glass text-xs w-full inline-flex items-center justify-center gap-1.5"
            >
              <Sparkles size={13} className="text-purple-400" />
              {mode === "food"
                ? en ? "Import from Preferences (auto-filter dislikes)" : "一键导入偏好档案美食（自动避雷）"
                : en ? "Import from Wishlist & Map" : "一键导入未完成心愿与想去地点"}
            </button>
          )}
          <div className="flex gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && addOption()}
              maxLength={20}
              placeholder={en ? "Add an option…" : "添加一个候选选项…"}
              className="input-glass text-sm py-2"
            />
            <button
              type="button"
              disabled={!draft.trim() || options.length >= 12}
              onClick={addOption}
              className="btn-macaron px-3.5 py-2 shrink-0 disabled:opacity-40"
            >
              <Plus size={16} />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-44 overflow-y-auto pr-1">
            {options.map((opt, idx) => (
              <span
                key={`${opt}-${idx}`}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full glass-light text-xs font-medium"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: SLICE_COLORS[idx % SLICE_COLORS.length] }}
                />
                <span>{opt}</span>
                {options.length > 2 && (
                  <button
                    type="button"
                    aria-label={en ? "Remove" : "移除"}
                    onClick={() => removeOption(idx)}
                    className="opacity-50 hover:opacity-100 hover:text-rose-500"
                  >
                    <X size={11} />
                  </button>
                )}
              </span>
            ))}
          </div>
          <p className="text-[11px] opacity-55">
            {en ? `${options.length}/12 options (min 2)` : `当前 ${options.length}/12 个选项（最少保留 2 个）`}
          </p>
        </div>
      </div>
    </GlassCard>
  );
}
