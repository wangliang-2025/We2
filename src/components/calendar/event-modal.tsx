"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, Bell, MapPin, Trash2, X } from "lucide-react";
import { ModalLayer } from "@/components/ui/modal-layer";
import { useI18n } from "@/i18n";
import { useConfirm } from "@/components/confirm-provider";
import { request, RequestError } from "@/lib/api-client";
import { formatLocalInZone } from "@/lib/calendar";
import { store, type Place, type Wish } from "@/lib/storage";
import { cn } from "@/lib/utils";

export type CalendarEventDTO = {
  id: string;
  coupleId: string;
  authorId: string;
  kind: "meetup" | "date" | "birthday" | "other";
  title: string;
  allDay: boolean;
  eventDate: string;
  startAt: string | null;
  timezone: string | null;
  location: string | null;
  notes: string | null;
  status: "active" | "cancelled";
  wishId: string | null;
  placeId: string | null;
  version: number;
  myReminderOffsets: number[];
  wish?: { id: string; text: string; done: boolean } | null;
  place?: { id: string; name: string; type: string; visitDate: string | null } | null;
};

const KIND_OPTIONS = [
  { id: "meetup", emoji: "🚄", zh: "见面", en: "Meetup" },
  { id: "date", emoji: "🌸", zh: "约会", en: "Date" },
  { id: "birthday", emoji: "🎂", zh: "生日", en: "Birthday" },
  { id: "other", emoji: "📌", zh: "其他", en: "Other" },
] as const;

const OFFSET_PRESETS = [
  { value: 0, zh: "当天", en: "Same day" },
  { value: 1, zh: "前 1 天", en: "1d before" },
  { value: 7, zh: "前 7 天", en: "7d before" },
];

const COMMON_TZ = [
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Paris",
  "America/New_York",
  "America/Los_Angeles",
  "Australia/Sydney",
  "UTC",
];

function guessBrowserTz() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
  } catch {
    return "Asia/Shanghai";
  }
}

