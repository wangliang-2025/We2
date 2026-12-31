"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n, type Locale } from "@/i18n";
import { useTheme, type ThemeMode } from "@/components/theme-provider";
import { cn } from "@/lib/utils";
import { store } from "@/lib/storage";
import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Home,
  Clock,
  Image as ImageIcon,
  BookHeart,
  MessagesSquare,
  CalendarHeart,
  ListChecks,
  MapPinned,
  Smile,
  PiggyBank,
  BarChart3,
  Settings,
  Sparkles,
  Heart,
  Languages,
  Search,
  Megaphone,
  Sun,
  Moon,
  Monitor,
  Lock,
  type LucideIcon,
} from "lucide-react";
import { readPrivacyLock, triggerPrivacyLockNow } from "@/components/privacy-lock";

type Item = {
  href: string;
  icon: LucideIcon;
  label: string;
  key: string;
  group: "daily" | "moments" | "more";
};

const items: Item[] = [
  { href: "/", icon: Home, label: "nav.home", key: "home", group: "daily" },
  { href: "/timeline", icon: Clock, label: "nav.timeline", key: "timeline", group: "daily" },
  { href: "/album", icon: ImageIcon, label: "nav.album", key: "album", group: "daily" },
  { href: "/diary", icon: BookHeart, label: "nav.diary", key: "diary", group: "daily" },
  { href: "/chat", icon: MessagesSquare, label: "nav.chat", key: "chat", group: "daily" },
  { href: "/anniversary", icon: CalendarHeart, label: "nav.anniversary", key: "anniversary", group: "moments" },
  { href: "/wishlist", icon: ListChecks, label: "nav.wishlist", key: "wishlist", group: "moments" },
  { href: "/together", icon: PiggyBank, label: "nav.together", key: "together", group: "moments" },
  { href: "/map", icon: MapPinned, label: "nav.map", key: "map", group: "moments" },
  { href: "/mood", icon: Smile, label: "nav.mood", key: "mood", group: "moments" },
  { href: "/complaint", icon: Megaphone, label: "nav.complaint", key: "complaint", group: "moments" },
  { href: "/review", icon: BarChart3, label: "nav.review", key: "review", group: "more" },
  { href: "/games", icon: Sparkles, label: "nav.games", key: "games", group: "more" },
  { href: "/settings", icon: Settings, label: "nav.settings", key: "settings", group: "more" },
];

const navGroups: { id: Item["group"]; labelKey: string }[] = [
  { id: "daily", labelKey: "nav.groupDaily" },
  { id: "moments", labelKey: "nav.groupMoments" },
  { id: "more", labelKey: "nav.groupMore" },
];

const THEME_CYCLE: ThemeMode[] = ["light", "dark", "auto"];

export function ThemeQuickToggle({ className }: { className?: string }) {
  const { locale } = useI18n();
  const { theme, setTheme } = useTheme();
  const en = locale === "en";
  const next = THEME_CYCLE[(THEME_CYCLE.indexOf(theme) + 1) % THEME_CYCLE.length];
  const label =
    theme === "light"
      ? en ? "Light theme (click for Dark)" : "浅色主题（点击切换深色）"
      : theme === "dark"
        ? en ? "Dark theme (click for Auto)" : "深色主题（点击跟随系统）"
        : en ? "Auto theme (click for Light)" : "跟随系统（点击切换浅色）";

  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      aria-label={label}
      title={label}
      className={cn(
        "p-2 rounded-xl hover:bg-white/40 dark:hover:bg-white/10 transition-colors inline-flex items-center justify-center",
        className
      )}
    >
      {theme === "light" ? (
        <Sun size={15} className="text-amber-500" />
      ) : theme === "dark" ? (
        <Moon size={15} className="text-purple-300" />
      ) : (
        <Monitor size={15} className="opacity-75" />
      )}
    </button>
  );
}

