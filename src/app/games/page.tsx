"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { Dices, Heart, KeyRound, Brush } from "lucide-react";
import { LoveGenerator } from "@/components/games/love-generator";
import { SecretUnlock } from "@/components/games/secret-unlock";
import { DrawBoard } from "@/components/games/draw-board";
import { DecisionWheel } from "@/components/games/decision-wheel";
import { GamesTitle } from "@/components/games/games-title";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";

type GameTab = "wheel" | "quote" | "secret" | "draw";

const TABS: Array<{
  id: GameTab;
  icon: typeof Dices;
  zh: string;
  en: string;
  grad: string;
}> = [
  { id: "wheel", icon: Dices, zh: "决策转盘", en: "Wheel", grad: "from-rose-400 to-pink-400" },
  { id: "quote", icon: Heart, zh: "每日情话", en: "Love Note", grad: "from-pink-400 to-purple-400" },
  { id: "secret", icon: KeyRound, zh: "暗号解锁", en: "Secret", grad: "from-amber-400 to-rose-400" },
  { id: "draw", icon: Brush, zh: "实时涂鸦", en: "Doodle", grad: "from-sky-400 to-teal-400" },
];

export default function GamesPage() {
  const { locale } = useI18n();
  const en = locale === "en";
  const [tab, setTab] = useState<GameTab>("wheel");

  return (
    <div className="space-y-5 animate-fade-up">
      <GamesTitle />

      <div className="glass-strong glass-highlight rounded-2xl p-1.5 grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {TABS.map((item) => {
          const active = tab === item.id;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "relative px-3 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-1.5 overflow-hidden",
                active ? "text-white" : "opacity-75 hover:opacity-100 hover:bg-white/40 dark:hover:bg-white/10"
              )}
            >
              {active && (
                <motion.span
                  layoutId="games-tab-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  className={cn("absolute inset-0 -z-10 bg-gradient-to-r shadow-md rounded-xl", item.grad)}
                />
              )}
              <Icon size={15} />
              <span>{en ? item.en : item.zh}</span>
            </button>
          );
        })}
      </div>

      {tab === "wheel" && <DecisionWheel />}
      {tab === "quote" && <LoveGenerator />}
      {tab === "secret" && <SecretUnlock />}
      {tab === "draw" && <DrawBoard />}
    </div>
  );
}
