"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { Delete, Heart, Lock, LogOut, ShieldCheck } from "lucide-react";
import { useI18n } from "@/i18n";
import { api } from "@/lib/api-client";
import { resetStore } from "@/lib/storage";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "we2_privacy_lock_v1";
const PUBLIC_PATHS = ["/login", "/register", "/join", "/offline"];

export type PrivacyLockConfig = {
  enabled: boolean;
  salt: string;
  hash: string;
  timeoutSec: number; // 0 = 切后台立即锁定；60 = 1分钟；300 = 5分钟
};

async function hashPin(pin: string, salt: string): Promise<string> {
  const enc = new TextEncoder().encode(`${salt}:${pin}`);
  const buf = await crypto.subtle.digest("SHA-256", enc);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function readPrivacyLock(): PrivacyLockConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PrivacyLockConfig>;
    if (!parsed.enabled || !parsed.salt || !parsed.hash) return null;
    return {
      enabled: true,
      salt: parsed.salt,
      hash: parsed.hash,
      timeoutSec: typeof parsed.timeoutSec === "number" ? parsed.timeoutSec : 60,
    };
  } catch {
    return null;
  }
}

export async function enablePrivacyLock(pin: string, timeoutSec = 60): Promise<void> {
  const saltBytes = new Uint8Array(12);
  crypto.getRandomValues(saltBytes);
  const salt = Array.from(saltBytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const hash = await hashPin(pin, salt);
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ enabled: true, salt, hash, timeoutSec }));
  window.dispatchEvent(new Event("we2:privacy-lock-change"));
}

export function disablePrivacyLock(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
  window.dispatchEvent(new Event("we2:privacy-lock-change"));
}

export function triggerPrivacyLockNow(): void {
  window.dispatchEvent(new Event("we2:privacy-lock-now"));
}