export function SideNav({ onSearch }: { onSearch: () => void }) {
  const pathname = usePathname();
  const { t, locale, setLocale } = useI18n();
  const unread = useUnread(pathname);
  const [hasPinLock, setHasPinLock] = useState(false);

  useEffect(() => {
    const sync = () => setHasPinLock(Boolean(readPrivacyLock()?.enabled));
    sync();
    window.addEventListener("we2:privacy-lock-change", sync);
    return () => window.removeEventListener("we2:privacy-lock-change", sync);
  }, []);

  return (
    <aside className="hidden lg:flex fixed top-0 left-0 bottom-0 w-64 p-4 z-30 flex-col">
      <div className="glass glass-highlight rounded-3xl p-4 space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-macaron-warm dark:bg-white/10 grid place-items-center shadow-glow shrink-0">
            <Heart className="text-rose-400 animate-heart-beat" size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-bold text-base leading-tight text-gradient-warm">{t("app.name")}</div>
            <div className="text-[11px] opacity-70 truncate mt-0.5">{t("app.tagline")}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onSearch}
          aria-label={t("common.search")}
          title={`${t("common.search")} (⌘K / Ctrl+K)`}
          className="w-full px-3 py-1.5 rounded-2xl glass-light hover:bg-white/55 dark:hover:bg-white/15 flex items-center gap-2 text-xs opacity-75 hover:opacity-100 transition-all"
        >
          <Search size={13} className="shrink-0" />
          <span className="truncate flex-1 text-left">{t("common.search")}…</span>
          <kbd className="text-[10px] opacity-65 font-sans px-1.5 py-0.5 rounded-md bg-white/40 dark:bg-white/10">⌘K</kbd>
        </button>
      </div>

      <nav className="glass glass-highlight rounded-3xl p-3 mt-3.5 flex-1 overflow-y-auto no-scrollbar space-y-3">
        {navGroups.map((grp, gIdx) => {
          const groupItems = items.filter((it) => it.group === grp.id);
          return (
            <div key={grp.id} className={cn(gIdx > 0 && "pt-2.5 border-t border-white/30 dark:border-white/10")}>
              <div className="px-3 pb-1.5 text-[10px] font-semibold tracking-wider uppercase opacity-45">
                {t(grp.labelKey)}
              </div>
              <ul className="space-y-0.5">
                {groupItems.map((it) => {
                  const active = pathname === it.href || (it.href !== "/" && pathname.startsWith(it.href));
                  const Icon = it.icon;
                  return (
                    <li key={it.key}>
                      <Link
                        href={it.href}
                        className={cn(
                          "flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm font-medium transition-colors relative overflow-hidden",
                          active
                            ? "text-white"
                            : "hover:bg-white/40 dark:hover:bg-white/10"
                        )}
                      >
                        {active && (
                          <motion.span
                            layoutId="side-nav-pill"
                            transition={{ type: "spring", stiffness: 420, damping: 34 }}
                            className="absolute inset-0 -z-10 rounded-2xl bg-gradient-to-r from-rose-400 via-pink-400 to-purple-400 opacity-95 shadow-glow"
                          />
                        )}
                        <Icon size={17} strokeWidth={2.2} />
                        <span className="truncate">{t(it.label)}</span>
                        {it.key === "chat" && unread > 0 && (
                          <span className="ml-auto rounded-full bg-rose-500 text-white text-[11px] font-semibold px-1.5 leading-5 shadow-sm">
                            {unread > 99 ? "99+" : unread}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      <div className="glass glass-highlight rounded-3xl p-2.5 mt-3.5 flex items-center gap-1.5">
        <Languages size={15} className="opacity-65 ml-1.5 shrink-0" />
        <button
          onClick={() => setLocale("zh")}
          className={cn(
            "flex-1 py-1.5 rounded-xl text-xs font-medium transition-all",
            locale === "zh"
              ? "bg-white/75 dark:bg-white/15 shadow-sm"
              : "opacity-60 hover:opacity-100"
          )}
        >
          中文
        </button>
        <button
          onClick={() => setLocale("en" as Locale)}
          className={cn(
            "flex-1 py-1.5 rounded-xl text-xs font-medium transition-all",
            locale === "en"
              ? "bg-white/75 dark:bg-white/15 shadow-sm"
              : "opacity-60 hover:opacity-100"
          )}
        >
          EN
        </button>
        <div className="w-px h-4 bg-white/40 dark:bg-white/15 mx-0.5" />
        <ThemeQuickToggle />
        {hasPinLock && (
          <button
            type="button"
            onClick={() => triggerPrivacyLockNow()}
            aria-label={locale === "en" ? "Lock screen" : "立即锁屏"}
            title={locale === "en" ? "Lock screen" : "立即隐私锁屏"}
            className="p-2 rounded-xl hover:bg-white/40 dark:hover:bg-white/10 transition-colors inline-flex items-center justify-center"
          >
            <Lock size={14} className="text-rose-400" />
          </button>
        )}
      </div>
    </aside>
  );
}

const mobileItems = items.filter((i) =>
  ["home", "album", "diary", "chat", "complaint"].includes(i.key)
);

function useUnread(pathname: string) {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    const update = () => setUnread(pathname === "/chat" ? 0 : store.unreadCount());
    update();
    window.addEventListener("ld:storage", update);
    return () => window.removeEventListener("ld:storage", update);
  }, [pathname]);
  return unread;
}

export function MobileNav() {
  const pathname = usePathname();
  const { t } = useI18n();
  const unread = useUnread(pathname);

  return (
    <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-30 px-2 pb-2 pt-1" style={{ paddingBottom: "calc(0.5rem + env(safe-area-inset-bottom))" }}>
      <div className="glass-strong glass-highlight rounded-3xl px-1 py-1.5 flex items-center justify-around">
        {mobileItems.map((it) => {
          const active = pathname === it.href || (it.href !== "/" && pathname.startsWith(it.href));
          const Icon = it.icon;
          return (
            <Link
              key={it.key}
              href={it.href}
              className={cn(
                "flex flex-col items-center justify-center gap-0.5 px-2.5 py-1.5 rounded-2xl transition-colors relative",
                active && "text-white"
              )}
            >
              {active && (
                <motion.span
                  layoutId="mobile-nav-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 34 }}
                  className="absolute inset-0 -z-10 bg-gradient-to-br from-rose-400 to-purple-400 rounded-2xl shadow-glow"
                />
              )}
              <div className="relative">
                <Icon size={18} strokeWidth={2.2} />
                {it.key === "chat" && unread > 0 && (
                  <span className="absolute -top-1.5 -right-3 min-w-[16px] h-4 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center px-1 shadow-glow">
                    {unread > 9 ? "9+" : unread}
                  </span>
                )}
              </div>
              <span className="text-[9px] font-medium leading-tight">{t(it.label)}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function MoreNavMobile() {
  const pathname = usePathname();
  const { t } = useI18n();
  const activeRef = useRef<HTMLAnchorElement | null>(null);
  const moreItems = items.filter(
    (i) => !["home", "album", "diary", "chat", "complaint"].includes(i.key)
  );

  useEffect(() => {
    activeRef.current?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [pathname]);

  return (
    <div className="lg:hidden min-w-0 flex-1">
      <div className="glass glass-highlight rounded-3xl p-2">
        <div className="flex gap-2 overflow-x-auto no-scrollbar scroll-fade-x px-1 pr-6 scroll-px-3">
          {moreItems.map((it) => {
            const active = pathname === it.href || (it.href !== "/" && pathname.startsWith(it.href));
            const Icon = it.icon;
            return (
              <Link
                key={it.key}
                ref={active ? activeRef : undefined}
                href={it.href}
                className={cn(
                  "flex-shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs font-medium transition-all",
                  active
                    ? "bg-gradient-to-r from-rose-400 to-purple-400 text-white shadow-glow"
                    : "bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20"
                )}
              >
                <Icon size={14} strokeWidth={2.3} />
                <span>{t(it.label)}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
