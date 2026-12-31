"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CalendarHeart, CheckCircle2, MapPin, Pencil, Plus, Train } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { ModalPresence } from "@/components/ui/modal-layer";
import { useI18n } from "@/i18n";
import { useToast } from "@/components/toast-provider";
import { useConfirm } from "@/components/confirm-provider";
import { request } from "@/lib/api-client";
import { formatLocalInZone } from "@/lib/calendar";
import { EventModal, type CalendarEventDTO } from "@/components/calendar/event-modal";

type NextMeetupResponse = {
  meetup: CalendarEventDTO | null;
  state: "none" | "upcoming" | "today" | "arrived";
  remainingMs: number | null;
  daysLeft: number | null;
  serverNow: string;
  homeTimezone: string;
};

function formatDuration(ms: number, en: boolean) {
  const safe = Math.max(0, ms);
  const totalMin = Math.floor(safe / 60_000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (en) return `${days}d ${hours}h ${mins}m`;
  return `${days} 天 ${hours} 时 ${mins} 分`;
}

export function MeetupCountdown() {
  const { locale } = useI18n();
  const { toast } = useToast();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const [data, setData] = useState<NextMeetupResponse | null>(null);
  const [editing, setEditing] = useState<CalendarEventDTO | null | undefined>(undefined);
  const [clockOffset, setClockOffset] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const res = await request<NextMeetupResponse>("/api/calendar/next-meetup");
      setData(res);
      setClockOffset(Date.parse(res.serverNow) - Date.now());
      setNowTick(Date.now());
    } catch {
      // 首页不因网络瞬断阻塞其他卡片
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => setNowTick(Date.now()), 30_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    const onSync = () => void load();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("ld:storage", onSync);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("ld:storage", onSync);
    };
  }, [load]);

  const confirmVisited = async () => {
    if (!data?.meetup?.id || !data.meetup.place) return;
    if (!(await askConfirm({ message: en ? "Confirm you visited this place?" : `确认已经到访「${data.meetup.place.name}」并记入足迹吗？`, tone: "default" }))) return;
    try {
      await request(`/api/calendar/events/${data.meetup.id}/confirm-visit`, { method: "POST" });
      toast("success", en ? "Marked as visited!" : "已确认到访并记入足迹");
      window.dispatchEvent(new Event("ld:storage"));
      void load();
    } catch (err) {
      toast("error", err instanceof Error ? err.message : en ? "Failed" : "操作失败");
    }
  };

  const meetup = data?.meetup;
  const serverNowMs = nowTick + clockOffset;
  const dynamicRemainingMs =
    meetup && !meetup.allDay && meetup.startAt
      ? Math.max(0, Date.parse(meetup.startAt) - serverNowMs)
      : null;
  const effectiveState =
    meetup && !meetup.allDay && meetup.startAt && dynamicRemainingMs === 0
      ? "arrived"
      : data?.state ?? "none";

  const today = new Date().toISOString().slice(0, 10);
  const homeTime = meetup?.startAt && data?.homeTimezone
    ? formatLocalInZone(meetup.startAt, data.homeTimezone)
    : null;

  return (
    <>
      <GlassCard variant="strong" className="relative p-5 overflow-hidden">
        <div
          className="absolute -top-12 -right-12 w-40 h-40 rounded-full pointer-events-none opacity-45"
          style={{
            background: "radial-gradient(circle, #FFD4E5 0%, transparent 70%)",
            filter: "blur(22px)",
          }}
        />
        <div className="flex items-center justify-between gap-2 mb-3 relative">
          <div className="flex items-center gap-2 text-sm font-medium opacity-80">
            <Train size={16} className="text-rose-400" />
            {en ? "Next Meetup" : "下次见面"}
          </div>
          <div className="flex items-center gap-1.5">
            {meetup && (
              <button
                type="button"
                onClick={() => setEditing(meetup)}
                className="p-1.5 rounded-full hover:bg-white/40 dark:hover:bg-white/10 opacity-70 hover:opacity-100"
                aria-label={en ? "Edit meetup" : "编辑见面"}
              >
                <Pencil size={13} />
              </button>
            )}
            <Link
              href="/anniversary?tab=calendar"
              className="text-[11px] opacity-70 hover:opacity-100 inline-flex items-center gap-1"
            >
              <CalendarHeart size={13} />
              {en ? "Calendar" : "共同日历"}
            </Link>
          </div>
        </div>

        {meetup ? (
          <div className="space-y-2 relative">
            {effectiveState === "arrived" ? (
              <div className="text-2xl font-bold text-gradient-warm">
                {en ? "It's time to meet!" : "已到约定时间"}
              </div>
            ) : effectiveState === "today" ? (
              <div className="text-2xl font-bold text-gradient-warm">
                {en ? "Meeting today!" : "今天见面啦"}
              </div>
            ) : dynamicRemainingMs !== null ? (
              <div className="text-2xl sm:text-3xl font-bold text-gradient-warm tabular-nums">
                {formatDuration(dynamicRemainingMs, en)}
              </div>
            ) : (
              <div className="flex items-baseline gap-2">
                <span className="text-4xl font-bold text-gradient-warm tabular-nums">
                  {Math.max(0, data?.daysLeft ?? 0)}
                </span>
                <span className="text-sm opacity-70">{en ? "days" : "天"}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs opacity-80">
              <span className="font-medium">{meetup.title}</span>
              <span className="tabular-nums">
                {meetup.eventDate}
                {homeTime ? ` ${homeTime.time}` : ""}
              </span>
              {meetup.location && (
                <span className="inline-flex items-center gap-0.5">
                  <MapPin size={11} /> {meetup.location}
                </span>
              )}
            </div>

            {effectiveState === "arrived" && meetup.place?.type === "wishlist" && (
              <button
                type="button"
                onClick={() => void confirmVisited()}
                className="btn-glass text-xs inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-300"
              >
                <CheckCircle2 size={13} />
                {en ? `Confirm visited: ${meetup.place.name}` : `确认已到访「${meetup.place.name}」`}
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 py-1 relative">
            <p className="text-sm opacity-70">
              {en ? "No upcoming meetup planned yet." : "还没约好下次见面的日子。"}
            </p>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="btn-glass text-xs inline-flex items-center gap-1"
            >
              <Plus size={13} />
              {en ? "Plan meetup" : "约好下次见面"}
            </button>
          </div>
        )}
      </GlassCard>

      <ModalPresence>
        {editing !== undefined && (
          <EventModal
            initial={editing}
            defaultDate={today}
            defaultKind="meetup"
            onSaved={() => void load()}
            onClose={() => setEditing(undefined)}
          />
        )}
      </ModalPresence>
    </>
  );
}
