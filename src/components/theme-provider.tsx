"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { store } from "@/lib/storage";

export type ThemeMode = "light" | "dark" | "auto";
export type ThemePalette = "sakura" | "mint" | "lavender" | "caramel";

export const THEME_PALETTES: Array<{
  id: ThemePalette;
  emoji: string;
  zh: string;
  en: string;
  swatch: [string, string];
}> = [
  { id: "sakura", emoji: "🌸", zh: "樱花蜜桃", en: "Sakura Peach", swatch: ["#ff8fa3", "#c4b5fd"] },
  { id: "mint", emoji: "🌿", zh: "海盐薄荷", en: "Sea Salt Mint", swatch: ["#34d399", "#60a5fa"] },
  { id: "lavender", emoji: "🌌", zh: "紫罗兰梦境", en: "Lavender Dream", swatch: ["#a78bfa", "#f472b6"] },
  { id: "caramel", emoji: "🍮", zh: "焦糖奶油", en: "Caramel Cream", swatch: ["#f59e0b", "#fb7185"] },
];

type ThemeCtx = {
  theme: ThemeMode;
  resolved: "light" | "dark";
  palette: ThemePalette;
  setTheme: (next: ThemeMode) => void;
  setPalette: (next: ThemePalette) => void;
};

const ThemeContext = createContext<ThemeCtx>({
  theme: "auto",
  resolved: "light",
  palette: "sakura",
  setTheme: () => {},
  setPalette: () => {},
});

function resolveTheme(mode: ThemeMode): "light" | "dark" {
  if (mode === "dark") return "dark";
  if (mode === "light") return "light";
  if (typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

function isPalette(v: string | null): v is ThemePalette {
  return v === "sakura" || v === "mint" || v === "lavender" || v === "caramel";
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>("auto");
  const [resolved, setResolved] = useState<"light" | "dark">("light");
  const [palette, setPaletteState] = useState<ThemePalette>("sakura");

  const applyMode = useCallback((mode: ThemeMode) => {
    const r = resolveTheme(mode);
    document.documentElement.dataset.theme = r;
    setThemeState(mode);
    setResolved(r);
  }, []);

  const applyPalette = useCallback((next: ThemePalette) => {
    document.documentElement.dataset.palette = next;
    setPaletteState(next);
  }, []);

  useEffect(() => {
    try {
      const savedPalette = localStorage.getItem("ld_palette");
      applyPalette(isPalette(savedPalette) ? savedPalette : "sakura");
    } catch {
      applyPalette("sakura");
    }
  }, [applyPalette]);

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

  const setPalette = useCallback(
    (next: ThemePalette) => {
      try {
        localStorage.setItem("ld_palette", next);
      } catch {}
      applyPalette(next);
    },
    [applyPalette]
  );

  return (
    <ThemeContext.Provider value={{ theme, resolved, palette, setTheme, setPalette }}>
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
        className="floating-orb animate-float transition-[background] duration-700"
        style={{
          width: 480,
          height: 480,
          background: "radial-gradient(circle, var(--orb-1) 0%, transparent 70%)",
          top: "-10%",
          left: "-5%",
        }}
      />
      <div
        className="floating-orb animate-float-slow transition-[background] duration-700"
        style={{
          width: 520,
          height: 520,
          background: "radial-gradient(circle, var(--orb-2) 0%, transparent 70%)",
          top: "30%",
          right: "-10%",
          animationDelay: "-2s",
        }}
      />
      <div
        className="floating-orb animate-float transition-[background] duration-700"
        style={{
          width: 420,
          height: 420,
          background: "radial-gradient(circle, var(--orb-3) 0%, transparent 70%)",
          bottom: "-10%",
          left: "30%",
          animationDelay: "-4s",
        }}
      />
      <div
        className="floating-orb animate-float-slow transition-[background] duration-700"
        style={{
          width: 360,
          height: 360,
          background: "radial-gradient(circle, var(--orb-4) 0%, transparent 70%)",
          top: "10%",
          right: "30%",
          animationDelay: "-6s",
        }}
      />
    </div>
  );
}
