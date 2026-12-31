"use client";

import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  CircleHelp,
  Loader2,
  MessageSquare,
  Moon,
  RefreshCw,
  Send,
  Smartphone,
  Sparkles,
  Unlink,
} from "lucide-react";
import { api } from "@/lib/api-client";
import {
  aiFeatureKeys,
  allNotifyEvents,
  pushChannels,
  type AIFeatureKey,
  type AIPrefs,
  type AIUsageSummary,
  type DeliveryChannel,
  type Integration,
  type IntegrationInput,
  type IntegrationStatus,
  type NotifPrefs,
  type NotifyEventType,
} from "@/lib/integration-types";
import { useI18n } from "@/i18n";
import { useToast } from "@/components/toast-provider";
import { useConfirm } from "@/components/confirm-provider";
import { GlassCard } from "@/components/ui/glass-card";

type Result = { ok: boolean; text: string };

const EVENT_LABELS: Record<NotifyEventType, [string, string]> = {
  message: ["悄悄话消息", "Chat messages"],
  complaint: ["被吐槽", "Complaints"],
  hammer: ["敲锤互动", "Hammer"],
  apology: ["收到道歉", "Apology"],
  diary: ["对方写日记", "Partner diary"],
  photo: ["上传新照片", "Photos"],
  anniversary: ["纪念日提醒", "Anniversary"],
  wish: ["心愿新增/完成", "Wishes"],
  capsule: ["胶囊解锁", "Capsule unlock"],
  bottle: ["新漂流瓶", "Drift bottle"],
  question: ["问答揭晓", "Daily Q&A revealed"],
  calendar: ["共同日程提醒", "Calendar events"],
  lowMood: ["低落心情关怀", "Low mood alert"],
  comment: ["新评论", "New comments"],
  reply: ["评论回复", "Comment replies"],
  like: ["照片点赞", "Photo likes"],
  relationship: ["关系变化", "Relationship"],
};

const CHANNEL_LABELS: Record<DeliveryChannel, [string, string]> = {
  browser: ["浏览器", "Browser"],
  serverChan: ["微信", "WeChat"],
  bark: ["Bark", "Bark"],
  ntfy: ["ntfy", "ntfy"],
};

const AI_FEATURE_LABELS: Record<AIFeatureKey, [string, string]> = {
  loveQuote: ["每日/手动情话", "Love quotes"],
  apology: ["吐槽道歉生成", "Apology draft"],
  diaryPolish: ["日记润色", "Diary polish"],
  loveLetter: ["短情书", "Love letter"],
  anniversaryCopy: ["纪念日文案", "Anniversary copy"],
  datePlan: ["约会计划", "Date plan"],
  giftIdea: ["礼物建议", "Gift ideas"],
  comfort: ["温柔安慰语", "Comfort note"],
  reviewSummary: ["月度/年度回忆总结", "Memory review summary"],
};

const services: Record<
  Integration,
  { title: string; en: string; url: string; placeholder: string; help: string; helpEn: string }
> = {
  serverChan: {
    title: "微信通知 · Server酱",
    en: "WeChat · ServerChan",
    url: "https://sct.ftqq.com/sendkey/",
    placeholder: "SCT… / https://sctapi.ftqq.com/SCT….send",
    help: "登录 Server酱 Turbo，确认微信通道已开启，粘贴 SendKey 或推送链接。",
    helpEn: "Enable WeChat in ServerChan Turbo, then paste your SendKey or delivery link.",
  },
  bark: {
    title: "苹果手机通知 · Bark",
    en: "iPhone · Bark",
    url: "https://bark.day.app/",
    placeholder: "https://api.day.app/YourDeviceKey",
    help: "在 iPhone 上打开 Bark 并允许通知。复制 App 中的推送链接，示例标题和正文会自动忽略。",
    helpEn: "Allow notifications in Bark on your iPhone and paste the app's push link. Sample text is ignored.",
  },
  ntfy: {
    title: "安卓手机通知 · ntfy",
    en: "Android · ntfy",
    url: "https://docs.ntfy.sh/subscribe/phone/",
    placeholder: "https://ntfy.sh/your-private-topic",
    help: "先在 ntfy 中订阅同一主题，再粘贴完整链接。公开主题可被他人订阅，建议使用随机长名称或受保护的主题。",
    helpEn: "Subscribe in ntfy first. Use an unguessable topic or a protected topic.",
  },
  ai: {
    title: "主用外部 AI 接口",
    en: "Primary external AI",
    url: "https://developers.openai.com/api/reference/resources/chat",
    placeholder: "https://api.openai.com/v1",
    help: "支持 OpenAI 兼容的 Chat Completions。填写基础地址或完整对话地址。更换地址需重新输入密钥。",
    helpEn: "Use an OpenAI-compatible base URL or full Chat Completions URL. Re-enter your key when changing the endpoint.",
  },
  aiBackup: {
    title: "备用 AI 服务（可选）",
    en: "Backup AI service (optional)",
    url: "https://developers.openai.com/api/reference/resources/chat",
    placeholder: "https://api.deepseek.com/v1",
    help: "仅在主服务明确失败且你已开启「允许切换备用服务」时使用。超时结果不明不会自动切换。",
    helpEn: "Used only when primary fails clearly and backup authorization is enabled. Never auto-switched on timeout.",
  },
};

