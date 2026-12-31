"use client";

import { BackupSettings } from "@/components/settings/backup";
import { HistorySettings } from "@/components/settings/history";
import { IntegrationSettings } from "@/components/settings/integrations";
import { PreferencesSettings } from "@/components/settings/preferences";
import { PwaInstallSettings } from "@/components/settings/pwa-install";
import {
  disablePrivacyLock,
  enablePrivacyLock,
  readPrivacyLock,
  triggerPrivacyLockNow,
  type PrivacyLockConfig,
} from "@/components/privacy-lock";
import { ModalLayer, ModalPresence } from "@/components/ui/modal-layer";

import { useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { AutosaveField } from "@/components/ui/autosave-field";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { useTheme, THEME_PALETTES } from "@/components/theme-provider";
import { useToast } from "@/components/toast-provider";
import { useConfirm } from "@/components/confirm-provider";
import { store, type Profile } from "@/lib/storage";
import {
  clearOfflineScope,
  getPendingOfflineCounts,
  isOfflineEnabled,
  setOfflineEnabled,
  subscribeOfflineChange,
} from "@/lib/offline-store";
import { api } from "@/lib/api-client";
import { Settings as SettingsIcon, User, Calendar, MapPin, Palette, Languages, Sun, Moon, Monitor, Lock, Check, KeyRound, LogOut, Copy, Bell, Smartphone, Trash2, Shield, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { motion, AnimatePresence } from "framer-motion";

export default function SettingsPage() {
  const router = useRouter();
  const { t, locale, setLocale } = useI18n();
  const { palette, setPalette } = useTheme();
  const { toast } = useToast();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const [profile, setProfile] = useState<Profile | null>(null);
  const [saved, setSaved] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showRecovery, setShowRecovery] = useState(false);
  const [showPasswordChange, setShowPasswordChange] = useState(false);
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const lastUpdate = useRef(0);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    const refresh = () => setProfile(store.profile.get());
    refresh();
    window.addEventListener("ld:storage", refresh);
    return () => {
      window.removeEventListener("ld:storage", refresh);
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  const logout = async () => {
    const uid = store.myId(), cid = store.coupleId();
    const pending = await getPendingOfflineCounts(uid, cid);
    if (pending.total > 0) {
      const ok = await askConfirm(
        en
          ? `You have ${pending.drafts} unsynced draft(s) and ${pending.messages} pending message(s) on this device. Sign out and clear them?`
          : `当前设备还有 ${pending.drafts} 份未同步草稿和 ${pending.messages} 条待发消息。确定退出并清除本机未同步数据吗？（取消可返回保存）`
      );
      if (!ok) return;
      if (uid && cid) await clearOfflineScope(uid, cid);
    } else if (!(await askConfirm(en ? "Sign out?" : "确定要退出登录吗？"))) {
      return;
    }
    await store.flushWrites();
    try { await api.logout(); } catch { toast("error", en ? "Sign out failed, check your network." : "退出失败，请检查网络后重试"); return; }
    disablePrivacyLock();
    router.replace("/login");
  };

  const copyCode = async () => {
    if (!profile?.inviteCode) return;
    try { await navigator.clipboard.writeText(profile.inviteCode); } catch { return; }
    setCopiedCode(true);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = setTimeout(() => setCopiedCode(false), 1500);
  };

  if (!profile) return null;

  const update = async (patch: Partial<Profile>) => {
    const current = ++lastUpdate.current;
    setSaved(false);
    const ok = await store.profile.set(patch);
    if (current === lastUpdate.current && ok) {
      setSaved(true);
      clearTimeout(savedTimerRef.current);
      savedTimerRef.current = setTimeout(() => setSaved(false), 1200);
    }
    return ok;
  };

  return (
    <div className="space-y-5 animate-fade-up">
      <PageHeader
        title={t("settings.title")}
        icon={<SettingsIcon className="text-purple-500" size={24} />}
        actions={
          <AnimatePresence>
            {saved && (
              <motion.div
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                className="flex items-center gap-1.5 text-emerald-500 text-sm font-medium"
              >
                <Check size={16} /> {t("settings.saved")}
              </motion.div>
            )}
          </AnimatePresence>
        }
      />

      <Section icon={<User className="text-rose-500" />} title={t("settings.nicknames")}>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label={t("settings.yourName")}>
            <AutosaveField
              value={profile.yourName}
              onSave={value => update({ yourName: value })}
              className="input-glass"
            />
          </Field>
          <Field label={t("settings.theirName")}>
            <input
              value={profile.theirName}
              readOnly
              className="input-glass opacity-60 cursor-not-allowed"
              title="对方的名字只能由 TA 自己修改"
            />
          </Field>
        </div>
      </Section>

      <Section icon={<Calendar className="text-amber-500" />} title={t("settings.startDate")}>
        <AutosaveField
          type="date"
          value={profile.startDate}
          onSave={value => update({ startDate: value })}
          className="input-glass"
        />
      </Section>

      <Section icon={<MapPin className="text-sky-500" />} title={`${t("settings.cityA")} / ${t("settings.cityB")}`}>
        <div className="grid sm:grid-cols-2 gap-3">
          <Field label={t("settings.cityA")}>
            <AutosaveField
              value={profile.cityA}
              onSave={value => update({ cityA: value })}
              className="input-glass"
            />
          </Field>
          <Field label={t("settings.cityB")}>
            <AutosaveField
              value={profile.cityB}
              onSave={value => update({ cityB: value })}
              className="input-glass"
            />
          </Field>
        </div>
      </Section>

      <Section icon={<Palette className="text-purple-500" />} title={t("settings.theme")}>
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {(["light", "dark", "auto"] as const).map((th) => {
              const Icon = th === "light" ? Sun : th === "dark" ? Moon : Monitor;
              return (
                <button
                  key={th}
                  onClick={() => update({ theme: th })}
                  className={cn(
                    "py-3 rounded-xl flex flex-col items-center gap-1.5 text-xs font-medium transition-all",
                    profile.theme === th
                      ? "bg-gradient-to-br from-purple-400 to-pink-400 text-white shadow-md scale-[1.02]"
                      : "bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20"
                  )}
                >
                  <Icon size={18} />
                  {t(`settings.${th}`)}
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t border-white/30 dark:border-white/10">
            <div className="text-xs font-medium opacity-70 mb-2">
              {en ? "Color Atmosphere" : "小屋氛围皮肤"}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {THEME_PALETTES.map((p) => {
                const active = palette === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPalette(p.id)}
                    className={cn(
                      "p-2.5 rounded-2xl text-left transition-all flex items-center gap-2.5 relative",
                      active
                        ? "glass-strong ring-2 ring-rose-400/70 shadow-md"
                        : "bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20"
                    )}
                  >
                    <span
                      className="w-7 h-7 rounded-full shrink-0 shadow-sm ring-2 ring-white/80 dark:ring-white/20 grid place-items-center text-xs"
                      style={{
                        background: `linear-gradient(135deg, ${p.swatch[0]}, ${p.swatch[1]})`,
                      }}
                    >
                      {active ? <Check size={13} className="text-white" strokeWidth={3} /> : p.emoji}
                    </span>
                    <span className="text-xs font-medium truncate">{en ? p.en : p.zh}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </Section>

      <Section icon={<Languages className="text-emerald-500" />} title={t("settings.language")}>
        <div className="grid grid-cols-2 gap-2">
          {(["zh", "en"] as const).map((l) => (
            <button
              key={l}
              onClick={() => setLocale(l)}
              className={cn(
                "py-3 rounded-xl text-sm font-medium transition-all",
                locale === l
                  ? "bg-gradient-to-r from-emerald-400 to-mint-400 text-white shadow-md"
                  : "bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20"
              )}
            >
              {l === "zh" ? "中文" : "English"}
            </button>
          ))}
        </div>
      </Section>

      <Section icon={<Lock className="text-indigo-500" />} title={t("settings.secret")}>
        <p className="text-xs opacity-70 mb-2">{t("settings.secretHint")}</p>
        <AutosaveField
          value={profile.secret || ""}
          onSave={value => update({ secret: value })}
          placeholder={en ? "❤️ Our secret phrase" : "❤️ 我们的暗号"}
          className="input-glass"
        />
      </Section>

      <NotificationSection />
      <PwaInstallSettings />
      <PreferencesSettings />
      <IntegrationSettings />
      <OfflineStorageSection />
      <BackupSettings />
      <HistorySettings />

      {profile.inviteCode && (
        <Section icon={<KeyRound className="text-purple-500" />} title={en ? "Invite partner" : "邀请码（让 TA 加入）"}>
          <div className="flex items-center gap-2">
            <div className="flex-1 glass-light glass-highlight rounded-2xl px-4 py-3 text-center text-2xl font-bold tracking-[0.3em] text-gradient-warm font-mono">
              {profile.inviteCode}
            </div>
            <button
              onClick={copyCode}
              className="btn-glass text-sm flex items-center gap-1.5"
            >
              {copiedCode ? (
                <>
                  <Check size={14} className="text-emerald-500" /> {en ? "Copied" : "已复制"}
                </>
              ) : (
                <>
                  <Copy size={14} /> {en ? "Copy" : "复制"}
                </>
              )}
            </button>
          </div>
          <p className="text-xs opacity-60 mt-2">
            {en ? "Your partner can enter this code on /join. Refresh it under Relationship & archives." : "新用户在 /join 输入邀请码，已有账号从关系管理加入。过期可在关系管理刷新。"}
          </p>
        </Section>
      )}

      <PrivacyLockSection />

      <Section icon={<LogOut className="text-rose-500" />} title={en ? "Account" : "账号"}>
        <div className="space-y-2">
          <button
            onClick={logout}
            className="text-sm flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-rose-100/80 dark:bg-rose-900/40 text-rose-600 dark:text-rose-300 hover:bg-rose-200/80 transition-colors font-medium w-full"
          >
            <LogOut size={14} /> {en ? "Sign out" : "退出登录"}
          </button>
          <button
            onClick={() => setShowPasswordChange(true)}
            className="text-sm flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20 transition-colors font-medium w-full"
          >
            <Shield size={14} /> {en ? "Change password" : "修改密码"}
          </button>
          <button
            onClick={() => setShowRecovery(true)}
            className="text-sm flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20 transition-colors font-medium w-full"
          >
            <KeyRound size={14} /> {en ? "Generate recovery code" : "生成个人恢复码"}
          </button>
          <button
            onClick={async () => {
              if (!(await askConfirm(en ? "Sign out all other devices? This device stays signed in." : "确定退出其他设备吗？当前设备将保持登录。"))) return;
              try { toast("success", (await api.logoutAll()).message); }
              catch (e) { toast("error", e instanceof Error ? e.message : (en ? "Sign out failed" : "退出失败")); }
            }}
            className="text-sm flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20 transition-colors font-medium w-full"
          >
            <LogOut size={14} /> {en ? "Sign out other devices" : "退出其他设备"}
          </button>
          <button
            onClick={() => setShowDeleteAccount(true)}
            className="text-sm flex items-center justify-center gap-2 px-4 py-2 rounded-full bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20 transition-colors font-medium w-full text-rose-500"
          >
            <Trash2 size={14} /> {en ? "Delete account" : "删除账号"}
          </button>
        </div>
      </Section>

      <ModalPresence>
        {showRecovery && <RecoveryModal onClose={() => setShowRecovery(false)} />}
        {showPasswordChange && <PasswordChangeModal onClose={() => setShowPasswordChange(false)} />}
        {showDeleteAccount && <DeleteAccountModal onClose={() => setShowDeleteAccount(false)} />}
      </ModalPresence>
    </div>
  );
}

function PrivacyLockSection() {
  const { locale } = useI18n();
  const { toast } = useToast();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const [cfg, setCfg] = useState<PrivacyLockConfig | null>(null);
  const [pin, setPin] = useState("");
  const [timeoutSec, setTimeoutSec] = useState(60);

  useEffect(() => {
    const sync = () => {
      const current = readPrivacyLock();
      setCfg(current);
      if (current) setTimeoutSec(current.timeoutSec);
    };
    sync();
    window.addEventListener("we2:privacy-lock-change", sync);
    return () => window.removeEventListener("we2:privacy-lock-change", sync);
  }, []);

  const savePin = async () => {
    if (!/^\d{4}$/.test(pin)) {
      toast("error", en ? "Please enter a 4-digit numeric PIN" : "请输入 4 位数字密码");
      return;
    }
    await enablePrivacyLock(pin, timeoutSec);
    setPin("");
    toast("success", en ? "Privacy lock enabled on this device" : "已在本机开启毛玻璃隐私锁");
  };

  const turnOff = async () => {
    if (!(await askConfirm(en ? "Disable local privacy lock on this device?" : "确定关闭本机毛玻璃隐私锁吗？"))) return;
    disablePrivacyLock();
    toast("info", en ? "Privacy lock disabled" : "已关闭本机隐私锁");
  };

  return (
    <GlassCard variant="strong" className="p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Lock size={16} className="text-purple-400" />
          <h2 className="font-bold text-sm">{en ? "Local Privacy Lock (4-digit PIN)" : "本机毛玻璃隐私锁（4 位密码）"}</h2>
        </div>
        {cfg?.enabled && (
          <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-400/20 text-emerald-700 dark:text-emerald-300 font-medium">
            {en ? "Active" : "已开启"}
          </span>
        )}
      </div>
      <p className="text-xs opacity-70 leading-relaxed">
        {en
          ? "Optional screen lock stored locally as a salted SHA-256 hash. Handy when lending your phone to friends."
          : "可选本机防窥锁屏（加盐哈希保存在当前浏览器），临时借出手机或离开电脑时自动毛玻璃上锁。"}
      </p>
      <div className="flex flex-wrap gap-2 items-center">
        <input
          type="password"
          inputMode="numeric"
          maxLength={4}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
          placeholder={cfg?.enabled ? (en ? "New 4-digit PIN" : "输入新 4 位数字") : en ? "Set 4-digit PIN" : "设置 4 位数字"}
          className="input-glass text-sm py-2 w-40 tracking-[0.3em] text-center font-mono"
        />
        <select
          value={timeoutSec}
          onChange={(e) => setTimeoutSec(Number(e.target.value))}
          className="input-glass text-xs py-2 w-auto"
          aria-label={en ? "Auto-lock delay" : "自动上锁时机"}
        >
          <option value={0}>{en ? "Lock immediately on hide" : "切后台立即上锁"}</option>
          <option value={60}>{en ? "After 1 min away" : "离开 1 分钟后上锁"}</option>
          <option value={300}>{en ? "After 5 min away" : "离开 5 分钟后上锁"}</option>
        </select>
        <button
          type="button"
          disabled={pin.length !== 4}
          onClick={() => void savePin()}
          className="btn-macaron text-xs py-2 px-4 disabled:opacity-45"
        >
          {cfg?.enabled ? (en ? "Update PIN" : "更新密码") : en ? "Enable" : "开启锁屏"}
        </button>
      </div>
      {cfg?.enabled && (
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={() => triggerPrivacyLockNow()}
            className="btn-glass text-xs py-1.5 px-3 inline-flex items-center gap-1"
          >
            <Lock size={12} /> {en ? "Lock now" : "立即上锁"}
          </button>
          <button
            type="button"
            onClick={() => void turnOff()}
            className="btn-glass text-xs py-1.5 px-3 text-rose-500"
          >
            {en ? "Disable lock" : "关闭隐私锁"}
          </button>
        </div>
      )}
    </GlassCard>
  );
}

function OfflineStorageSection() {
  const { locale } = useI18n();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const uid = store.myId();
  const cid = store.coupleId();
  const [enabled, setEnabled] = useState(false);
  const [counts, setCounts] = useState({ drafts: 0, messages: 0, total: 0 });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const refresh = () => {
      setEnabled(isOfflineEnabled(uid, cid));
      void getPendingOfflineCounts(uid, cid).then(setCounts);
    };
    refresh();
    return subscribeOfflineChange(refresh);
  }, [uid, cid]);

  const toggle = async () => {
    if (!uid || !cid || busy) return;
    setBusy(true);
    try {
      const next = !enabled;
      const shouldClear = !next && counts.total > 0
        ? await askConfirm(en ? "Also clear unsynced offline data on this device?" : "同时清除本机上尚未同步的离线草稿和待发消息吗？")
        : false;
      await setOfflineEnabled(uid, cid, next, shouldClear);
      setEnabled(next);
      setCounts(await getPendingOfflineCounts(uid, cid));
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    if (!uid || !cid || busy) return;
    if (!(await askConfirm(en ? "Clear all local offline drafts and queued messages for this account?" : "确定清除当前账号在本机保存的未同步草稿和待发消息吗？"))) return;
    setBusy(true);
    try {
      await clearOfflineScope(uid, cid);
      setCounts(await getPendingOfflineCounts(uid, cid));
    } finally {
      setBusy(false);
    }
  };

  return (
    <GlassCard variant="strong" className="p-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-sm">{en ? "Offline local storage" : "在本机保留未同步内容"}</h2>
          <p className="text-xs opacity-70 mt-1 leading-relaxed">
            {en
              ? "Off by default. Enable only on your trusted device; clears on sign-out confirmation. Shared devices may expose local drafts."
              : "默认关闭，仅建议在个人可信设备开启。共用设备可能被他人读取本机缓存。断网后仍可保留未同步日记草稿和待发消息，联网自动同步。"}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          disabled={busy || !uid || !cid}
          onClick={toggle}
          className={cn(
            "shrink-0 w-12 h-7 rounded-full p-1 transition-colors",
            enabled ? "bg-rose-400" : "bg-black/15 dark:bg-white/20"
          )}
        >
          <div className={cn("w-5 h-5 rounded-full bg-white shadow transition-transform", enabled ? "translate-x-5" : "translate-x-0")} />
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs opacity-75 border-t border-white/20 pt-2">
        <span>
          {en
            ? `Pending on this device: ${counts.drafts} draft(s), ${counts.messages} message(s)`
            : `本机待同步：${counts.drafts} 份草稿 · ${counts.messages} 条消息`}
        </span>
        {counts.total > 0 && (
          <button type="button" disabled={busy} onClick={clear} className="text-rose-500 hover:underline">
            {en ? "Clear local data" : "清除本机数据"}
          </button>
        )}
      </div>
    </GlassCard>
  );
}

function Section({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <GlassCard variant="strong" className="p-5">
      <div className="flex items-center gap-2 mb-4">
        <div className="w-9 h-9 grid place-items-center rounded-xl bg-white/50 dark:bg-white/10">
          {icon}
        </div>
        <h2 className="font-bold">{title}</h2>
      </div>
      {children}
    </GlassCard>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="text-xs opacity-70 mb-1.5">{label}</div>
      {children}
    </label>
  );
}

// ========== 通知配置区 ==========

type NotifType =
  | "message"
  | "complaint"
  | "hammer"
  | "apology"
  | "diary"
  | "photo"
  | "anniversary";

const notifLabels: Record<NotifType, { emoji: string; label: string }> = {
  message: { emoji: "💬", label: "收到消息" },
  complaint: { emoji: "😤", label: "被吐槽" },
  hammer: { emoji: "🔨", label: "被锤子锤" },
  apology: { emoji: "🥺", label: "收到道歉" },
  diary: { emoji: "📖", label: "对方写日记" },
  photo: { emoji: "📷", label: "对方上传照片" },
  anniversary: { emoji: "🎂", label: "纪念日临近" },
};

function NotificationSection() {
  const { locale } = useI18n();
  const { toast } = useToast();
  const en = locale === "en";
  const [enabled, setEnabled] = useState<Record<NotifType, boolean>>({
    message: true,
    complaint: true,
    hammer: true,
    apology: true,
    diary: true,
    photo: true,
    anniversary: true,
  });
  const [browserPerm, setBrowserPerm] = useState<NotificationPermission>("default");
  const [testResult, setTestResult] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await api.me();
        if (cancelled) return;
        if (me.me.enabledNotifs) {
          try {
            const e = JSON.parse(me.me.enabledNotifs);
            if (cancelled) return;
            setEnabled((prev) => ({ ...prev, ...e }));
          } catch {}
        }
      } catch {}
    })();
    if (typeof window !== "undefined" && "Notification" in window) {
      setBrowserPerm(Notification.permission);
    }
    return () => { cancelled = true; };
  }, []);

  const requestBrowserPerm = async () => {
    if (!("Notification" in window)) {
      toast("info", en ? "Desktop notifications are not supported in this browser." : "你的浏览器不支持桌面通知");
      return;
    }
    const p = await Notification.requestPermission();
    setBrowserPerm(p);
    if (p === "granted") {
      new Notification("我们的小屋", {
        body: "通知权限已开启 🎉 以后对方的消息会推送过来～",
        tag: "welcome",
      });
    }
  };

  const [savingType, setSavingType] = useState(false);
  const toggleType = async (type: NotifType, v: boolean) => {
    if (savingType) return;
    setSavingType(true);
    const next = { ...enabled, [type]: v };
    try {
      await api.patchProfile({ enabledNotifs: JSON.stringify(next) });
      setEnabled(next);
      setTestResult(null);
    } catch { setTestResult("❌ 保存失败，请重试"); }
    finally { setSavingType(false); }
  };

  return (
    <GlassCard variant="strong" className="p-5">
      <div className="flex items-center gap-2 mb-4">
        <div className="w-9 h-9 grid place-items-center rounded-xl bg-white/50 dark:bg-white/10">
          <Bell className="text-amber-500" />
        </div>
        <h2 className="font-bold">{en ? "Notifications" : "消息提醒"}</h2>
      </div>

      {/* 浏览器通知 */}
      <div className="mb-4">
        <div className="text-xs opacity-70 mb-2 flex items-center gap-1.5">
          <Smartphone size={12} /> {en ? "Browser notifications" : "浏览器通知（电脑/手机桌面弹窗）"}
        </div>
        {browserPerm === "granted" ? (
          <div className="flex items-center gap-2 text-sm text-emerald-500 font-medium">
            <Check size={14} /> {en ? "Enabled for this browser" : "已授权，应用最小化时会自动弹通知"}
          </div>
        ) : browserPerm === "denied" ? (
          <div className="text-sm text-rose-500">
            {en ? "Notifications are blocked in your browser settings." : "已被禁用。请在浏览器地址栏的 🔒 图标里重新允许“通知”权限"}
          </div>
        ) : (
          <button onClick={requestBrowserPerm} className="btn-macaron text-sm flex items-center gap-2">
            <Bell size={14} /> {en ? "Enable browser notifications" : "开启浏览器通知"}
          </button>
        )}
      </div>

      <div className="border-t border-white/30 dark:border-white/10 my-4" />

      {testResult && <p role="alert" className="text-xs text-rose-500 mb-2">{testResult}</p>}
      {/* 通知类型开关 */}
      <div>
        <div className="text-xs opacity-70 mb-3">{en ? "Choose alerts" : "接收哪些通知"}</div>
        <div className="grid sm:grid-cols-2 gap-2">
          {(Object.keys(notifLabels) as NotifType[]).map((type) => {
            const info = notifLabels[type];
            const on = enabled[type] ?? true;
            return (
              <label
                key={type}
                className={cn(
                  "flex items-center gap-2 px-3 py-2 rounded-xl cursor-pointer transition-all",
                  on
                    ? "bg-gradient-to-r from-rose-100/60 to-pink-100/60 dark:from-rose-900/30 dark:to-pink-900/30"
                    : "bg-white/30 dark:bg-white/5 opacity-60"
                )}
              >
                <input
                  type="checkbox"
                  checked={on} disabled={savingType}
                  onChange={(e) => toggleType(type, e.target.checked)}
                  className="accent-rose-400 w-4 h-4"
                />
                <span className="text-xl">{info.emoji}</span>
                <span className="text-sm font-medium">{en ? ({ message: "Messages", diary: "Diary", photo: "Photos", hammer: "Interactions", anniversary: "Anniversaries", complaint: "Complaints", apology: "Apologies" })[type] : info.label}</span>
              </label>
            );
          })}
        </div>
      </div>
    </GlassCard>
  );
}

function PasswordChangeModal({ onClose }: { onClose: () => void }) {
  const en = useI18n().locale === "en";
  const [old, setOld] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy) return;
    if (!old || !newPwd) { setError("请输入旧密码和新密码"); return; }
    if (newPwd.length < 6) { setError("新密码至少 6 位"); return; }
    try {
      setBusy(true);
      await api.changePassword(old, newPwd);
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "修改失败");
    } finally { setBusy(false); }
  };

  return (
    <ModalLayer busy={busy} onClose={onClose}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4"
    >
      <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} exit={{ scale: 0.9 }} className="glass-strong glass-highlight rounded-3xl p-6 max-w-md w-full" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-lg">{en ? "Change password" : "修改密码"}</h2>
          <button disabled={busy} onClick={onClose} className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10"><X size={20} /></button>
        </div>
        {done ? (
          <div className="text-center py-4">
            <Check className="mx-auto text-emerald-500 mb-2" size={32} />
            <p className="font-medium">{en ? "Password updated" : "密码修改成功"}</p>
            <button onClick={onClose} className="btn-macaron text-sm mt-4 px-6">{en ? "Close" : "关闭"}</button>
          </div>
        ) : (
          <div className="space-y-3">
            <input type="password" value={old} onChange={(e) => setOld(e.target.value)} placeholder={en ? "Old password" : "旧密码"} className="input-glass" />
            <input type="password" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} placeholder={en ? "New password (6+ characters)" : "新密码（至少 6 位）"} className="input-glass" />
            {error && <p className="text-xs text-rose-500">{error}</p>}
            <button onClick={submit} disabled={busy} className="btn-macaron text-sm w-full">{en ? "Confirm" : "确认修改"}</button>
          </div>
        )}
      </motion.div>
    </ModalLayer>
  );
}

