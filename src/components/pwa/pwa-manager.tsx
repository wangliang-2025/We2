"use client";

import { useEffect, useState } from "react";
import { RefreshCw, WifiOff, X } from "lucide-react";
import { flushAutosaveFields } from "@/components/ui/autosave-field";
import { useToast } from "@/components/toast-provider";
import { useI18n } from "@/i18n";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

declare global {
  interface Window {
    __we2InstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

export function PwaManager() {
  const { locale } = useI18n();
  const { toast } = useToast();
  const en = locale === "en";
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [updating, setUpdating] = useState(false);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    setOffline(!navigator.onLine);
    const onOffline = () => setOffline(true);
    const onOnline = () => {
      setOffline(false);
      toast("success", en ? "Back online" : "网络已恢复");
    };
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      window.__we2InstallPrompt = e as BeforeInstallPromptEvent;
      window.dispatchEvent(new Event("we2:install-available"));
    };
    const onInstalled = () => {
      window.__we2InstallPrompt = null;
      window.dispatchEvent(new Event("we2:install-available"));
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);

    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then(reg => {
          if (reg.waiting) setWaitingWorker(reg.waiting);
          reg.addEventListener("updatefound", () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener("statechange", () => {
              if (installing.state === "installed" && navigator.serviceWorker.controller) {
                setWaitingWorker(installing);
              }
            });
          });
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [en, toast]);

  const applyUpdate = async () => {
    if (!waitingWorker || updating) return;
    setUpdating(true);
    try {
      await flushAutosaveFields();
    } catch {}
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      window.location.reload();
    }, { once: true });
    setTimeout(() => window.location.reload(), 1200);
  };

  return (
    <>
      {offline && (
        <div
          role="status"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-[180] glass-strong glass-highlight rounded-full px-4 py-1.5 shadow-glow flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300"
        >
          <WifiOff size={13} className="shrink-0" />
          <span>{en ? "Offline — changes will sync when reconnected" : "当前网络已断开，部分操作将在联网后同步"}</span>
        </div>
      )}
      {waitingWorker && (
        <div
          role="status"
          className="fixed bottom-24 lg:bottom-6 right-4 left-4 sm:left-auto z-50 glass-strong glass-highlight rounded-2xl p-3 shadow-glow flex items-center gap-3 text-xs max-w-sm ml-auto"
        >
          <RefreshCw size={15} className="text-rose-400 shrink-0" />
          <span className="flex-1">
            {en ? "A new version is ready. Save before updating." : "发现新版本，保存当前内容后可安全更新。"}
          </span>
          <button
            type="button"
            disabled={updating}
            onClick={() => void applyUpdate()}
            className="btn-macaron text-[11px] px-3 py-1 shrink-0"
          >
            {updating ? (en ? "Updating…" : "更新中…") : en ? "Save & Update" : "保存后更新"}
          </button>
          <button
            type="button"
            aria-label={en ? "Dismiss" : "稍后"}
            onClick={() => setWaitingWorker(null)}
            className="p-1 opacity-60 hover:opacity-100"
          >
            <X size={13} />
          </button>
        </div>
      )}
    </>
  );
}
