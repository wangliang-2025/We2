"use client";

import { useI18n } from "@/i18n";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GlassCard } from "@/components/ui/glass-card";
import { api } from "@/lib/api-client";
import { Heart, LogIn, Mail, Lock, Eye, EyeOff, Copy, Check } from "lucide-react";
import { motion } from "framer-motion";

export default function LoginPage() {
  const en = useI18n().locale === "en";
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showReset, setShowReset] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      await api.login(email.trim(), password);
      router.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败");
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="w-full max-w-md"
    >
      <div className="text-center mb-6">
        <div className="inline-flex items-center gap-2 mb-3">
          <Heart className="text-rose-400 animate-heart-beat" size={28} />
          <h1 className="text-3xl font-bold text-gradient-warm">{en ? "Our Little Home" : "我们的小屋"}</h1>
          <Heart className="text-rose-400 animate-heart-beat" size={28} />
        </div>
        <p className="text-sm opacity-70">{en ? "Welcome back" : "欢迎回家 · Welcome back"}</p>
      </div>

      {showReset ? <ResetPasswordForm onBack={() => setShowReset(false)} /> : (
      <GlassCard variant="strong" className="p-6 sm:p-8">
        <form onSubmit={submit} className="space-y-4">
          <div className="relative">
            <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={en ? "Email" : "邮箱"}
              className="input-glass pl-9"
            />
          </div>
          <div className="relative">
            <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
            <input
              type={showPwd ? "text" : "password"}
              required
              minLength={6}
              maxLength={128}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={en ? "Password" : "密码"}
              className="input-glass pl-9 pr-10"
            />
            <button
              type="button"
              onClick={() => setShowPwd((v) => !v)}
              aria-label={showPwd ? (en ? "Hide password" : "隐藏密码") : en ? "Show password" : "显示密码"}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full opacity-55 hover:opacity-100 transition-opacity"
            >
              {showPwd ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>

          {error && (
            <motion.div
              role="alert"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              className="text-sm text-rose-500 font-medium text-center"
            >
              {error}
            </motion.div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="btn-macaron w-full flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {loading ? (
              <span className="animate-pulse-soft">{en ? "Signing in…" : "登录中..."}</span>
            ) : (
              <>
                <LogIn size={16} /> {en ? "Sign in" : "进入小屋"}
              </>
            )}
          </button>
        </form>

        <div className="mt-6 pt-6 border-t border-white/30 dark:border-white/10 text-center text-sm space-y-2">
          <div>
            {en ? "New here?" : "还没有小屋？"}
            <Link href="/register" className="ml-1 text-rose-500 font-bold hover:underline">
              {en ? "Create a home →" : "创建一个 →"}
            </Link>
          </div>
          <div className="opacity-70">
            {en ? "Have an invitation?" : "被邀请加入？"}
            <Link href="/join" className="ml-1 text-purple-500 font-bold hover:underline">
              {en ? "Join with a code →" : "用邀请码加入 →"}
            </Link>
          </div>
          <div>
            <button onClick={() => setShowReset(true)} className="text-sm opacity-50 hover:opacity-100 hover:text-rose-500 transition-all">
              {en ? "Forgot your password?" : "忘记密码？"}
            </button>
          </div>
        </div>
      </GlassCard>
      )}
    </motion.div>
  );
}

function ResetPasswordForm({ onBack }: { onBack: () => void }) {
  const en = useI18n().locale === "en";
  const [email, setEmail] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [newPassword, setNewPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const r = await api.resetPassword(email.trim(), secret.trim());
      setNewPassword(r.newPassword);
    } catch (err) {
      setError(err instanceof Error ? err.message : "重置失败");
    } finally {
      setBusy(false);
    }
  };

  const copyNewPwd = async () => {
    if (!newPassword) return;
    try {
      await navigator.clipboard.writeText(newPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  return (
    <GlassCard variant="strong" className="p-6 sm:p-8">
      <h2 className="font-bold text-lg mb-4 text-center">{en ? "Recover your account" : "找回密码"}</h2>
      <p className="text-xs opacity-70 mb-4 text-center">
        {en ? "Enter your email and the single-use recovery code from Settings." : "输入注册邮箱和预先在设置中生成的个人恢复码。恢复码只能使用一次。"}
      </p>
      {newPassword ? (
        <div className="text-center space-y-3">
          <div className="glass-light glass-highlight rounded-2xl p-4 space-y-2">
            <div className="text-xs opacity-65">{en ? "Your temporary new password" : "新临时密码"}</div>
            <div className="font-mono text-base font-bold break-all select-all">{newPassword}</div>
            <p className="text-[11px] opacity-65">
              {en
                ? "Sign in, change your password, and generate a new recovery code in Settings."
                : "请复制后登录，并在设置中修改密码、重新生成恢复码。"}
            </p>
          </div>
          <button type="button" onClick={() => void copyNewPwd()} className="btn-glass text-sm w-full inline-flex items-center justify-center gap-1.5">
            {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
            {copied ? (en ? "Copied" : "已复制密码") : en ? "Copy new password" : "复制新密码"}
          </button>
          <button type="button" onClick={onBack} className="btn-macaron text-sm w-full">{en ? "Return to sign in" : "返回登录"}</button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={en ? "Account email" : "注册邮箱"} className="input-glass" />
          <input value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={en ? "Recovery code (24 chars)" : "个人恢复码（24 位）"} required autoComplete="off" className="input-glass font-mono" />
          {error && <p role="alert" className="text-xs text-rose-500 text-center">{error}</p>}
          <button type="submit" disabled={busy} className="btn-macaron text-sm w-full disabled:opacity-60">
            {busy ? (en ? "Resetting…" : "重置中…") : en ? "Reset password" : "重置密码"}
          </button>
          <button type="button" onClick={onBack} className="btn-glass text-sm w-full">{en ? "Back" : "返回"}</button>
        </form>
      )}
    </GlassCard>
  );
}
