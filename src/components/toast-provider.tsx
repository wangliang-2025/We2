"use client";

import { createContext, useContext, useCallback, useEffect, useState, type ReactNode } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, AlertCircle, CheckCircle, Info } from "lucide-react";
import { useI18n } from "@/i18n";

type Toast = {
  id: number;
  type: "error" | "success" | "info";
  message: string;
};

type ToastCtx = {
  toast: (type: Toast["type"], message: string) => void;
};

const ToastContext = createContext<ToastCtx | null>(null);
let toastId = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const { locale } = useI18n();
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = useCallback((type: Toast["type"], message: string) => {
    const id = ++toastId;
    setToasts((prev) => [...prev.slice(-4), { id, type, message }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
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
      <div className="fixed bottom-24 lg:bottom-6 left-1/2 -translate-x-1/2 z-[200] flex flex-col items-center gap-2 pointer-events-none px-4 w-full max-w-sm">
        <AnimatePresence>
          {toasts.map((t) => {
            const Icon = t.type === "error" ? AlertCircle : t.type === "success" ? CheckCircle : Info;
            const bg = t.type === "error" ? "from-rose-400/95 to-pink-500/95" : t.type === "success" ? "from-emerald-400/95 to-mint-500/95" : "from-sky-400/95 to-blue-500/95";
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
                <span className="max-w-[260px] line-clamp-2 leading-snug">{t.message}</span>
                <button aria-label={locale === "en" ? "Dismiss" : "关闭提示"} onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))} className="ml-1 p-0.5 rounded-full hover:bg-white/20 shrink-0">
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