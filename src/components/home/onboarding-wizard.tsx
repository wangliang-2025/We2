"use client";

import { useEffect, useState } from "react";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { store } from "@/lib/storage";
import Link from "next/link";
import { Compass, Image as ImageIcon, BookHeart, Heart, X } from "lucide-react";

const DISMISS_KEY = "we2_onboarding_dismissed_v1";

export function OnboardingWizard() {
  const { locale } = useI18n();
  const en = locale === "en";
  const [show, setShow] = useState(false);

  useEffect(() => {
    const check = () => {
      try {
        if (localStorage.getItem(DISMISS_KEY) === "1") {
          setShow(false);
          return;
        }
      } catch {}
      const p = store.profile.get();
      const totalItems = store.photos.list().length + store.diaries.list().length;
      setShow(Boolean(p.isReady) && totalItems === 0);
    };
    check();
    window.addEventListener("ld:storage", check);
    return () => window.removeEventListener("ld:storage", check);
  }, []);

  if (!show) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {}
    setShow(false);
  };

  const steps = [
    {
      icon: <ImageIcon size={18} />,
      title: en ? "Upload your first photo" : "上传第一张合照",
      desc: en ? "Save a favorite memory to your shared album" : "去相册上传照片，记录美好瞬间",
      href: "/album",
    },
    {
      icon: <BookHeart size={18} />,
      title: en ? "Write your first diary" : "写第一篇日记",
      desc: en ? "Capture today's little moments together" : "记录今天和 TA 的点滴心情",
      href: "/diary",
    },
    {
      icon: <Heart size={18} />,
      title: en ? "Personalize your home" : "完善小屋信息",
      desc: en ? "Set nicknames, anniversary date and cities" : "设置昵称、纪念日和城市",
      href: "/settings",
    },
  ];

  return (
    <GlassCard variant="strong" className="relative p-5 overflow-hidden">
      <div
        className="absolute -top-10 -right-10 w-40 h-40 rounded-full opacity-30 pointer-events-none"
        style={{ background: "radial-gradient(circle, #D8C4FF 0%, transparent 70%)", filter: "blur(20px)" }}
      />
      <div className="flex items-center justify-between gap-2 text-sm font-medium opacity-80 mb-4 relative">
        <span className="inline-flex items-center gap-2">
          <Compass size={16} className="text-purple-400" />
          {en ? "Getting Started" : "快速开始"}
        </span>
        <button
          type="button"
          onClick={dismiss}
          aria-label={en ? "Dismiss guide" : "关闭引导"}
          className="p-1 rounded-full opacity-60 hover:opacity-100 hover:bg-white/40 dark:hover:bg-white/10 transition-colors"
        >
          <X size={14} />
        </button>
      </div>
      <div className="space-y-2">
        {steps.map((s, i) => (
          <Link
            key={i}
            href={s.href}
            className="flex items-center gap-3 p-3 rounded-2xl glass-light glass-highlight hover:bg-white/50 dark:hover:bg-white/15 transition-colors group"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-300 to-purple-300 grid place-items-center text-white shadow-md shrink-0">
              {s.icon}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium truncate">{s.title}</div>
              <div className="text-[11px] opacity-60 truncate">{s.desc}</div>
            </div>
          </Link>
        ))}
      </div>
    </GlassCard>
  );
}