function Feedback({ result }: { result: Result | null }) {
  if (!result) return null;
  return (
    <p
      role="status"
      className={
        "text-xs mt-2 leading-relaxed break-words " +
        (result.ok ? "text-emerald-700 dark:text-emerald-300" : "text-rose-600 dark:text-rose-300")
      }
    >
      {result.text}
    </p>
  );
}

function ServiceEditor({
  channel,
  status,
  onChange,
}: {
  channel: Integration;
  status: IntegrationStatus;
  onChange: (next: IntegrationStatus) => void;
}) {
  const { locale, t } = useI18n();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const isAi = channel === "ai" || channel === "aiBackup";
  const savedAi = channel === "aiBackup" ? status.aiBackup : status.ai;
  const bound = channel === "aiBackup" ? Boolean(status.aiBackup) : Boolean(status[channel]);
  const service = services[channel];
  const label = en ? service.en : service.title;
  const [value, setValue] = useState(isAi ? savedAi?.url ?? "" : "");
  const [model, setModel] = useState(isAi ? savedAi?.model ?? "" : "");
  const [secret, setSecret] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState<"save" | "test" | "remove" | "models" | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const changed =
    Boolean(secret.trim()) ||
    (isAi
      ? value.trim() !== (savedAi?.url ?? "") || model.trim() !== (savedAi?.model ?? "")
      : Boolean(value.trim()));
  const ready = isAi
    ? Boolean(value.trim() && model.trim() && (secret.trim() || (savedAi && !savedAi.unreadable)))
    : Boolean(value.trim());
  const canTest = changed ? ready : bound || (channel === "ai" && status.serverAI);

  const update = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    set(e.target.value);
    setResult(null);
  };

  const loadModels = async () => {
    if (busy || !isAi) return;
    setBusy("models");
    setResult(null);
    try {
      const res = await api.fetchAIModels({
        slot: channel === "aiBackup" ? "backup" : "primary",
        value: value.trim() || undefined,
        apiKey: secret.trim() || undefined,
      });
      setModels(res.models);
      setResult({ ok: res.ok, text: res.message });
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : "获取模型失败，请手动填写" });
    } finally {
      setBusy(null);
    }
  };

  const run = async (action: "save" | "test" | "remove") => {
    if (busy) return;
    if (
      action === "remove" &&
      !(await askConfirm(
        isAi
          ? en
            ? "Remove these AI settings?"
            : "清除该 AI 配置？"
          : en
            ? "Disconnect " + label + "?"
            : "确定解除绑定「" + label + "」吗？"
      ))
    )
      return;
    setBusy(action);
    setResult(null);
    try {
      const draft: IntegrationInput = { channel };
      if (changed) {
        draft.value = value.trim();
        if (isAi) {
          draft.apiKey = secret.trim();
          draft.model = model.trim();
        }
        if (channel === "ntfy") draft.token = secret.trim();
      }
      if (action === "test") {
        const test = await api.testIntegration(draft);
        const hint = !test.ok
          ? `${test.message}${test.suggestion ? " · " + test.suggestion : ""}`
          : en
            ? isAi
              ? `Model replied${test.model ? " (" + test.model + ")" : ""}.`
              : "Request accepted. Check your device."
            : test.message;
        const unsaved = changed && test.ok ? (en ? " Save to apply." : " 当前测试配置尚未保存。") : "";
        setResult({ ok: test.ok, text: `${hint} · ${test.elapsedMs} ms${unsaved}` });
      } else {
        const next = await api.saveIntegration(action === "remove" ? { channel, remove: true } : draft);
        onChange(next);
        const updatedAi = channel === "aiBackup" ? next.aiBackup : next.ai;
        setSecret("");
        setValue(isAi ? updatedAi?.url ?? "" : "");
        setModel(isAi ? updatedAi?.model ?? "" : "");
        setResult({
          ok: true,
          text: action === "remove" ? (en ? "Removed" : "已解除绑定") : t("settings.saved"),
        });
      }
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : "操作失败，请重试" });
    } finally {
      setBusy(null);
    }
  };

  const Icon = isAi ? Sparkles : channel === "serverChan" ? MessageSquare : Smartphone;
  const inputClass = "input-glass text-sm min-w-0";
  return (
    <fieldset aria-label={label} className="min-w-0" disabled={!!busy}>
      <div className="flex items-center gap-1.5 mb-2 flex-wrap">
        <Icon size={isAi ? 18 : 15} className={isAi ? "text-purple-500" : "opacity-70"} />
        <h3 className={isAi ? "font-bold text-sm" : "text-sm font-medium"}>{label}</h3>
        <button
          type="button"
          title={en ? service.helpEn : service.help}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="p-1 opacity-60 hover:opacity-100"
        >
          <CircleHelp size={15} />
        </button>
        <span className={"ml-auto text-xs " + (bound ? "text-emerald-700 dark:text-emerald-300" : "opacity-60")}>
          {bound
            ? en
              ? "Configured"
              : "已绑定"
            : channel === "ai"
              ? status.serverAI
                ? en
                  ? "Site default"
                  : "网站默认"
                : en
                  ? "Local templates"
                  : "本地模板"
              : en
                ? "Not connected"
                : "未绑定"}
        </span>
      </div>
      {expanded && (
        <p className="text-xs opacity-80 mb-3 leading-relaxed">
          {en ? service.helpEn : service.help}{" "}
          <a className="text-rose-500 underline" href={service.url} target="_blank" rel="noreferrer">
            {en ? "Setup guide" : "查看官方说明"}
          </a>
        </p>
      )}
      {isAi && savedAi?.unreadable && (
        <p className="text-xs text-rose-500 mb-2">{en ? "Re-enter your settings." : "原配置无法读取，请重新填写。"}</p>
      )}
      <label className="block">
        {isAi && (
          <span className="text-xs opacity-70 block mb-1">
            {en ? "API base URL or chat endpoint" : "请求网址（基础地址或完整对话地址）"}
          </span>
        )}
        <input
          type={isAi ? "url" : "password"}
          className={inputClass}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-label={isAi ? label : label}
          value={value}
          onChange={update(setValue)}
          placeholder={
            !isAi && bound
              ? en
                ? "Saved securely · enter a new link to replace"
                : "已保存 · 输入新链接可替换"
              : service.placeholder
          }
        />
      </label>
      {isAi && (
        <div className="grid sm:grid-cols-2 gap-2 mt-2">
          <label className="min-w-0">
            <span className="text-xs opacity-70 block mb-1">API Key</span>
            <input
              type="password"
              autoComplete="new-password"
              spellCheck={false}
              value={secret}
              onChange={update(setSecret)}
              placeholder={bound ? (en ? "Blank keeps saved key" : "留空保留原密钥") : "sk-…"}
              className={inputClass}
            />
          </label>
          <label className="min-w-0">
            <span className="text-xs opacity-70 flex items-center justify-between mb-1">
              <span>{en ? "Model ID" : "模型名称"}</span>
              <button
                type="button"
                onClick={loadModels}
                className="text-sky-600 dark:text-sky-300 inline-flex items-center gap-0.5 hover:underline"
              >
                <RefreshCw size={10} className={busy === "models" ? "animate-spin" : ""} />
                {en ? "List" : "获取列表"}
              </button>
            </span>
            <input
              value={model}
              onChange={update(setModel)}
              list={`models-${channel}`}
              autoCapitalize="none"
              spellCheck={false}
              placeholder="gpt-4o-mini"
              className={inputClass}
            />
            {models.length > 0 && (
              <datalist id={`models-${channel}`}>
                {models.map(id => (
                  <option key={id} value={id} />
                ))}
              </datalist>
            )}
          </label>
        </div>
      )}
      {channel === "ntfy" && (
        <input
          className={inputClass + " mt-2"}
          type="password"
          autoComplete="new-password"
          value={secret}
          onChange={update(setSecret)}
          placeholder={en ? "Access token for protected topics (optional)" : "受保护主题的访问令牌（可选）"}
        />
      )}
      <div className="flex flex-wrap items-center gap-2 mt-2">
        <button
          type="button"
          disabled={!changed || !ready}
          onClick={() => run("save")}
          className="btn-macaron text-xs inline-flex gap-1 items-center disabled:opacity-50"
        >
          {busy === "save" ? <Loader2 className="animate-spin" size={13} /> : <Check size={13} />}
          {t("common.save")}
        </button>
        <button
          type="button"
          disabled={!canTest}
          onClick={() => run("test")}
          className="btn-glass text-xs inline-flex items-center gap-1 disabled:opacity-50"
        >
          {busy === "test" ? <Loader2 className="animate-spin" size={13} /> : <Send size={13} />}
          {isAi ? (en ? "Test connection" : "测试连通性") : en ? "Send test" : "发送测试通知"}
        </button>
        {bound && (
          <button
            type="button"
            onClick={() => run("remove")}
            className="text-xs text-rose-500 inline-flex gap-1 items-center p-1"
          >
            <Unlink size={12} />
            {en ? "Remove" : "解绑"}
          </button>
        )}
      </div>
      <Feedback result={result} />
    </fieldset>
  );
}

