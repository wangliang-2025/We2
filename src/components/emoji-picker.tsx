"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { Smile } from "lucide-react";

const emojis = [
  "😀","😂","🥰","😍","😘","😜","🤩","🥳","😎","🤗",
  "😢","😤","🥺","😴","🤔","😅","🙄","😬","🤐","😇",
  "❤️","💕","💖","💗","💝","💘","🌹","🌸","🌺","💐",
  "🎉","🎊","🎂","🍰","☕","🍜","🎵","⭐","🌟","🔥",
  "👋","👍","👏","🙌","💪","🤝","✌️","🫶","🤞","🎯",
  "🐰","🦁","🐼","🐱","🐶","🦊","🐻","🐷","🐸","🐵",
  "🌈","☀️","🌙","⭐","☁️","🌧️","❄️","🌪️","🍀","💎",
];

export function EmojiPicker({ onPick, className }: { onPick: (emoji: string) => void; className?: string }) {
  const [open, setOpen] = useState(false);

  return (
    <div className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="p-2 rounded-xl hover:bg-white/40 dark:hover:bg-white/10 transition-colors"
      >
        <Smile size={18} className="opacity-60" />
      </button>
      {open && (
        <div className="absolute bottom-full mb-2 right-0 z-50 p-3 rounded-2xl glass-strong glass-highlight shadow-glow max-w-[280px]">
          <div className="grid grid-cols-8 gap-1 max-h-[200px] overflow-y-auto">
            {emojis.map((e) => (
              <button
                key={e}
                onClick={() => { onPick(e); setOpen(false); }}
                className="w-8 h-8 rounded-xl text-lg hover:bg-white/40 dark:hover:bg-white/15 transition-colors grid place-items-center"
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