function RecoveryModal({ onClose }: { onClose: () => void }) {
  const en = useI18n().locale === "en";
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  return (
    <ModalLayer onClose={code ? undefined : onClose} busy={busy}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="glass-strong glass-highlight rounded-3xl p-6 max-w-md w-full space-y-3">
        <h2 className="font-bold text-lg">{en ? "Personal recovery code" : "个人恢复码"}</h2>
        <p className="text-sm opacity-70">{en ? "Keep this single-use code private. Generating a new code invalidates your previous one." : "忘记密码时可使用一次。请单独保管，不要分享给他人。重新生成后旧码立即失效。"}</p>
        {code ? <p className="glass-light rounded-xl p-3 font-mono select-all break-all">{code}</p> :
          <input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} placeholder={en ? "Current password" : "当前密码"} className="input-glass" />}
        {error && <p className="text-xs text-rose-500">{error}</p>}
        <div className="flex justify-end gap-2">
          <button className="btn-glass text-sm" disabled={busy} onClick={onClose}>{en ? (code ? "Saved" : "Cancel") : (code ? "已保存" : "取消")}</button>
          {!code && <button className="btn-macaron text-sm" disabled={busy || !password} onClick={async () => {
            setBusy(true);
            setError("");
            try { setCode((await api.recoveryCode(password)).code); setPassword(""); }
            catch (e) { setError(e instanceof Error ? e.message : "生成失败"); }
            finally { setBusy(false); }
          }}>{en ? "Generate code" : "生成恢复码"}</button>}
        </div>
      </div>
    </ModalLayer>
  );
}

