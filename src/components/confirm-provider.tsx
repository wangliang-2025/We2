"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, HelpCircle } from "lucide-react";
import { ModalLayer, ModalPresence } from "@/components/ui/modal-layer";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

export type ConfirmOptions = {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  tone?: "danger" | "default";
};

type ConfirmInput = string | ConfirmOptions;

type ConfirmFn = (input: ConfirmInput) => Promise<boolean>;

type ActiveConfirm = ConfirmOptions & { id: number };

const ConfirmContext = createContext<ConfirmFn | null>(null);

let seq = 0;

function inferDanger(message: string): boolean {
  return /(删除|清除|丢弃|退出|撤销|注销|取消|移除|覆盖|delete|remove|clear|discard|sign out|cancel|reset|permanently)/i.test(
    message
  );
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const { locale } = useI18n();
  const en = locale === "en";
  const [active, setActive] = useState<ActiveConfirm | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);

  const settle = useCallback((value: boolean) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setActive(null);
    resolve?.(value);
  }, []);

  const confirm = useCallback<ConfirmFn>((input) => {
    if (resolverRef.current) {
      resolverRef.current(false);
      resolverRef.current = null;
    }
    const opts: ConfirmOptions =
      typeof input === "string"
        ? { message: input, tone: inferDanger(input) ? "danger" : "default" }
        : { tone: input.tone ?? (inferDanger(input.message) ? "danger" : "default"), ...input };

    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
      setActive({ ...opts, id: ++seq });
    });
  }, []);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <ModalPresence>
        {active && (
          <ModalLayer
            key={`confirm-${active.id}`}
            onClose={() => settle(false)}
            className="fixed inset-0 z-[190] bg-black/50 backdrop-blur-md flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 8 }}
              transition={{ type: "spring", stiffness: 420, damping: 30 }}
              onClick={(e) => e.stopPropagation()}
              className="glass-strong glass-highlight rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-glass-lg"
            >
              <div className="flex items-start gap-3">
                <div
                  className={cn(
                    "w-10 h-10 rounded-2xl shrink-0 grid place-items-center shadow-sm",
                    active.tone === "danger"
                      ? "bg-gradient-to-br from-rose-200 to-pink-300 dark:from-rose-900/60 dark:to-pink-900/50 text-rose-600 dark:text-rose-300"
                      : "bg-gradient-to-br from-purple-200 to-sky-200 dark:from-purple-900/50 dark:to-sky-900/50 text-purple-600 dark:text-purple-200"
                  )}
                >
                  {active.tone === "danger" ? <AlertTriangle size={18} /> : <HelpCircle size={18} />}
                </div>
                <div className="min-w-0 flex-1 pt-0.5">
                  <h3 className="font-bold text-base leading-snug">
                    {active.title ?? (en ? "Please confirm" : "请确认")}
                  </h3>
                  <p className="text-sm opacity-80 mt-1.5 leading-relaxed whitespace-pre-wrap break-words">
                    {active.message}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  data-initial-focus
                  onClick={() => settle(false)}
                  className="btn-glass text-sm px-4 py-2"
                >
                  {active.cancelText ?? (en ? "Cancel" : "取消")}
                </button>
                <button
                  type="button"
                  onClick={() => settle(true)}
                  className={cn(
                    "text-sm px-5 py-2 rounded-full font-semibold text-white transition-all active:scale-95",
                    active.tone === "danger"
                      ? "bg-gradient-to-r from-rose-500 to-pink-500 shadow-[0_4px_16px_rgba(244,63,94,0.38)] hover:brightness-105"
                      : "btn-macaron py-2"
                  )}
                >
                  {active.confirmText ?? (en ? "Confirm" : "确定")}
                </button>
              </div>
            </motion.div>
          </ModalLayer>
        )}
      </ModalPresence>
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): ConfirmFn {
  const fn = useContext(ConfirmContext);
  if (!fn) throw new Error("useConfirm must be used inside ConfirmProvider");
  return fn;
}
