"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { api, RequestError } from "@/lib/api-client";
import { hydrateFromServer, resetStore, store } from "@/lib/storage";
import { pauseOutboxForAuth } from "@/lib/offline-store";
import { flushOutboxQueue } from "@/lib/outbox";
import { useI18n } from "@/i18n";

const PUBLIC_PATHS = ["/login", "/register", "/join", "/offline"];
const FALLBACK_INTERVAL_DISCONNECTED = 30_000; // SSE 掉线时 30 秒兜底轮询
const FALLBACK_INTERVAL_CONNECTED = 120_000;   // SSE 正常在线时 120 秒低频心跳核对
const SSE_DEBOUNCE_MS = 400;                   // SSE 事件去抖，避免批量事件频繁刷

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { locale, t } = useI18n();
  const en = locale === "en";
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const isPublic = PUBLIC_PATHS.includes(pathname);
  const myIdRef = useRef<string | null>(null);

  // 动态同步浏览器标签页标题未读数，便于后台挂起时第一时间察觉新消息
  useEffect(() => {
    if (isPublic) {
      document.title = `${t("app.name")} · Our Little Home`;
      return;
    }
    const updateTitle = () => {
      const base = `${t("app.name")} · Our Little Home`;
      const count = pathname === "/chat" ? 0 : store.unreadCount();
      document.title = count > 0 ? `(${count > 99 ? "99+" : count}) ${base}` : base;
    };
    updateTitle();
    window.addEventListener("ld:storage", updateTitle);
    return () => window.removeEventListener("ld:storage", updateTitle);
  }, [isPublic, pathname, t]);

  useEffect(() => {
    if (isPublic) {
      resetStore();
      setReady(false);
      setFailed(false);
      return;
    }
    try { localStorage.removeItem("ld_cache"); } catch {}
    let alive = true;
    let es: EventSource | null = null;
    let sseConnectedOnce = false;
    let retryTimer: ReturnType<typeof setInterval> | undefined;
    let reminderTimer: ReturnType<typeof setInterval> | undefined;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const expired = () => {
      if (!alive) return;
      alive = false;
      es?.close();
      const uid = store.myId(), cid = store.coupleId();
      if (uid && cid) void pauseOutboxForAuth(uid, cid);
      resetStore();
      setReady(false);
      router.replace("/login");
    };
    const sessionChanged = (event: StorageEvent) => {
      if (event.key !== "ld_session_change" || !alive) return;
      alive = false;
      es?.close();
      resetStore();
      setReady(false);
      window.location.reload();
    };
    const handleError = (err: unknown) => {
      if (!alive) return;
      if (err instanceof RequestError && err.status === 401) expired();
      else if (!store.isLoggedIn()) setFailed(true);
    };
    const scheduleHydrate = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        hydrateFromServer().catch(handleError);
      }, SSE_DEBOUNCE_MS);
    };

    const scheduleNextPoll = () => {
      if (!alive) return;
      if (pollTimer) clearTimeout(pollTimer);
      const delay =
        es && es.readyState === EventSource.OPEN
          ? FALLBACK_INTERVAL_CONNECTED
          : FALLBACK_INTERVAL_DISCONNECTED;
      pollTimer = setTimeout(() => {
        if (!alive) return;
        if (store.isLoggedIn() && document.visibilityState === "visible") {
          hydrateFromServer().catch(handleError);
        }
        scheduleNextPoll();
      }, delay);
    };

    const connectSSE = () => {
      if (!alive) return;
      try {
        es = new EventSource("/api/events");
        es.addEventListener("hello", (ev) => {
          store.setPartnerOnline(JSON.parse(ev.data).partnerOnline);
          // 首次建连紧随 init() 的 hydrateFromServer()，无需立刻二次全量拉取；仅断线重连后补拉
          if (sseConnectedOnce) {
            scheduleHydrate();
          } else {
            sseConnectedOnce = true;
          }
          scheduleNextPoll();
        });
        es.onmessage = (ev) => {
          try {
            const event = JSON.parse(ev.data);
            if (event.type === "ping") return;
            if (event.type === "draw") {
              window.dispatchEvent(new CustomEvent("ld:draw", { detail: event.payload }));
              return;
            }
            if (event.type === "typing") {
              window.dispatchEvent(
                new CustomEvent("ld:typing", {
                  detail: { actorId: event.actorId, name: event.payload?.name },
                })
              );
              return;
            }

            if (event.type === "status" && event.payload?.online !== undefined) {
              store.setPartnerOnline(event.payload.online);
              return;
            }

            if (event.type === "message" && event.payload?.id) {
              hydrateFromServer().catch(handleError);
              return;
            }

            if (!event.payload?.notify) scheduleHydrate();

            // 收到给自己的通知 → 弹浏览器通知
            const notify = event?.payload?.notify;
            const notifyTo = event?.payload?.notifyTo;
            if (
              notify &&
              notifyTo &&
              myIdRef.current &&
              notifyTo === myIdRef.current &&
              typeof window !== "undefined" &&
              "Notification" in window &&
              Notification.permission === "granted" &&
              document.visibilityState !== "visible"
            ) {
              try {
                const n = new Notification(notify.title, {
                  body: notify.body,
                  tag: notify.tag,
                });
                n.onclick = () => {
                  window.focus();
                  if (notify.url) window.location.href = notify.url;
                  n.close();
                };
              } catch {}
            }
          } catch {}
        };
        es.onerror = () => {
          store.setPartnerOnline(false);
          scheduleNextPoll();
          if (es?.readyState === EventSource.CLOSED) scheduleHydrate();
        };
      } catch (e) {
        console.warn("SSE connect failed, fallback to polling", e);
      }
    };

    const init = async () => {
      try {
        await hydrateFromServer();
        if (!alive) return;
        myIdRef.current = store.myId();
        setReady(true);
        void flushOutboxQueue();

        connectSSE();
        const checkDates = () => api.checkDates().catch(handleError);
        void checkDates();
        reminderTimer = setInterval(checkDates, 6 * 3600_000);
        retryTimer = setInterval(() => { if (alive && !document.hidden) void api.retryDue().catch(handleError); }, 60000);

        scheduleNextPoll();
      } catch (err) {
        handleError(err);
      }
    };

    window.addEventListener("storage", sessionChanged);
    window.addEventListener("ld:expired", expired);
    init();

    const onVis = () => {
      if (document.visibilityState === "visible" && store.isLoggedIn()) {
        hydrateFromServer().then(() => flushOutboxQueue()).catch(handleError);
      }
    };
    const onOnline = () => {
      if (store.isLoggedIn()) {
        hydrateFromServer().then(() => flushOutboxQueue()).catch(handleError);
      }
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("online", onOnline);

    return () => {
      alive = false;
      window.removeEventListener("storage", sessionChanged);
      window.removeEventListener("ld:expired", expired);
      window.removeEventListener("online", onOnline);
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(reminderTimer);
      clearInterval(retryTimer);
      if (pollTimer) clearTimeout(pollTimer);
      if (es) es.close();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [isPublic, router]);

  if (!ready && !isPublic) {
    return (
      <div className="fixed inset-0 grid place-items-center px-4">
        <div className="glass-strong glass-highlight rounded-3xl px-8 py-6 flex items-center gap-3 shadow-glass-lg">
          {failed ? (
            <button type="button" className="btn-glass text-sm" onClick={() => window.location.reload()}>
              {en ? "Failed to load, tap to retry" : "加载失败，点击重试"}
            </button>
          ) : (
            <>
              <div className="w-2.5 h-2.5 rounded-full bg-rose-400 animate-pulse-soft shadow-glow" />
              <span className="text-sm opacity-75">
                {en ? "Opening your little home…" : "正在打开你们的小屋…"}
              </span>
            </>
          )}
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
