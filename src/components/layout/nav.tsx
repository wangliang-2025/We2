"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n, type Locale } from "@/i18n";
import { useTheme, THEME_PALETTES, type ThemeMode } from "@/components/theme-provider";
import { cn } from "@/lib/utils";
import { store } from "@/lib/storage";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ModalLayer, ModalPresence } from "@/components/ui/modal-layer";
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
  LayoutGrid,
  Palette,
  X,
  Check,
  type LucideIcon,
} from "lucide-react";
import { readPrivacyLock, triggerPrivacyLockNow } from "@/components/privacy-lock";

type Item = {
  href: string;
  icon: LucideIcon;
  label: string;
  key: string;
  group: "daily" | "moments" | "more";
  tint: string;
};

const items: Item[] = [
  { href: "/", icon: Home, label: "nav.home", key: "home", group: "daily", tint: "from-rose-400 to-pink-400" },
  { href: "/timeline", icon: Clock, label: "nav.timeline", key: "timeline", group: "daily", tint: "from-rose-400 to-purple-400" },
  { href: "/album", icon: ImageIcon, label: "nav.album", key: "album", group: "daily", tint: "from-sky-400 to-blue-400" },
  { href: "/diary", icon: BookHeart, label: "nav.diary", key: "diary", group: "daily", tint: "from-amber-400 to-orange-400" },
  { href: "/chat", icon: MessagesSquare, label: "nav.chat", key: "chat", group: "daily", tint: "from-pink-400 to-rose-500" },
  { href: "/anniversary", icon: CalendarHeart, label: "nav.anniversary", key: "anniversary", group: "moments", tint: "from-amber-400 to-rose-400" },
  { href: "/wishlist", icon: ListChecks, label: "nav.wishlist", key: "wishlist", group: "moments", tint: "from-yellow-400 to-amber-500" },
  { href: "/together", icon: PiggyBank, label: "nav.together", key: "together", group: "moments", tint: "from-emerald-400 to-teal-400" },
  { href: "/map", icon: MapPinned, label: "nav.map", key: "map", group: "moments", tint: "from-emerald-400 to-sky-400" },
  { href: "/mood", icon: Smile, label: "nav.mood", key: "mood", group: "moments", tint: "from-purple-400 to-pink-400" },
  { href: "/complaint", icon: Megaphone, label: "nav.complaint", key: "complaint", group: "moments", tint: "from-rose-400 to-orange-400" },
  { href: "/review", icon: BarChart3, label: "nav.review", key: "review", group: "more", tint: "from-indigo-400 to-purple-400" },
  { href: "/games", icon: Sparkles, label: "nav.games", key: "games", group: "more", tint: "from-fuchsia-400 to-pink-400" },
  { href: "/settings", icon: Settings, label: "nav.settings", key: "settings", group: "more", tint: "from-slate-400 to-zinc-500" },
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

export function PaletteQuickToggle({ className }: { className?: string }) {
  const { locale } = useI18n();
  const { palette, setPalette } = useTheme();
  const en = locale === "en";
  const idx = THEME_PALETTES.findIndex((p) => p.id === palette);
  const current = THEME_PALETTES[idx >= 0 ? idx : 0];
  const next = THEME_PALETTES[(idx + 1) % THEME_PALETTES.length];
  const title = en
    ? `Atmosphere: ${current.en} (click for ${next.en})`
    : `氛围皮肤：${current.zh}（点击切换${next.zh}）`;

  return (
    <button
      type="button"
      onClick={() => setPalette(next.id)}
      aria-label={title}
      title={title}
      className={cn(
        "p-2 rounded-xl hover:bg-white/40 dark:hover:bg-white/10 transition-colors inline-flex items-center justify-center",
        className
      )}
    >
      <span
        className="w-3.5 h-3.5 rounded-full ring-2 ring-white/80 dark:ring-white/25 shadow-sm"
        style={{ background: `linear-gradient(135deg, ${current.swatch[0]}, ${current.swatch[1]})` }}
      />
    </button>
  );
}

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

function useHasPinLock() {
  const [hasPinLock, setHasPinLock] = useState(false);
  useEffect(() => {
    const sync = () => setHasPinLock(Boolean(readPrivacyLock()?.enabled));
    sync();
    window.addEventListener("we2:privacy-lock-change", sync);
    return () => window.removeEventListener("we2:privacy-lock-change", sync);
  }, []);
  return hasPinLock;
}

export function SideNav({ onSearch }: { onSearch: () => void }) {
  const pathname = usePathname();
  const { t, locale, setLocale } = useI18n();
  const unread = useUnread(pathname);
  const hasPinLock = useHasPinLock();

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

      <div className="glass glass-highlight rounded-3xl p-2 mt-3.5 flex items-center gap-1">
        <Languages size={14} className="opacity-65 ml-1.5 shrink-0" />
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
        <PaletteQuickToggle />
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

const primaryMobileKeys = ["home", "album", "diary", "chat"];
const primaryMobileItems = items.filter((i) => primaryMobileKeys.includes(i.key));
const drawerItems = items.filter((i) => !primaryMobileKeys.includes(i.key));

export function MobileNav({ onSearch }: { onSearch?: () => void }) {
  const pathname = usePathname();
  const { t, locale, setLocale } = useI18n();
  const { palette, setPalette } = useTheme();
  const unread = useUnread(pathname);
  const hasPinLock = useHasPinLock();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const en = locale === "en";

  const isDrawerRouteActive = drawerItems.some(
    (it) => pathname === it.href || (it.href !== "/" && pathname.startsWith(it.href))
  );

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  return (
    <>
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 px-2 pb-2 pt-1"
        style={{ paddingBottom: "calc(0.5rem + env(safe-area-inset-bottom))" }}
      >
        <div className="glass-strong glass-highlight rounded-3xl px-1 py-1.5 flex items-center justify-around">
          {primaryMobileItems.map((it) => {
            const active = !drawerOpen && (pathname === it.href || (it.href !== "/" && pathname.startsWith(it.href)));
            const Icon = it.icon;
            return (
              <Link
                key={it.key}
                href={it.href}
                className={cn(
                  "flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded-2xl transition-colors relative",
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
                <span className="text-[10px] font-medium leading-tight">{t(it.label)}</span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            aria-expanded={drawerOpen}
            aria-label={en ? "More spaces" : "更多功能"}
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 px-3 py-1.5 rounded-2xl transition-colors relative",
              (drawerOpen || isDrawerRouteActive) && "text-white"
            )}
          >
            {(drawerOpen || isDrawerRouteActive) && (
              <motion.span
                layoutId="mobile-nav-pill"
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
                className="absolute inset-0 -z-10 bg-gradient-to-br from-rose-400 to-purple-400 rounded-2xl shadow-glow"
              />
            )}
            <LayoutGrid size={18} strokeWidth={2.2} />
            <span className="text-[10px] font-medium leading-tight">{en ? "More" : "更多"}</span>
          </button>
        </div>
      </nav>

      <ModalPresence>
        {drawerOpen && (
          <ModalLayer
            onClose={() => setDrawerOpen(false)}
            className="lg:hidden fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-end justify-center p-2 pb-4"
          >
            <motion.div
              initial={{ y: "100%", opacity: 0.6 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: "100%", opacity: 0.6 }}
              transition={{ type: "spring", stiffness: 360, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
              className="glass-strong glass-highlight rounded-3xl p-4 w-full max-w-md max-h-[82dvh] overflow-y-auto space-y-4 shadow-2xl"
              style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Heart size={16} className="text-rose-400" />
                  <span className="font-bold text-sm text-gradient-warm">
                    {en ? "Explore Our Space" : "探索小屋全部空间"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label={t("common.close")}
                  className="p-1.5 rounded-full hover:bg-white/40 dark:hover:bg-white/10 transition-colors"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {drawerItems.map((it) => {
                  const active = pathname === it.href || (it.href !== "/" && pathname.startsWith(it.href));
                  const Icon = it.icon;
                  return (
                    <Link
                      key={it.key}
                      href={it.href}
                      onClick={() => setDrawerOpen(false)}
                      className={cn(
                        "flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-2xl transition-all",
                        active
                          ? "glass-strong ring-2 ring-rose-400/70 shadow-md"
                          : "bg-white/40 dark:bg-white/10 hover:bg-white/65 dark:hover:bg-white/15"
                      )}
                    >
                      <span
                        className={cn(
                          "w-10 h-10 rounded-2xl bg-gradient-to-br text-white grid place-items-center shadow-sm",
                          it.tint
                        )}
                      >
                        <Icon size={18} strokeWidth={2.2} />
                      </span>
                      <span className="text-xs font-medium truncate max-w-full">{t(it.label)}</span>
                    </Link>
                  );
                })}
              </div>

              {/* Quick Atmosphere Palette & Utilities */}
              <div className="pt-3 border-t border-white/35 dark:border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium opacity-70 flex items-center gap-1.5">
                    <Palette size={13} />
                    {en ? "Atmosphere" : "小屋氛围皮肤"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {THEME_PALETTES.map((p) => {
                      const active = palette === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setPalette(p.id)}
                          title={en ? p.en : p.zh}
                          aria-label={en ? p.en : p.zh}
                          className={cn(
                            "w-7 h-7 rounded-full grid place-items-center transition-transform ring-2",
                            active
                              ? "scale-110 ring-rose-400 shadow-md"
                              : "ring-white/70 dark:ring-white/20 opacity-80 hover:opacity-100"
                          )}
                          style={{ background: `linear-gradient(135deg, ${p.swatch[0]}, ${p.swatch[1]})` }}
                        >
                          {active && <Check size={12} className="text-white" strokeWidth={3} />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {onSearch && (
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerOpen(false);
                        onSearch();
                      }}
                      className="btn-glass text-xs py-1.5 px-3 flex items-center gap-1.5 flex-1 justify-center"
                    >
                      <Search size={13} />
                      {t("common.search")}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setLocale(locale === "zh" ? "en" : "zh")}
                    className="btn-glass text-xs py-1.5 px-3 flex items-center gap-1.5"
                  >
                    <Languages size={13} />
                    {locale === "zh" ? "EN" : "中文"}
                  </button>
                  {hasPinLock && (
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerOpen(false);
                        triggerPrivacyLockNow();
                      }}
                      className="btn-glass text-xs py-1.5 px-3 flex items-center gap-1 text-rose-500 dark:text-rose-300"
                    >
                      <Lock size={13} />
                      {en ? "Lock" : "锁屏"}
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          </ModalLayer>
        )}
      </ModalPresence>
    </>
  );
}
