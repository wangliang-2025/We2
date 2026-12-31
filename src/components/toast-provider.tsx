"use client";

import { createContext, useContext, useCallback, useEffect, useState, type ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, AlertCircle, CheckCircle, Info, RotateCcw } from "lucide-react";
import { useI18n } from "@/i18n";
import { request } from "@/lib/api-client";
import { hydrateFromServer } from "@/lib/storage";

export type ToastAction = {
  label: string;
  onClick: () => void | Promise<void>;
};

export type ToastOptions = {
  action?: ToastAction;
  durationMs?: number;
};

type Toast = {
  id: number;
  type: "error" | "success" | "info";
  message: string;
  action?: ToastAction;
};

type ToastCtx = {
  toast: (type: Toast["type"], message: string, options?: ToastOptions) => void;
};

const ToastContext = createContext<ToastCtx | null>(null);
let toastId = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const { locale } = useI18n();
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback((type: Toast["type"], message: string, options?: ToastOptions) => {
    const id = ++toastId;
    setToasts((prev) => [...prev.slice(-4), { id, type, message, action: options?.action }]);
    const duration = options?.durationMs ?? (options?.action ? 5500 : 4000);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), duration);
  }, []);

  useEffect(() => {
    const onError = (e: Event) => {
      const detail = (e as CustomEvent<{ message: string }>).detail;
      addToast("error", detail.message || "同步失败");
    };
    window.addEventListener("ld:error", onError);
    return () => window.removeEventListener("ld:error", onError);
  }, [addToast]);

  return (
    <ToastContext.Provider value={{ toast: addToast }}>
      {children}
      <div className="fixed bottom-24 lg:bottom-auto lg:top-5 left-1/2 -translate-x-1/2 lg:left-auto lg:right-6 lg:translate-x-0 z-[200] flex flex-col items-center lg:items-end gap-2 pointer-events-none px-4 lg:px-0 w-full max-w-sm">
        <AnimatePresence>
          {toasts.map((t) => {
            const Icon = t.type === "error" ? AlertCircle : t.type === "success" ? CheckCircle : Info;
            const bg =
              t.type === "error"
                ? "from-rose-400/95 to-pink-500/95"
                : t.type === "success"
                  ? "from-emerald-400/95 to-mint-500/95"
                  : "from-sky-400/95 to-blue-500/95";
            return (
              <motion.div
                key={t.id}
                role="status"
                initial={{ opacity: 0, y: 20, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.95 }}
                className={`pointer-events-auto flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-gradient-to-r ${bg} glass-highlight text-white text-sm font-medium shadow-glow backdrop-blur-md`}
              >
                <Icon size={14} className="shrink-0" />
                <span className="max-w-[220px] line-clamp-2 leading-snug">{t.message}</span>
                {t.action && (
                  <button
                    type="button"
                    onClick={() => {
                      const act = t.action;
                      dismiss(t.id);
                      void act?.onClick();
                    }}
                    className="ml-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/25 hover:bg-white/35 text-xs font-semibold shrink-0 transition-colors"
                  >
                    <RotateCcw size={11} />
                    {t.action.label}
                  </button>
                )}
                <button
                  aria-label={locale === "en" ? "Dismiss" : "关闭提示"}
                  onClick={() => dismiss(t.id)}
                  className="ml-0.5 p-0.5 rounded-full hover:bg-white/20 shrink-0"
                >
                  <X size={12} />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside ToastProvider");
  return ctx;
}

export function useUndoToast() {
  const { toast } = useToast();
  const { locale } = useI18n();
  const en = locale === "en";
  return useCallback(
    (originalId: string, label?: string) => {
      toast("info", label ?? (en ? "Moved to Trash" : "已移入回收站"), {
        durationMs: 5500,
        action: {
          label: en ? "Undo" : "撤销",
          onClick: async () => {
            try {
              await request("/api/trash", {
                method: "POST",
                body: JSON.stringify({ action: "restore", originalId }),
              });
              await hydrateFromServer();
              toast("success", en ? "Restored" : "已撤销删除");
            } catch (err) {
              toast("error", err instanceof Error ? err.message : en ? "Undo failed" : "撤销失败");
            }
          },
        },
      });
    },
    [en, toast]
  );
}