export function EventModal({
  initial,
  defaultDate,
  defaultKind = "date",
  onSaved,
  onClose,
}: {
  initial: CalendarEventDTO | null;
  defaultDate: string;
  defaultKind?: CalendarEventDTO["kind"];
  onSaved: (ev?: CalendarEventDTO) => void;
  onClose: () => void;
}) {
  const { locale } = useI18n();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const browserTz = guessBrowserTz();
  const initTz = initial?.timezone || browserTz;
  const initLocal = initial?.startAt ? formatLocalInZone(initial.startAt, initTz) : null;

  const [kind, setKind] = useState<CalendarEventDTO["kind"]>(initial?.kind ?? defaultKind);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [allDay, setAllDay] = useState(initial ? initial.allDay : defaultKind !== "meetup");
  const [eventDate, setEventDate] = useState(initLocal?.date ?? initial?.eventDate ?? defaultDate);
  const [localTime, setLocalTime] = useState(initLocal?.time ?? "18:00");
  const [timezone, setTimezone] = useState(initTz);
  const [location, setLocation] = useState(initial?.location ?? "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [wishId, setWishId] = useState(initial?.wishId ?? "");
  const [placeId, setPlaceId] = useState(initial?.placeId ?? "");
  const [offsets, setOffsets] = useState<number[]>(initial?.myReminderOffsets ?? [0, 1]);
  const [customOffset, setCustomOffset] = useState("");
  const [version, setVersion] = useState<number>(initial?.version ?? 1);
  const [status, setStatus] = useState<"active" | "cancelled">(initial?.status ?? "active");

  const [wishes, setWishes] = useState<Wish[]>([]);
  const [places, setPlaces] = useState<Place[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dstAmbiguous, setDstAmbiguous] = useState<{ earlierIso: string; laterIso: string } | null>(null);
  const [dstSuggested, setDstSuggested] = useState<{ suggestedLocalDate: string; suggestedLocalTime: string } | null>(null);
  const [conflictCurrent, setConflictCurrent] = useState<CalendarEventDTO | null>(null);

  useEffect(() => {
    setWishes(store.wishes.list());
    setPlaces(store.places.list());
  }, []);

  const tzOptions = Array.from(new Set([browserTz, timezone, ...COMMON_TZ]));

  const toggleOffset = (val: number) => {
    setOffsets(prev =>
      prev.includes(val) ? prev.filter(x => x !== val) : [...prev, val].sort((a, b) => a - b).slice(0, 5)
    );
  };

  const addCustomOffset = () => {
    const n = Number(customOffset);
    if (!Number.isInteger(n) || n < 0 || n > 365) {
      setError(en ? "Enter an integer between 0 and 365." : "请输入 0 到 365 的整数天数。");
      return;
    }
    if (!offsets.includes(n)) {
      setOffsets(prev => [...prev, n].sort((a, b) => a - b).slice(0, 5));
    }
    setCustomOffset("");
    setError("");
  };

  const loadCurrentFromServer = (ev: CalendarEventDTO) => {
    const tz = ev.timezone || browserTz;
    const local = ev.startAt ? formatLocalInZone(ev.startAt, tz) : null;
    setKind(ev.kind);
    setTitle(ev.title);
    setAllDay(ev.allDay);
    setEventDate(local?.date ?? ev.eventDate);
    if (local?.time) setLocalTime(local.time);
    setTimezone(tz);
    setLocation(ev.location ?? "");
    setNotes(ev.notes ?? "");
    setWishId(ev.wishId ?? "");
    setPlaceId(ev.placeId ?? "");
    setOffsets(ev.myReminderOffsets ?? [0, 1]);
    setVersion(ev.version);
    setStatus(ev.status);
    setConflictCurrent(null);
    setError("");
  };

  const submit = async (override?: { dstChoice?: "earlier" | "later"; nextStatus?: "active" | "cancelled" }) => {
    if (busy || !title.trim() || !eventDate) return;
    setBusy(true);
    setError("");
    setDstSuggested(null);
    if (!override?.dstChoice) setDstAmbiguous(null);
    const payload: Record<string, unknown> = {
      kind,
      title: title.trim(),
      allDay,
      eventDate,
      location: location.trim() || null,
      notes: notes.trim() || null,
      wishId: wishId || null,
      placeId: placeId || null,
      reminderOffsets: offsets,
      ...(override?.nextStatus ? { status: override.nextStatus } : {}),
    };
    if (!allDay) {
      payload.localDate = eventDate;
      payload.localTime = localTime;
      payload.timezone = timezone;
      if (override?.dstChoice) payload.dstChoice = override.dstChoice;
    }
    if (initial) payload.baseVersion = version;

    try {
      const saved = await request<CalendarEventDTO>(
        initial ? `/api/calendar/events/${initial.id}` : "/api/calendar/events",
        {
          method: initial ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        }
      );
      window.dispatchEvent(new Event("ld:storage"));
      onSaved(saved);
      onClose();
    } catch (err) {
      if (err instanceof RequestError) {
        if (err.code === "DST_NONEXISTENT" && err.details && typeof err.details === "object") {
          const d = err.details as { suggestedLocalDate?: string; suggestedLocalTime?: string };
          if (d.suggestedLocalDate && d.suggestedLocalTime) {
            setDstSuggested({ suggestedLocalDate: d.suggestedLocalDate, suggestedLocalTime: d.suggestedLocalTime });
          }
        } else if (err.code === "DST_AMBIGUOUS" && err.details && typeof err.details === "object") {
          const d = err.details as { earlierIso?: string; laterIso?: string };
          if (d.earlierIso && d.laterIso) {
            setDstAmbiguous({ earlierIso: d.earlierIso, laterIso: d.laterIso });
          }
        } else if (err.code === "CONFLICT" && err.details && typeof err.details === "object") {
          const d = err.details as { current?: CalendarEventDTO };
          if (d.current) setConflictCurrent(d.current);
        }
      }
      setError(err instanceof Error ? err.message : en ? "Save failed" : "保存失败");
    } finally {
      setBusy(false);
    }
  };

  const toggleCancelStatus = async () => {
    if (!initial || busy) return;
    const nextStatus = status === "active" ? "cancelled" : "active";
    const msg =
      nextStatus === "cancelled"
        ? en
          ? "Cancel this shared event? Queued reminders will be revoked."
          : "确定取消这个共同日程吗？已排队的提醒会被撤销，日程仍保留变更提示。"
        : en
          ? "Restore this event?"
          : "恢复这个日程为有效状态？";
    if (!(await askConfirm(msg))) return;
    await submit({ nextStatus });
  };

  const remove = async () => {
    if (!initial || busy) return;
    if (!(await askConfirm(en ? "Delete this event permanently?" : "确定删除这个日程吗？已排队的提醒将同时撤销。"))) return;
    setBusy(true);
    setError("");
    try {
      await request(`/api/calendar/events/${initial.id}`, { method: "DELETE" });
      window.dispatchEvent(new Event("ld:storage"));
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : en ? "Delete failed" : "删除失败");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalLayer
      onClose={onClose}
      busy={busy}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <motion.div
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={{ type: "spring", duration: 0.35 }}
        className="glass-strong glass-highlight rounded-t-3xl sm:rounded-3xl p-5 max-w-md w-full max-h-[90dvh] overflow-y-auto space-y-3"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-lg">
            {initial ? (en ? "Edit shared event" : "编辑共同日程") : en ? "New shared event" : "新建共同日程"}
          </h2>
          <button disabled={busy} onClick={onClose} className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10" aria-label={en ? "Close" : "关闭"}>
            <X size={20} />
          </button>
        </div>

        {conflictCurrent && (
          <div className="rounded-2xl bg-amber-500/15 border border-amber-400/40 p-3 text-xs space-y-2">
            <div className="flex items-center gap-1.5 font-medium text-amber-700 dark:text-amber-300">
              <AlertTriangle size={14} />
              {en ? "Partner updated this event" : "对方刚修改了该日程（冲突）"}
            </div>
            <p className="opacity-80">
              {en ? "Latest:" : "服务器当前版本："} {conflictCurrent.title} · {conflictCurrent.eventDate} · v{conflictCurrent.version}
              {conflictCurrent.status === "cancelled" ? (en ? " (Cancelled)" : "（已取消）") : ""}
            </p>
            <button type="button" className="btn-glass text-xs" onClick={() => loadCurrentFromServer(conflictCurrent)}>
              {en ? "Load latest version" : "载入最新服务器版本"}
            </button>
          </div>
        )}

        <div className="grid grid-cols-4 gap-2">
          {KIND_OPTIONS.map(k => (
            <button
              key={k.id}
              type="button"
              onClick={() => setKind(k.id)}
              className={cn(
                "rounded-2xl py-2 px-1 text-xs flex flex-col items-center gap-0.5 transition-all",
                kind === k.id
                  ? "bg-gradient-to-br from-rose-400 to-pink-400 text-white shadow-md"
                  : "bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20"
              )}
            >
              <span className="text-base">{k.emoji}</span>
              <span>{en ? k.en : k.zh}</span>
            </button>
          ))}
        </div>

        <input
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder={en ? "Event title (e.g. Weekend meetup)" : "标题（例如：周末见面 / 一起吃火锅）"}
          className="input-glass"
          maxLength={120}
          data-initial-focus=""
        />

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setAllDay(true)}
            className={cn(
              "px-3 py-1.5 rounded-full transition-all",
              allDay ? "bg-rose-400 text-white" : "glass-light"
            )}
          >
            {en ? "All day" : "全天"}
          </button>
          <button
            type="button"
            onClick={() => setAllDay(false)}
            className={cn(
              "px-3 py-1.5 rounded-full transition-all",
              !allDay ? "bg-rose-400 text-white" : "glass-light"
            )}
          >
            {en ? "Specific time" : "具体时刻"}
          </button>
        </div>

        <div className={cn("grid gap-2", allDay ? "grid-cols-1" : "grid-cols-2")}>
          <input
            type="date"
            value={eventDate}
            onChange={e => setEventDate(e.target.value)}
            className="input-glass text-sm"
          />
          {!allDay && (
            <input
              type="time"
              value={localTime}
              onChange={e => setLocalTime(e.target.value)}
              className="input-glass text-sm"
            />
          )}
        </div>

        {!allDay && (
          <label className="block space-y-1">
            <span className="text-[11px] opacity-70">{en ? "Event time zone" : "创建时区（跨时区自动换算并保留创建时区）"}</span>
            <select value={timezone} onChange={e => setTimezone(e.target.value)} className="input-glass text-xs">
              {tzOptions.map(tz => (
                <option key={tz} value={tz}>{tz}</option>
              ))}
            </select>
          </label>
        )}

        {dstSuggested && (
          <div className="rounded-2xl bg-sky-500/15 border border-sky-400/40 p-3 text-xs space-y-2">
            <p>
              {en
                ? `This local time does not exist due to DST spring-forward. Suggested: ${dstSuggested.suggestedLocalDate} ${dstSuggested.suggestedLocalTime}`
                : `该时间在夏令时切换时不存在。建议改为：${dstSuggested.suggestedLocalDate} ${dstSuggested.suggestedLocalTime}`}
            </p>
            <button
              type="button"
              className="btn-glass text-xs"
              onClick={() => {
                setEventDate(dstSuggested.suggestedLocalDate);
                setLocalTime(dstSuggested.suggestedLocalTime);
                setDstSuggested(null);
                setError("");
              }}
            >
              {en ? "Use suggested time" : "使用建议时间"}
            </button>
          </div>
        )}

        {dstAmbiguous && (
          <div className="rounded-2xl bg-amber-500/15 border border-amber-400/40 p-3 text-xs space-y-2">
            <p>
              {en
                ? "This local time occurs twice due to DST fall-back. Choose which moment:"
                : "该时间在夏令时结束时重复出现，请选择具体时刻："}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-glass text-xs" onClick={() => void submit({ dstChoice: "earlier" })}>
                {en ? "Earlier" : "较早一次"} ({new Date(dstAmbiguous.earlierIso).toISOString().slice(11, 16)} UTC)
              </button>
              <button type="button" className="btn-glass text-xs" onClick={() => void submit({ dstChoice: "later" })}>
                {en ? "Later" : "较晚一次"} ({new Date(dstAmbiguous.laterIso).toISOString().slice(11, 16)} UTC)
              </button>
            </div>
          </div>
        )}

        <div className="relative">
          <MapPin size={14} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
          <input
            value={location}
            onChange={e => setLocation(e.target.value)}
            placeholder={en ? "City or venue (optional)" : "城市或地点（可选）"}
            className="input-glass pl-8 text-sm"
            maxLength={120}
          />
        </div>

        <textarea
          value={notes}
          onChange={e => setNotes(e.target.value)}
          placeholder={en ? "Notes (optional)" : "备注（可选）"}
          className="input-glass min-h-[60px] resize-none text-sm"
          maxLength={2000}
        />

        {(wishes.length > 0 || places.length > 0) && (
          <div className="grid sm:grid-cols-2 gap-2">
            {wishes.length > 0 && (
              <select value={wishId} onChange={e => setWishId(e.target.value)} className="input-glass text-xs">
                <option value="">{en ? "Link wish (optional)" : "关联心愿（可选）"}</option>
                {wishes.map(w => (
                  <option key={w.id} value={w.id}>{w.text}</option>
                ))}
              </select>
            )}
            {places.length > 0 && (
              <select value={placeId} onChange={e => setPlaceId(e.target.value)} className="input-glass text-xs">
                <option value="">{en ? "Link place (optional)" : "关联足迹（可选）"}</option>
                {places.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.type === "visited" ? (en ? "visited" : "去过") : en ? "wishlist" : "想去"})
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] opacity-75">
            <Bell size={12} />
            {en ? "My reminder offsets (per-person)" : "我的提醒时间（按人独立生效）"}
          </div>
          <div className="flex flex-wrap gap-1.5 items-center">
            {OFFSET_PRESETS.map(p => (
              <button
                key={p.value}
                type="button"
                onClick={() => toggleOffset(p.value)}
                className={cn(
                  "px-2.5 py-1 rounded-full text-[11px] transition-all",
                  offsets.includes(p.value)
                    ? "bg-rose-400/90 text-white"
                    : "glass-light hover:bg-white/60 dark:hover:bg-white/20"
                )}
              >
                {en ? p.en : p.zh}
              </button>
            ))}
            {offsets
              .filter(v => !OFFSET_PRESETS.some(p => p.value === v))
              .map(v => (
                <button
                  key={v}
                  type="button"
                  onClick={() => toggleOffset(v)}
                  className="px-2.5 py-1 rounded-full text-[11px] bg-rose-400/90 text-white"
                >
                  {en ? `${v}d before ×` : `前 ${v} 天 ×`}
                </button>
              ))}
          </div>
          <div className="flex gap-1.5 items-center">
            <input
              type="number"
              min={0}
              max={365}
              value={customOffset}
              onChange={e => setCustomOffset(e.target.value)}
              placeholder={en ? "Custom days" : "自定义提前天数"}
              className="input-glass text-xs py-1.5 flex-1"
            />
            <button type="button" onClick={addCustomOffset} className="btn-glass text-xs">
              {en ? "Add" : "添加"}
            </button>
          </div>
          <p className="text-[10px] opacity-55">
            {en ? "Enable 'Calendar events' in Settings → Notifications to receive pushes." : "需在「设置 → 通知与 AI」开启共同日程提醒才会发送外部推送。"}
          </p>
        </div>

        {error && <p role="alert" className="text-xs text-rose-500">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          {initial ? (
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={toggleCancelStatus}
                className="btn-glass text-xs text-amber-600 dark:text-amber-300"
              >
                {status === "active" ? (en ? "Cancel event" : "取消日程") : en ? "Restore" : "恢复日程"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={remove}
                className="btn-glass text-xs text-rose-500 inline-flex items-center gap-1"
              >
                <Trash2 size={12} /> {en ? "Delete" : "删除"}
              </button>
            </div>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={onClose} className="btn-glass text-sm">
              {en ? "Close" : "取消"}
            </button>
            <button
              type="button"
              disabled={busy || !title.trim() || !eventDate}
              onClick={() => void submit()}
              className="btn-macaron text-sm"
            >
              {busy ? (en ? "Saving…" : "保存中…") : en ? "Save" : "保存"}
            </button>
          </div>
        </div>
      </motion.div>
    </ModalLayer>
  );
}