function DeleteAccountModal({ onClose }: { onClose: () => void }) {
  const en = useI18n().locale === "en";
  const { toast } = useToast();
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  const submit = async () => {
    try {
      if (busy || confirm !== "DELETE") return;
      setBusy(true);
      await api.deleteAccount(confirm);
      const uid = store.myId();
      if (uid) await clearOfflineScope(uid);
      router.replace("/login");
    } catch (e) {
      setBusy(false);
      toast("error", e instanceof Error ? e.message : (en ? "Delete failed" : "删除失败"));
    }
  };

  return (
    <ModalLayer busy={busy} onClose={onClose}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-center justify-center p-4"
    >
      <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} exit={{ scale: 0.9 }} className="glass-strong glass-highlight rounded-3xl p-6 max-w-md w-full" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-lg text-rose-500">{en ? "Delete account" : "删除账号"}</h2>
          <button disabled={busy} onClick={onClose} className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10"><X size={20} /></button>
        </div>
        <p className="text-sm opacity-70 mb-4">{en ? "This permanently removes your account and authored content, including archived posts. Owners must unpair first. Type DELETE to confirm." : <>此操作不可撤销。{store.myRole() === "you" ? "请先解除双人绑定。注销将删除个人小屋与本人发布的归档内容。" : "你发布的照片、日记、消息、漂流瓶、吐槽和个人心情将被删除。共同记录保留，邀请码将更新，暗号会清空。"}请输入 DELETE 确认：</>}</p>
        <input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="DELETE" className="input-glass mb-3" />
        <button onClick={submit} disabled={busy || confirm !== "DELETE"} className="btn-glass text-sm w-full bg-rose-100 dark:bg-rose-900/40 text-rose-600 disabled:opacity-40">{en ? "Delete account" : "确认删除账号"}</button>
      </motion.div>
    </ModalLayer>
  );
}
