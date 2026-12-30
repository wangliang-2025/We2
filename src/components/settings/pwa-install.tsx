"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Download, LayoutGrid, Smartphone } from "lucide-react";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";

export function PwaInstallSettings() {
  const { locale } = useI18n();
  const en = locale === "en";
  const [standalone, setStandalone] = useState(false);
  const [canPrompt, setCanPrompt] = useState(false);
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    const sync = () => {
      const isStandalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        Boolean((navigator as { standalone?: boolean }).standalone);
      setStandalone(isStandalone);
      setCanPrompt(Boolean(window.__we2InstallPrompt));
      setIsIos(/iphone|ipad|ipod/i.test(navigator.userAgent));
    };
    sync();
    window.addEventListener("we2:install-available", sync);
    return () => window.removeEventListener("we2:install-available", sync);
  }, []);

  const install = async () => {
    const evt = window.__we2InstallPrompt;
    if (!evt) return;
    await evt.prompt();
    await evt.userChoice.catch(() => null);
    window.__we2InstallPrompt = null;
    setCanPrompt(false);
  };

  return (
    <GlassCard variant="strong" className="p-5 space-y-3">
      <div className="flex items-center gap-3 text-sm font-medium">
        <span className="w-9 h-9 rounded-xl bg-white/50 dark:bg-white/10 grid place-items-center">
          <Smartphone size={17} className="text-sky-500" />
        </span>
        {en ? "Install & Home Layout" : "桌面安装与个性化首页"}
      </div>

      {!standalone && (
        <div className="glass-light rounded-2xl p-3 text-xs space-y-2">
          {canPrompt ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="opacity-80">
                {en ? "Add to your home screen for quick app-like launch." : "安装到主屏幕后可独立窗口快速启动。"}
              </span>
              <button type="button" onClick={() => void install()} className="btn-macaron text-xs inline-flex items-center gap-1.5">
                <Download size={13} /> {en ? "Install app" : "安装到设备"}
              </button>
            </div>
          ) : isIos ? (
            <p className="opacity-80 leading-relaxed">
              {en
                ? "On iPhone / iPad Safari: tap the Share icon, then choose “Add to Home Screen”."
                : "iPhone / iPad 安装说明：在 Safari 点击底部「分享」按钮，选择「添加到主屏幕」即可。"}
            </p>
          ) : (
            <p className="opacity-80 leading-relaxed">
              {en
                ? "You can also install from your browser menu (“Install app” / “Add to Home screen”). Regular browser usage remains fully supported."
                : "可在浏览器菜单中选择「安装应用」或「添加到主屏幕」；普通浏览器也可完整使用所有功能。"}
            </p>
          )}
        </div>
      )}

      {standalone && (
        <p className="text-xs opacity-65">
          {en ? "Already running in standalone app mode." : "当前已以独立桌面应用模式运行。"}
        </p>
      )}

      <Link href="/?customize=1" className="btn-glass text-xs inline-flex items-center gap-1.5">
        <LayoutGrid size={13} />
        {en ? "Customize home cards" : "自定义首页卡片顺序与显隐"}
      </Link>
    </GlassCard>
  );
}
