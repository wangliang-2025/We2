"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SideNav, MobileNav, ThemeQuickToggle, PaletteQuickToggle } from "@/components/layout/nav";
import { useI18n } from "@/i18n";
import { SearchModal } from "@/components/search-modal";
import { CelebrationCanvas } from "@/components/celebration";
import { ArrowUp, Heart, Search } from "lucide-react";
import { ModalPresence } from "@/components/ui/modal-layer";

const PUBLIC_PATHS = ["/login", "/register", "/join", "/offline"];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { t, locale, setLocale } = useI18n();
  const pathname = usePathname();
  const isPublic = PUBLIC_PATHS.includes(pathname);
  const [searchOpen, setSearchOpen] = useState(false);
  const [showTop, setShowTop] = useState(false);

  useEffect(() => {
    if (isPublic) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(prev => !prev);
      }
    };
    const onScroll = () => setShowTop(window.scrollY > 480);
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll);
    };
  }, [isPublic]);

  if (isPublic) {
    return (
      <main className="min-h-dvh grid place-items-center px-4 pb-4 pt-16">
        <div className="absolute right-4 top-4 flex items-center gap-2">
          <PaletteQuickToggle className="glass glass-highlight rounded-full p-2.5" />
          <ThemeQuickToggle className="glass glass-highlight rounded-full p-2.5" />
          <button className="btn-glass text-xs" onClick={() => setLocale(locale === "zh" ? "en" : "zh")}>
            {locale === "zh" ? "English" : "中文"}
          </button>
        </div>
        {children}
      </main>
    );
  }

  return (
    <>
      <CelebrationCanvas />
      <SideNav onSearch={() => setSearchOpen(true)} />
      <main className="lg:pl-64 min-h-dvh">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-28 lg:pb-10">
          {/* Compact clean mobile/tablet top bar (replaces cramped horizontal pill strip) */}
          <div className="flex items-center justify-between gap-2 mb-4 lg:hidden">
            <Link
              href="/"
              className="glass glass-highlight rounded-2xl px-3 py-2 inline-flex items-center gap-2"
            >
              <Heart size={16} className="text-rose-400 animate-heart-beat shrink-0" />
              <span className="font-bold text-sm text-gradient-warm">{t("app.name")}</span>
            </Link>
            <div className="flex items-center gap-1.5">
              <PaletteQuickToggle className="p-2.5 rounded-2xl glass glass-highlight" />
              <ThemeQuickToggle className="p-2.5 rounded-2xl glass glass-highlight" />
              <button
                aria-label={t("common.search")}
                onClick={() => setSearchOpen(true)}
                className="p-2.5 rounded-2xl glass glass-highlight hover:bg-white/40 dark:hover:bg-white/10 transition-colors"
              >
                <Search size={16} className="opacity-75" />
              </button>
            </div>
          </div>
          {children}
        </div>
      </main>
      <MobileNav onSearch={() => setSearchOpen(true)} />
      {showTop && (
        <button
          type="button"
          aria-label={locale === "en" ? "Back to top" : "返回顶部"}
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          className="fixed right-4 bottom-24 lg:bottom-6 z-40 w-10 h-10 rounded-full glass-strong glass-highlight grid place-items-center shadow-glow hover:scale-105 transition-transform"
        >
          <ArrowUp size={16} />
        </button>
      )}
      <ModalPresence>
        {searchOpen && <SearchModal onClose={() => setSearchOpen(false)} />}
      </ModalPresence>
    </>
  );
}
