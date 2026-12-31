"use client";

import { useI18n } from "@/i18n";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GlassCard } from "@/components/ui/glass-card";
import { api } from "@/lib/api-client";
import { Heart, KeyRound, Mail, Lock, User, Eye, EyeOff } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

export default function JoinPage() {
  const en = useI18n().locale === "en";
  const router = useRouter();
  const [inviteCode, setInviteCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 支持分享链接 /join?code=ABCDEF 自动填入邀请码
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("code");
    if (code && /^[A-Za-z0-9]{4,8}$/.test(code.trim())) {
      setInviteCode(code.trim().toUpperCase().slice(0, 6));
    }
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      await api.join({
        inviteCode: inviteCode.trim().toUpperCase(),
        email: email.trim(),
        password,
        name: name.trim(),
      });
      router.replace("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "加入失败");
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
          <h1 className="text-3xl font-bold text-gradient-warm">{en ? "Join your partner" : "加入 TA 的小屋"}</h1>
        </div>
        <p className="text-sm opacity-70">{en ? "Enter the code from your partner." : "用 TA 给你的邀请码进入你们的小屋"}</p>
      </div>

      <GlassCard variant="strong" className="p-6 sm:p-8">
        <form onSubmit={submit} className="space-y-3">
          <div className="relative">
            <KeyRound size={16} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
            <input
              required
              maxLength={6}
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
              placeholder={en ? "6-character invite code" : "邀请码（6 位）"}
              className="input-glass pl-9 font-mono tracking-widest text-center font-bold uppercase"
            />
          </div>
          <div className="relative">
            <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
            <input
              required
              maxLength={40}
              autoComplete="nickname"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={en ? "Your nickname" : "你的昵称"}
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
            {en ? (loading ? "Joining…" : "💕 Join our home") : (loading ? "进入中..." : "💕 进入我们的小屋")}
          </button>
        </form>

        <div className="mt-6 pt-6 border-t border-white/30 dark:border-white/10 text-center text-sm">
          {en ? "Already a member?" : "已经在小屋里？"}
          <Link href="/login" className="ml-1 text-rose-500 font-bold hover:underline">
            {en ? "Sign in →" : "去登录 →"}
          </Link>
        </div>
      </GlassCard>
    </motion.div>
  );
}