export function IntegrationSettings() {
  const { locale } = useI18n();
  const { toast } = useToast();
  const en = locale === "en";
  const [status, setStatus] = useState<IntegrationStatus>();
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [showRouting, setShowRouting] = useState(false);
  const [showBackupAI, setShowBackupAI] = useState(false);
  const [showAIControls, setShowAIControls] = useState(false);
  const [usage, setUsage] = useState<AIUsageSummary | null>(null);
  const [notifDraft, setNotifDraft] = useState<NotifPrefs | null>(null);
  const [aiDraft, setAiDraft] = useState<AIPrefs | null>(null);

  useEffect(() => {
    let active = true;
    api
      .integrations()
      .then(data => {
        if (!active) return;
        setStatus(data);
        setNotifDraft(data.notifPrefs);
        setAiDraft(data.aiPrefs);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  useEffect(() => {
    if (!showAIControls) return;
    let active = true;
    api
      .getAIUsage()
      .then(data => {
        if (active) setUsage(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [showAIControls]);

  if (!status || !notifDraft || !aiDraft) {
    return (
      <GlassCard variant="strong" className="p-5 text-sm">
        {failed ? (
          <button
            className="btn-glass"
            onClick={() => {
              setFailed(false);
              setAttempt(n => n + 1);
            }}
          >
            {en ? "Could not load integrations. Retry" : "推送及 AI 设置加载失败，点击重试"}
          </button>
        ) : en ? (
          "Loading…"
        ) : (
          "正在读取推送及 AI 设置…"
        )}
      </GlassCard>
    );
  }

  const togglePreview = async () => {
    setSaving(true);
    try {
      const next = await api.saveIntegration({ pushPreview: !status.pushPreview });
      setStatus(prev => prev && { ...prev, pushPreview: next.pushPreview });
      setResult(null);
    } catch {
      setResult({ ok: false, text: en ? "Could not save. Try again." : "保存失败，请重试" });
    } finally {
      setSaving(false);
    }
  };

  const toggleRoute = (event: NotifyEventType, ch: DeliveryChannel) => {
    setNotifDraft(prev => {
      if (!prev) return prev;
      const current = prev.routing[event] ?? {};
      const nextVal = !(current[ch] ?? false);
      return {
        ...prev,
        routing: {
          ...prev.routing,
          [event]: { ...current, [ch]: nextVal },
        },
      };
    });
  };

  const saveNotifPrefs = async () => {
    setSaving(true);
    try {
      const next = await api.saveIntegration({ notifPrefs: notifDraft });
      setStatus(next);
      setNotifDraft(next.notifPrefs);
      setResult({ ok: true, text: en ? "Notification preferences saved." : "通知路由与免打扰设置已保存。" });
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : "保存失败" });
    } finally {
      setSaving(false);
    }
  };

  const saveAIPrefs = async () => {
    setSaving(true);
    try {
      const next = await api.saveIntegration({ aiPrefs: aiDraft });
      setStatus(next);
      setAiDraft(next.aiPrefs);
      setResult({ ok: true, text: en ? "AI quota & permissions saved." : "AI 额度与功能授权已保存。" });
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : "保存失败" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <GlassCard variant="strong" className="p-5">
        <h2 className="font-bold mb-2 flex items-center gap-2">
          <Smartphone size={19} className="text-rose-500" />
          {en ? "Phone notifications" : "手机推送"}
        </h2>
        <p className="text-xs opacity-70 leading-relaxed">
          {en
            ? "Only for your account. Each test sends a real notification without saving changes."
            : "仅绑定当前账号。测试会真实发送一条通知，不会覆盖已保存的配置。ntfy 公开主题可能被他人订阅，请使用随机主题名。"}
        </p>
        <label className="flex items-center gap-2 mt-3 text-xs">
          <input
            type="checkbox"
            checked={status.pushPreview}
            disabled={saving}
            onChange={togglePreview}
            className="accent-rose-400"
          />
          {en ? "Include names and content previews in external notifications" : "向已绑定的推送服务发送昵称和内容预览"}
        </label>
        <Feedback result={result} />

        {pushChannels.map(channel => (
          <div key={channel} className="border-t border-white/30 dark:border-white/10 mt-4 pt-3">
            <ServiceEditor
              channel={channel}
              status={status}
              onChange={next => setStatus(prev => prev && { ...prev, [channel]: next[channel] })}
            />
          </div>
        ))}

        {/* 折叠区：分事件渠道路由、免打扰、消息合并与渠道个性设置 */}
        <div className="border-t border-white/30 dark:border-white/10 mt-4 pt-3">
          <button
            type="button"
            aria-expanded={showRouting}
            onClick={() => setShowRouting(v => !v)}
            className="flex w-full items-center gap-2 text-xs font-semibold opacity-80"
          >
            <Moon size={14} className="text-indigo-400" />
            {en ? "Routing, quiet hours & channel options" : "分事件渠道、免打扰与个性设置"}
            <ChevronDown size={14} className={"ml-auto transition-transform " + (showRouting ? "rotate-180" : "")} />
          </button>

          {showRouting && (
            <div className="mt-3 space-y-3 text-xs">
              <div className="glass-light rounded-2xl p-3 space-y-2">
                <div className="font-medium">{en ? "Quiet hours" : "免打扰时段（含开始、不含结束）"}</div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={notifDraft.quietHours.enabled}
                    onChange={e =>
                      setNotifDraft({
                        ...notifDraft,
                        quietHours: { ...notifDraft.quietHours, enabled: e.target.checked },
                      })
                    }
                    className="accent-rose-400"
                  />
                  {en ? "Enable quiet hours" : "开启免打扰"}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label>
                    <span className="opacity-70">{en ? "Start" : "开始"}</span>
                    <input
                      type="time"
                      className="input-glass text-xs mt-0.5"
                      value={notifDraft.quietHours.start}
                      onChange={e =>
                        setNotifDraft({
                          ...notifDraft,
                          quietHours: { ...notifDraft.quietHours, start: e.target.value },
                        })
                      }
                    />
                  </label>
                  <label>
                    <span className="opacity-70">{en ? "End" : "结束"}</span>
                    <input
                      type="time"
                      className="input-glass text-xs mt-0.5"
                      value={notifDraft.quietHours.end}
                      onChange={e =>
                        setNotifDraft({
                          ...notifDraft,
                          quietHours: { ...notifDraft.quietHours, end: e.target.value },
                        })
                      }
                    />
                  </label>
                </div>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={notifDraft.quietHours.digestAfterQuiet}
                    onChange={e =>
                      setNotifDraft({
                        ...notifDraft,
                        quietHours: { ...notifDraft.quietHours, digestAfterQuiet: e.target.checked },
                      })
                    }
                    className="accent-rose-400"
                  />
                  {en ? "Send one unread summary after quiet hours" : "结束后仅汇总发送一条未读消息提醒"}
                </label>
              </div>

              <div className="glass-light rounded-2xl p-3 space-y-2">
                <div className="grid sm:grid-cols-3 gap-2">
                  <label>
                    <span className="opacity-70">{en ? "Coalesce (sec)" : "消息合并(秒)"}</span>
                    <input
                      type="number"
                      min={0}
                      max={600}
                      className="input-glass text-xs mt-0.5"
                      value={notifDraft.coalesceSec}
                      onChange={e =>
                        setNotifDraft({ ...notifDraft, coalesceSec: Math.max(0, Math.min(600, Number(e.target.value) || 0)) })
                      }
                    />
                  </label>
                  <label>
                    <span className="opacity-70">{en ? "Bark group" : "Bark 分组"}</span>
                    <input
                      className="input-glass text-xs mt-0.5"
                      value={notifDraft.bark.group}
                      onChange={e =>
                        setNotifDraft({ ...notifDraft, bark: { ...notifDraft.bark, group: e.target.value } })
                      }
                    />
                  </label>
                  <label>
                    <span className="opacity-70">{en ? "ntfy priority" : "ntfy 优先级"}</span>
                    <select
                      className="input-glass text-xs mt-0.5"
                      value={notifDraft.ntfy.priority}
                      onChange={e =>
                        setNotifDraft({ ...notifDraft, ntfy: { priority: Number(e.target.value) } })
                      }
                    >
                      {[1, 2, 3, 4, 5].map(n => (
                        <option key={n} value={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              <div className="glass-light rounded-2xl p-3 space-y-2">
                <div className="font-medium">{en ? "Per-event channels (leave unset to use defaults)" : "分事件渠道开关（勾选后覆盖默认配置）"}</div>
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {allNotifyEvents.map(ev => (
                    <div key={ev} className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 pb-1">
                      <span className="min-w-[90px]">{EVENT_LABELS[ev][en ? 1 : 0]}</span>
                      <div className="flex flex-wrap gap-2">
                        {(["browser", ...pushChannels] as const).map(ch => {
                          const checked = notifDraft.routing[ev]?.[ch] ?? false;
                          return (
                            <label key={ch} className="inline-flex items-center gap-1 opacity-85">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleRoute(ev, ch)}
                                className="accent-rose-400"
                              />
                              {CHANNEL_LABELS[ch][en ? 1 : 0]}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <button type="button" disabled={saving} onClick={saveNotifPrefs} className="btn-macaron text-xs">
                {en ? "Save notification rules" : "保存通知路由与免打扰设置"}
              </button>
            </div>
          )}
        </div>
      </GlassCard>

      <GlassCard variant="strong" className="p-5 space-y-4">
        <label className="block text-sm">
          {en ? "AI usage" : "AI 调用方式"}
          <select
            className="input-glass mt-1"
            disabled={saving}
            value={status.aiMode}
            onChange={async e => {
              setSaving(true);
              try {
                const next = await api.saveIntegration({ aiMode: e.target.value });
                setStatus(prev => prev && { ...prev, aiMode: next.aiMode });
              } catch {
                toast("error", en ? "Save failed" : "保存失败");
              } finally {
                setSaving(false);
              }
            }}
          >
            <option value="local">{en ? "Local only" : "仅本地文案"}</option>
            <option value="manual">{en ? "Only when requested" : "手动生成"}</option>
            <option value="daily">{en ? "One quote per day per language" : "每日情话（每种语言每天一次）"}</option>
            <option value="auto">{en ? "Generate on each visit" : "每次打开自动生成"}</option>
          </select>
          <span className="text-xs opacity-70 block mt-1">
            {en
              ? "Tests send one short request and may incur a fee."
              : "每日模式下首页和游戏共用一条情话。测试会向模型发送一次短请求，可能产生少量费用。"}
          </span>
        </label>

        <ServiceEditor
          channel="ai"
          status={status}
          onChange={next => setStatus(prev => prev && { ...prev, ai: next.ai })}
        />

        <div className="border-t border-white/30 dark:border-white/10 pt-3">
          <button
            type="button"
            aria-expanded={showBackupAI}
            onClick={() => setShowBackupAI(v => !v)}
            className="flex w-full items-center gap-2 text-xs font-semibold opacity-80"
          >
            <Sparkles size={14} className="text-purple-400" />
            {en ? "Backup AI endpoint" : "备用 AI 服务"}
            <ChevronDown size={14} className={"ml-auto transition-transform " + (showBackupAI ? "rotate-180" : "")} />
          </button>
          {showBackupAI && (
            <div className="mt-3">
              <ServiceEditor
                channel="aiBackup"
                status={status}
                onChange={next => setStatus(prev => prev && { ...prev, aiBackup: next.aiBackup })}
              />
            </div>
          )}
        </div>

        <div className="border-t border-white/30 dark:border-white/10 pt-3">
          <button
            type="button"
            aria-expanded={showAIControls}
            onClick={() => setShowAIControls(v => !v)}
            className="flex w-full items-center gap-2 text-xs font-semibold opacity-80"
          >
            <Sparkles size={14} className="text-amber-500" />
            {en ? "Quotas, monthly usage & feature permissions" : "调用额度、本月用量与功能授权"}
            <ChevronDown size={14} className={"ml-auto transition-transform " + (showAIControls ? "rotate-180" : "")} />
          </button>
          {showAIControls && (
            <div className="mt-3 space-y-3 text-xs">
              {usage && (
                <div className="glass-light rounded-2xl p-3 space-y-1">
                  <div>
                    {en
                      ? `Today: ${usage.dailyUsed}${usage.dailyLimit ? " / " + usage.dailyLimit : " (unlimited)"}`
                      : `今日已调用：${usage.dailyUsed}${usage.dailyLimit ? " / " + usage.dailyLimit : "（不限）"}`}
                  </div>
                  <div className="opacity-80">
                    {en
                      ? `This month (${usage.month}): ${usage.monthlyCount} calls · ${usage.monthlyTokens} tokens${
                          usage.hasUnknownUsage ? " (some unknown)" : ""
                        }`
                      : `本月（${usage.month}）：${usage.monthlyCount} 次 · Token ${usage.monthlyTokens}${
                          usage.hasUnknownUsage ? "（部分服务商未返回用量，标为未知）" : ""
                        }`}
                  </div>
                </div>
              )}

              <label className="block">
                <span className="opacity-70">{en ? "Daily call limit (0 = unlimited)" : "每日调用上限（0 表示不限）"}</span>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  className="input-glass text-xs mt-1"
                  value={aiDraft.dailyLimit}
                  onChange={e =>
                    setAiDraft({ ...aiDraft, dailyLimit: Math.max(0, Math.min(10000, Number(e.target.value) || 0)) })
                  }
                />
              </label>

              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={aiDraft.backupAuthorized}
                  onChange={e => setAiDraft({ ...aiDraft, backupAuthorized: e.target.checked })}
                  className="accent-rose-400"
                />
                {en
                  ? "Allow failover to backup AI when primary fails"
                  : "主服务失败时允许向已绑定的备用服务发送相同内容"}
              </label>

              <div className="grid sm:grid-cols-2 gap-1.5">
                {aiFeatureKeys.map(k => (
                  <label key={k} className="flex items-center gap-2 glass-light rounded-xl px-2.5 py-1.5">
                    <input
                      type="checkbox"
                      checked={aiDraft.features[k]}
                      onChange={e =>
                        setAiDraft({
                          ...aiDraft,
                          features: { ...aiDraft.features, [k]: e.target.checked },
                        })
                      }
                      className="accent-rose-400"
                    />
                    {AI_FEATURE_LABELS[k][en ? 1 : 0]}
                  </label>
                ))}
              </div>

              <button type="button" disabled={saving} onClick={saveAIPrefs} className="btn-macaron text-xs">
                {en ? "Save AI limits & permissions" : "保存额度与功能授权"}
              </button>
            </div>
          )}
        </div>
      </GlassCard>
    </>
  );
}
