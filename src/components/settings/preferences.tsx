"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, Eye, EyeOff, Gift, Heart, Plus, Sparkles, Trash2 } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { useToast } from "@/components/toast-provider";
import { useConfirm } from "@/components/confirm-provider";
import { request } from "@/lib/api-client";
import { store } from "@/lib/storage";

type PrefItem = {
  id: string;
  userId: string;
  category: string;
  label: string;
  value: string;
  note: string | null;
  shared: boolean;
};

const CATEGORIES = [
  { id: "like", zh: "喜欢", en: "Likes" },
  { id: "dislike", zh: "避开", en: "Dislikes" },
  { id: "food", zh: "食物", en: "Food" },
  { id: "flower", zh: "花", en: "Flowers" },
  { id: "color", zh: "颜色", en: "Colors" },
  { id: "size", zh: "尺码", en: "Sizes" },
  { id: "gift", zh: "想收到的礼物", en: "Gift wishes" },
  { id: "date", zh: "约会方式", en: "Date style" },
  { id: "important_date", zh: "重要日期", en: "Important dates" },
  { id: "custom", zh: "自定义", en: "Custom" },
] as const;

export function PreferencesSettings() {
  const { locale } = useI18n();
  const { toast } = useToast();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const [open, setOpen] = useState(false);
  const [mine, setMine] = useState<PrefItem[]>([]);
  const [partnerShared, setPartnerShared] = useState<PrefItem[]>([]);
  const [category, setCategory] = useState<string>("like");
  const [label, setLabel] = useState("");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selectedForAi, setSelectedForAi] = useState<string[]>([]);
  const [aiResult, setAiResult] = useState("");
  const [aiBusy, setAiBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await request<{ mine: PrefItem[]; partnerShared: PrefItem[] }>("/api/preferences");
      setMine(res.mine);
      setPartnerShared(res.partnerShared);
    } catch (err) {
      setError(err instanceof Error ? err.message : en ? "Failed to load" : "加载失败");
    }
  }, [en]);

  useEffect(() => {
    if (!open) return;
    void load();
    const sync = () => void load();
    window.addEventListener("ld:storage", sync);
    return () => window.removeEventListener("ld:storage", sync);
  }, [open, load]);

  const catName = (id: string) => {
    const f = CATEGORIES.find(c => c.id === id);
    return f ? (en ? f.en : f.zh) : id;
  };

  const add = async () => {
    if (!label.trim() || !value.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      await request("/api/preferences", {
        method: "POST",
        body: JSON.stringify({
          category,
          label: label.trim(),
          value: value.trim(),
          note: note.trim() || null,
          shared,
        }),
      });
      setLabel("");
      setValue("");
      setNote("");
      setShared(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : en ? "Failed to save" : "保存失败");
    } finally {
      setBusy(false);
    }
  };

  const toggleShare = async (item: PrefItem) => {
    setBusy(true);
    setError("");
    try {
      await request(`/api/preferences/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ shared: !item.shared }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : en ? "Failed" : "更新失败");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (item: PrefItem) => {
    if (!(await askConfirm(en ? "Delete this preference item?" : "确定删除这条偏好记录吗？"))) return;
    setBusy(true);
    try {
      await request(`/api/preferences/${item.id}`, { method: "DELETE" });
      setSelectedForAi(prev => prev.filter(x => x !== item.id));
      await load();
    } finally {
      setBusy(false);
    }
  };

  const copyToWish = async (item: PrefItem) => {
    const preview = `${item.label}：${item.value}`;
    const ok = await askConfirm({
      message: en
        ? `Create a shared wish "${preview}"?\nThis copies the entry as an independent record visible to both of you.`
        : `将「${preview}」创建为共同心愿吗？\n提示：复制后会成为双方独立可见的心愿记录，之后撤销共享不会自动删除该心愿。`,
      tone: "default",
    });
    if (!ok) return;
    const saved = await store.wishes.add({
      text: preview.slice(0, 200),
      description: item.note || undefined,
      category: "experience",
    });
    if (saved) toast("success", en ? "Added to shared wishlist!" : "已加入共同心愿清单！");
  };

  const copyToAnniversary = async (item: PrefItem) => {
    const dateMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(item.value);
    const defaultDate = dateMatch ? dateMatch[1] : new Date().toISOString().slice(0, 10);
    const ok = await askConfirm({
      message: en
        ? `Create a shared anniversary "${item.label}" on ${defaultDate}?\nThis copies the entry as an independent record visible to both of you.`
        : `将「${item.label}」（${defaultDate}）创建为共同纪念日吗？\n提示：复制后会成为双方独立可见的记录。`,
      tone: "default",
    });
    if (!ok) return;
    const saved = await store.anniversaries.add({
      name: item.label.slice(0, 80),
      date: defaultDate,
      repeat: true,
      emoji: "💝",
    });
    if (saved) toast("success", en ? "Added to anniversaries!" : "已加入共同纪念日！");
  };

  const askAiGift = async () => {
    if (!selectedForAi.length || aiBusy) return;
    const allItems = [...mine, ...partnerShared].filter(x => selectedForAi.includes(x.id));
    const preview = allItems.map(x => `${x.label}: ${x.value}`).join("\n");
    const ok = await askConfirm({
      message: en
        ? `Send ONLY these selected preferences to your configured AI service?\n\n${preview}`
        : `仅将你勾选的以下偏好条目发送至已配置的 AI 服务生成礼物建议：\n\n${preview}\n\n确认继续外发吗？`,
      tone: "default",
    });
    if (!ok) return;
    setAiBusy(true);
    setError("");
    setAiResult("");
    try {
      const res = await request<{ source: string; content: string; reason?: string }>("/api/ai/assist", {
        method: "POST",
        body: JSON.stringify({
          feature: "giftIdea",
          input: en ? "Suggest thoughtful gift ideas." : "请推荐有心意的礼物思路。",
          confirmed: true,
          preferenceIds: selectedForAi,
        }),
      });
      setAiResult(res.source === "ai" ? res.content : (res.reason || res.content));
    } catch (err) {
      setError(err instanceof Error ? err.message : en ? "AI request failed" : "AI 建议生成失败");
    } finally {
      setAiBusy(false);
    }
  };

  const toggleAiId = (id: string) => {
    setSelectedForAi(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  return (
    <GlassCard variant="strong" className="p-5 space-y-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
        className="flex gap-3 w-full items-center text-sm font-medium"
      >
        <span className="w-9 h-9 rounded-xl bg-white/50 dark:bg-white/10 grid place-items-center">
          <Heart size={17} className="text-pink-400" />
        </span>
        {en ? "Couple preference profile" : "情侣偏好档案"}
        <ChevronDown size={16} className={"ml-auto opacity-60 " + (open ? "rotate-180" : "")} />
      </button>

      {open && (
        <div className="space-y-4 pt-2">
          <p className="text-xs opacity-70">
            {en
              ? "New entries are private by default. Only items you explicitly share are visible to your partner."
              : "新条目默认「仅自己可见」，需手动开启共享才会向对方展示。退出小屋后会立即停止共享。"}
          </p>

          <div className="glass-light rounded-2xl p-3 space-y-2">
            <div className="grid sm:grid-cols-3 gap-2">
              <select value={category} onChange={e => setCategory(e.target.value)} className="input-glass text-xs">
                {CATEGORIES.map(c => (
                  <option key={c.id} value={c.id}>{en ? c.en : c.zh}</option>
                ))}
              </select>
              <input
                value={label}
                maxLength={80}
                onChange={e => setLabel(e.target.value)}
                placeholder={en ? "Item (e.g. Favorite flower)" : "名称（如：喜欢的花）"}
                className="input-glass text-xs"
              />
              <input
                value={value}
                maxLength={300}
                onChange={e => setValue(e.target.value)}
                placeholder={en ? "Details (e.g. Pink peony)" : "内容（如：粉色芍药）"}
                className="input-glass text-xs"
              />
            </div>
            <input
              value={note}
              maxLength={1000}
              onChange={e => setNote(e.target.value)}
              placeholder={en ? "Optional note" : "备注（可选）"}
              className="input-glass text-xs"
            />
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={shared}
                  onChange={e => setShared(e.target.checked)}
                  className="accent-rose-400"
                />
                {en ? "Share with partner" : "与对方共享"}
              </label>
              <button
                type="button"
                disabled={busy || !label.trim() || !value.trim()}
                onClick={() => void add()}
                className="btn-macaron text-xs inline-flex items-center gap-1"
              >
                <Plus size={13} /> {en ? "Add" : "添加"}
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-semibold opacity-80">{en ? "My preferences" : "我的偏好"}</h4>
            {mine.length === 0 ? (
              <p className="text-xs opacity-55">{en ? "No entries yet." : "暂未添加偏好条目。"}</p>
            ) : (
              mine.map(item => (
                <div key={item.id} className="glass-light rounded-2xl p-3 text-xs flex flex-wrap items-center gap-2">
                  <input
                    type="checkbox"
                    checked={selectedForAi.includes(item.id)}
                    onChange={() => toggleAiId(item.id)}
                    title={en ? "Select for AI gift ideas" : "勾选用于 AI 礼物建议"}
                    className="accent-rose-400"
                  />
                  <div className="flex-1 min-w-[140px]">
                    <div className="font-medium">
                      <span className="text-[10px] opacity-60 mr-1.5">[{catName(item.category)}]</span>
                      {item.label}：{item.value}
                    </div>
                    {item.note && <p className="text-[11px] opacity-65 mt-0.5">{item.note}</p>}
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void toggleShare(item)}
                    className="btn-glass text-[11px] inline-flex items-center gap-1"
                  >
                    {item.shared ? <Eye size={11} /> : <EyeOff size={11} />}
                    {item.shared ? (en ? "Shared" : "已共享") : en ? "Private" : "仅自己"}
                  </button>
                  <button type="button" onClick={() => void copyToWish(item)} className="btn-glass text-[11px]">
                    {en ? "→ Wish" : "转心愿"}
                  </button>
                  {item.category === "important_date" && (
                    <button type="button" onClick={() => void copyToAnniversary(item)} className="btn-glass text-[11px]">
                      {en ? "→ Date" : "转纪念日"}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void remove(item)}
                    className="p-1 opacity-60 hover:text-rose-500"
                    aria-label={en ? "Delete" : "删除"}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-semibold opacity-80">{en ? "Shared by partner" : "TA 共享的偏好"}</h4>
            {partnerShared.length === 0 ? (
              <p className="text-xs opacity-55">{en ? "No shared preferences yet." : "对方暂无共享的偏好。"}</p>
            ) : (
              partnerShared.map(item => (
                <div key={item.id} className="glass-light rounded-2xl p-3 text-xs flex flex-wrap items-center gap-2">
                  <input
                    type="checkbox"
                    checked={selectedForAi.includes(item.id)}
                    onChange={() => toggleAiId(item.id)}
                    className="accent-rose-400"
                  />
                  <div className="flex-1 min-w-[140px]">
                    <div className="font-medium">
                      <span className="text-[10px] opacity-60 mr-1.5">[{catName(item.category)}]</span>
                      {item.label}：{item.value}
                    </div>
                    {item.note && <p className="text-[11px] opacity-65 mt-0.5">{item.note}</p>}
                  </div>
                  <button type="button" onClick={() => void copyToWish(item)} className="btn-glass text-[11px]">
                    <Gift size={11} className="inline mr-1" />
                    {en ? "→ Wish" : "转心愿"}
                  </button>
                </div>
              ))
            )}
          </div>

          {selectedForAi.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={aiBusy}
                onClick={() => void askAiGift()}
                className="btn-glass text-xs inline-flex items-center gap-1"
              >
                <Sparkles size={13} />
                {aiBusy
                  ? en ? "Generating…" : "生成中…"
                  : en ? `AI gift ideas (${selectedForAi.length} selected)` : `AI 礼物建议（已选 ${selectedForAi.length} 项）`}
              </button>
            </div>
          )}

          {aiResult && (
            <div className="rounded-2xl bg-purple-500/10 border border-purple-400/30 p-3 text-xs whitespace-pre-wrap">
              {aiResult}
            </div>
          )}

          {error && <p role="alert" className="text-xs text-rose-500">{error}</p>}
        </div>
      )}
    </GlassCard>
  );
}
