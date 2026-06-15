"use client";

import { useEffect, useState } from "react";
import { GlassCard } from "@/components/ui/glass-card";
import { store } from "@/lib/storage";
import Link from "next/link";
import { Compass, Image as ImageIcon, BookHeart, Heart } from "lucide-react";

export function OnboardingWizard() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const p = store.profile.get();
    const totalItems = store.photos.list().length + store.diaries.list().length;
    setShow(!!p.isReady && totalItems === 0);
    const onStorage = () => {
      const total = store.photos.list().length + store.diaries.list().length;
      setShow(!!store.profile.get().isReady && total === 0);
    };
    window.addEventListener("ld:storage", onStorage);
    return () => window.removeEventListener("ld:storage", onStorage);
  }, []);

  if (!show) return null;

  const steps = [
    { icon: <ImageIcon size={18} />, title: "上传第一张合照", desc: "去相册上传照片，记录美好瞬间", href: "/album" },
    { icon: <BookHeart size={18} />, title: "写第一篇日记", desc: "记录今天和 TA 的点滴心情", href: "/diary" },
    { icon: <Heart size={18} />, title: "完善小屋信息", desc: "设置昵称、纪念日和城市", href: "/settings" },
  ];

  return (
    <GlassCard variant="strong" className="relative p-5 overflow-hidden">
      <div className="absolute -top-10 -right-10 w-40 h-40 rounded-full opacity-30 pointer-events-none" style={{ background: "radial-gradient(circle, #D8C4FF 0%, transparent 70%)", filter: "blur(20px)" }} />
      <div className="flex items-center gap-2 text-sm font-medium opacity-80 mb-4 relative">
        <Compass size={16} className="text-purple-400" /> 快速开始 · Getting Started
      </div>
      <div className="space-y-2">
        {steps.map((s, i) => (
          <Link
            key={i}
            href={s.href}
            className="flex items-center gap-3 p-3 rounded-2xl glass-light glass-highlight hover:bg-white/50 dark:hover:bg-white/15 transition-colors group"
          >
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-300 to-purple-300 grid place-items-center text-white shadow-md">{s.icon}</div>
            <div>
              <div className="text-sm font-medium">{s.title}</div>
              <div className="text-[10px] opacity-60">{s.desc}</div>
            </div>
          </Link>
        ))}
      </div>
    </GlassCard>
  );
}