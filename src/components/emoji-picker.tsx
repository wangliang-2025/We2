"use client";

import { useI18n } from "@/i18n";
import { useState, useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { Smile } from "lucide-react";

const emojis = [
  "😀","😂","🥰","😍","😘","😜","🤩","🥳","😎","🤗",
  "😢","😤","🥺","😴","🤔","😅","🙄","😬","🤐","😇",
  "❤️","💕","💖","💗","💝","💘","🌹","🌸","🌺","💐",
  "🎉","🎊","🎂","🍰","☕","🍜","🎵","⭐","🌟","🔥",
  "👋","👍","👏","🙌","💪","🤝","✌️","🫶","🤞","🎯",
  "🐰","🦁","🐼","🐱","🐶","🦊","🐻","🐷","🐸","🐵",
  "🌈","☀️","🌙","✨","☁️","🌧️","❄️","🌪️","🍀","💎",
];

export function EmojiPicker({ onPick, className }: { onPick: (emoji: string) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const { t } = useI18n();
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <div ref={root} className={cn("shrink-0", className)}>
      <button
        type="button" aria-label={t("common.emoji")} aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="p-2 rounded-xl hover:bg-white/40 dark:hover:bg-white/10 transition-colors"
      >
        <Smile size={18} className="opacity-60" />
      </button>
      {open && (
        <div className="absolute bottom-full mb-2 left-0 z-50 p-2 rounded-2xl glass-strong glass-highlight shadow-glow w-full max-w-[304px]">
          <div className="grid grid-cols-8 gap-1 max-h-[200px] overflow-y-auto">
            {emojis.map((e) => (
              <button
                key={e}
                onClick={() => { onPick(e); setOpen(false); }}
                className="w-full h-8 rounded-xl text-lg hover:bg-white/40 dark:hover:bg-white/15 transition-colors grid place-items-center"
              >
                {e}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}