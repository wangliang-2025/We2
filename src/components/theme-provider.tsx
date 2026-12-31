"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { store } from "@/lib/storage";

export type ThemeMode = "light" | "dark" | "auto";

type ThemeCtx = {
  theme: ThemeMode;
  resolved: "light" | "dark";
  setTheme: (next: ThemeMode) => void;
};

const ThemeContext = createContext<ThemeCtx>({
  theme: "auto",
  resolved: "light",
  setTheme: () => {},
});

function resolveTheme(mode: ThemeMode): "light" | "dark" {
  if (mode === "dark") return "dark";
  if (mode === "light") return "light";
  if (typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>("auto");
  const [resolved, setResolved] = useState<"light" | "dark">("light");

  const applyMode = useCallback((mode: ThemeMode) => {
    const r = resolveTheme(mode);
    document.documentElement.dataset.theme = r;
    setThemeState(mode);
    setResolved(r);
  }, []);

  useEffect(() => {
    const sync = () => {
      const profile = store.profile.get();
      let stored: ThemeMode | null = null;
      try {
        const raw = localStorage.getItem("ld_theme");
        if (raw === "light" || raw === "dark" || raw === "auto") stored = raw;
      } catch {}
      const mode: ThemeMode = (profile.theme as ThemeMode) || stored || "auto";
      applyMode(mode);
    };
    sync();
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", sync);
    window.addEventListener("ld:storage", sync);
    return () => {
      mq.removeEventListener("change", sync);
      window.removeEventListener("ld:storage", sync);
    };
  }, [applyMode]);

  const setTheme = useCallback(
    (next: ThemeMode) => {
      try {
        localStorage.setItem("ld_theme", next);
      } catch {}
      applyMode(next);
      void store.profile.set({ theme: next });
    },
    [applyMode]
  );

  return (
    <ThemeContext.Provider value={{ theme, resolved, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}

export function BackgroundOrbs() {
  return (
    <div className="fixed inset-0 overflow-hidden pointer-events-none -z-10">
      <div
        className="floating-orb animate-float"
        style={{
          width: 480,
          height: 480,
          background: "radial-gradient(circle, #FFB6C1 0%, transparent 70%)",
          top: "-10%",
          left: "-5%",
        }}
      />
      <div
        className="floating-orb animate-float-slow"
        style={{
          width: 520,
          height: 520,
          background: "radial-gradient(circle, #B8DCFF 0%, transparent 70%)",
          top: "30%",
          right: "-10%",
          animationDelay: "-2s",
        }}
      />
      <div
        className="floating-orb animate-float"
        style={{
          width: 420,
          height: 420,
          background: "radial-gradient(circle, #D8C4FF 0%, transparent 70%)",
          bottom: "-10%",
          left: "30%",
          animationDelay: "-4s",
        }}
      />
      <div
        className="floating-orb animate-float-slow"
        style={{
          width: 360,
          height: 360,
          background: "radial-gradient(circle, #B8F0D6 0%, transparent 70%)",
          top: "10%",
          right: "30%",
          animationDelay: "-6s",
        }}
      />
    </div>
  );
}
