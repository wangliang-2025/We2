"use client";

import { useI18n } from "@/i18n";
import { formatDate } from "@/lib/utils";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GlassCard } from "@/components/ui/glass-card";
import { api } from "@/lib/api-client";
import { Heart, Sparkles, Mail, Lock, User, Calendar, MapPin, Copy, Check, Eye, EyeOff, Link2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

export default function RegisterPage() {
  const en = useI18n().locale === "en";
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState(formatDate(new Date()));
  const [cityA, setCityA] = useState("");
  const [cityB, setCityB] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      const r = await api.register({
        email: email.trim(),
        password,
        name: name.trim(),
        startDate,
        cityA: cityA.trim() || undefined,
        cityB: cityB.trim() || undefined,
      });
      if (r?.couple?.inviteCode) {
        setInviteCode(r.couple.inviteCode);
      } else {
        setError("注册成功但未获取到邀请码，请重试");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "注册失败");
    } finally {
      setLoading(false);
    }
  };

  const enter = () => router.replace("/");

  const copyText = async (val: string, kind: "code" | "link") => {
    try { await navigator.clipboard.writeText(val); } catch { return; }
    setCopied(kind);
    setTimeout(() => setCopied(null), 1500);
  };

  if (inviteCode) {
    const inviteLink = typeof window !== "undefined" ? `${window.location.origin}/join?code=${inviteCode}` : `/join?code=${inviteCode}`;
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ type: "spring", duration: 0.5 }}
        className="w-full max-w-md"
      >
        <GlassCard variant="strong" className="p-8 text-center">
          <div className="text-6xl mb-4 animate-heart-beat">💝</div>
          <h2 className="text-2xl font-bold text-gradient-warm mb-2">{en ? "Your home is ready!" : "小屋创建成功！"}</h2>
          <p className="text-sm opacity-70 mb-6">
            {en ? "Share this invitation code or link with your partner." : "把下面的邀请码或链接发给 TA，即可直接加入你们的小屋"}
          </p>

          <div className="glass-light glass-highlight rounded-2xl p-6 mb-4">
            <div className="text-xs opacity-60 mb-2">{en ? "Invitation code" : "邀请码"}</div>
            <div className="text-4xl font-bold tracking-[0.3em] text-gradient-warm font-mono">
              {inviteCode}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 mb-3">
            <button
              type="button"
              onClick={() => void copyText(inviteCode, "code")}
              className="btn-glass text-xs flex items-center justify-center gap-1.5"
            >
              {copied === "code" ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
              {copied === "code" ? (en ? "Copied" : "已复制") : en ? "Copy code" : "复制邀请码"}
            </button>
            <button
              type="button"
              onClick={() => void copyText(inviteLink, "link")}
              className="btn-glass text-xs flex items-center justify-center gap-1.5"
            >
              {copied === "link" ? <Check size={14} className="text-emerald-500" /> : <Link2 size={14} />}
              {copied === "link" ? (en ? "Copied" : "已复制") : en ? "Copy link" : "复制邀请链接"}
            </button>
          </div>

          <button type="button" onClick={enter} className="btn-macaron text-sm w-full flex items-center justify-center gap-2">
            <Heart size={14} /> {en ? "Enter our home" : "进入我们的小屋"}
          </button>

          <p className="text-xs opacity-50 mt-4">{en ? "You can view or renew this code in Settings." : "邀请码可以在【设置】页随时查看"}</p>
        </GlassCard>
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="w-full max-w-md"
    >
      <div className="text-center mb-6">
        <div className="inline-flex items-center gap-2 mb-3">
          <Sparkles className="text-purple-400" size={24} />
          <h1 className="text-3xl font-bold text-gradient-warm">{en ? "Create a home" : "创建小屋"}</h1>
        </div>
        <p className="text-sm opacity-70">{en ? "Create your private space for two" : "第一步：建立你们的私密空间"}</p>
      </div>

      <GlassCard variant="strong" className="p-6 sm:p-8">
        <form onSubmit={submit} className="space-y-3">
          <div className="relative">
            <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
            <input
              required
              maxLength={40}
              autoComplete="nickname"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={en ? "Your nickname" : "你的昵称（如：小狮子）"}
              className="input-glass pl-9"
            />
          </div>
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
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={en ? "Password (6+ characters)" : "密码（至少 6 位）"}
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
          <div>
            <label className="block text-[11px] opacity-65 mb-1 pl-1">
              {en ? "Together since" : "在一起的日期"}
            </label>
            <div className="relative">
              <Calendar size={16} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="input-glass pl-9"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="relative">
              <MapPin size={16} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
              <input
                maxLength={40}
                value={cityA}
                onChange={(e) => setCityA(e.target.value)}
                placeholder={en ? "Your city" : "你的城市"}
                className="input-glass pl-9"
              />
            </div>
            <div className="relative">
              <MapPin size={16} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
              <input
                maxLength={40}
                value={cityB}
                onChange={(e) => setCityB(e.target.value)}
                placeholder={en ? "Partner’s city" : "TA 的城市"}
                className="input-glass pl-9"
              />
            </div>
          </div>

          <AnimatePresence>
            {error && (
              <motion.div
                role="alert"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="text-sm text-rose-500 font-medium text-center"
              >
                {error}
              </motion.div>
            )}
          </AnimatePresence>

          <button
            type="submit"
            disabled={loading}
            className="btn-macaron w-full flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {en ? (loading ? "Creating…" : "🏡 Create a home") : (loading ? "创建中..." : "🏡 创建小屋")}
          </button>
        </form>

        <div className="mt-6 pt-6 border-t border-white/30 dark:border-white/10 text-center text-sm">
          {en ? "Already have an account?" : "已经有小屋？"}
          <Link href="/login" className="ml-1 text-rose-500 font-bold hover:underline">
            {en ? "Sign in →" : "去登录 →"}
          </Link>
        </div>
      </GlassCard>
    </motion.div>
  );
}