export function PrivacyLockOverlay() {
  const pathname = usePathname();
  const router = useRouter();
  const { locale } = useI18n();
  const en = locale === "en";
  const isPublic = PUBLIC_PATHS.includes(pathname);
  const [config, setConfig] = useState<PrivacyLockConfig | null>(null);
  const [locked, setLocked] = useState(false);
  const [digits, setDigits] = useState("");
  const [shaking, setShaking] = useState(false);
  const [resetting, setResetting] = useState(false);
  const hiddenAtRef = useRef<number | null>(null);

  useEffect(() => {
    const sync = () => {
      const cfg = readPrivacyLock();
      setConfig(cfg);
      if (!cfg) setLocked(false);
    };
    sync();
    // 冷启动已启用隐私锁且在受保护页面时立即锁屏
    if (readPrivacyLock()?.enabled && !PUBLIC_PATHS.includes(window.location.pathname)) {
      setLocked(true);
    }

    const onLockNow = () => {
      if (readPrivacyLock()?.enabled && !PUBLIC_PATHS.includes(window.location.pathname)) {
        setDigits("");
        setLocked(true);
      }
    };
    const onVis = () => {
      const cfg = readPrivacyLock();
      if (!cfg?.enabled || PUBLIC_PATHS.includes(window.location.pathname)) return;
      if (document.visibilityState === "hidden") {
        hiddenAtRef.current = Date.now();
        if (cfg.timeoutSec === 0) {
          setDigits("");
          setLocked(true);
        }
      } else if (document.visibilityState === "visible" && hiddenAtRef.current) {
        const elapsed = (Date.now() - hiddenAtRef.current) / 1000;
        hiddenAtRef.current = null;
        if (elapsed >= cfg.timeoutSec) {
          setDigits("");
          setLocked(true);
        }
      }
    };

    window.addEventListener("we2:privacy-lock-change", sync);
    window.addEventListener("we2:privacy-lock-now", onLockNow);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("we2:privacy-lock-change", sync);
      window.removeEventListener("we2:privacy-lock-now", onLockNow);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const showOverlay = locked && Boolean(config) && !isPublic;

  useEffect(() => {
    if (!showOverlay) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [showOverlay]);

  const verify = useCallback(
    async (pin: string) => {
      if (!config) return;
      const digest = await hashPin(pin, config.salt);
      if (digest === config.hash) {
        setLocked(false);
        setDigits("");
      } else {
        setShaking(true);
        setTimeout(() => {
          setShaking(false);
          setDigits("");
        }, 420);
      }
    },
    [config]
  );

  const pushDigit = useCallback(
    (d: string) => {
      setDigits((prev) => {
        if (prev.length >= 4) return prev;
        const next = prev + d;
        if (next.length === 4) void verify(next);
        return next;
      });
    },
    [verify]
  );

  const backspace = useCallback(() => {
    setDigits((prev) => prev.slice(0, -1));
  }, []);

  // 忘记本地 4 位锁屏密码时的安全逃生路径：退出当前会话并清除本地锁，必须用真实账号密码重新登录
  const forgotPinReset = async () => {
    if (resetting) return;
    setResetting(true);
    try {
      await api.logout().catch(() => {});
    } finally {
      disablePrivacyLock();
      resetStore();
      setLocked(false);
      setDigits("");
      setResetting(false);
      router.replace("/login");
    }
  };

  useEffect(() => {
    if (!showOverlay) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        pushDigit(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        backspace();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showOverlay, pushDigit, backspace]);

  return (
    <AnimatePresence>
      {showOverlay && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={en ? "Privacy lock screen" : "隐私锁屏"}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[250] bg-rose-50/75 dark:bg-[#0f0c1d]/88 backdrop-blur-2xl grid place-items-center p-4"
        >
          <motion.div
            animate={shaking ? { x: [-10, 10, -8, 8, -4, 4, 0] } : { x: 0 }}
            transition={{ duration: 0.38 }}
            className="glass-strong glass-highlight rounded-3xl p-7 max-w-xs w-full text-center space-y-6 shadow-glass-lg"
          >
            <div className="space-y-2">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-macaron-warm dark:bg-white/10 glass-highlight grid place-items-center shadow-glow">
                <Heart className="text-rose-400 animate-heart-beat" size={26} />
              </div>
              <h2 className="font-bold text-lg text-gradient-warm flex items-center justify-center gap-1.5">
                <Lock size={15} className="text-rose-400" />
                {en ? "Private Space Locked" : "小屋已隐私上锁"}
              </h2>
              <p className="text-xs opacity-65">
                {en ? "Enter your 4-digit PIN to unlock" : "请输入 4 位数字密码解锁"}
              </p>
            </div>

            <div className="flex justify-center gap-3.5">
              {[0, 1, 2, 3].map((idx) => (
                <span
                  key={idx}
                  className={cn(
                    "w-3.5 h-3.5 rounded-full transition-all duration-200 border",
                    digits.length > idx
                      ? "bg-gradient-to-br from-rose-400 to-purple-400 border-rose-400 scale-110 shadow-glow"
                      : "bg-white/40 dark:bg-white/10 border-white/60 dark:border-white/20"
                  )}
                />
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2.5 max-w-[228px] mx-auto">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => pushDigit(n)}
                  className="py-3 rounded-2xl glass-light glass-highlight text-lg font-semibold hover:bg-white/65 dark:hover:bg-white/15 active:scale-95 transition-all tabular-nums"
                >
                  {n}
                </button>
              ))}
              <div className="grid place-items-center opacity-40">
                <ShieldCheck size={18} />
              </div>
              <button
                type="button"
                onClick={() => pushDigit("0")}
                className="py-3 rounded-2xl glass-light glass-highlight text-lg font-semibold hover:bg-white/65 dark:hover:bg-white/15 active:scale-95 transition-all tabular-nums"
              >
                0
              </button>
              <button
                type="button"
                aria-label={en ? "Backspace" : "退格"}
                onClick={backspace}
                className="py-3 rounded-2xl glass-light glass-highlight grid place-items-center hover:bg-white/65 dark:hover:bg-white/15 active:scale-95 transition-all"
              >
                <Delete size={18} />
              </button>
            </div>

            <button
              type="button"
              disabled={resetting}
              onClick={() => void forgotPinReset()}
              className="text-[11px] opacity-55 hover:opacity-100 hover:text-rose-500 inline-flex items-center gap-1 transition-all"
            >
              <LogOut size={11} />
              {en ? "Forgot PIN? Sign out & reset" : "忘记密码？退出登录并重置锁屏"}
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
