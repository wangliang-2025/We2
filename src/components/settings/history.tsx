"use client";

import { useEffect, useState } from "react";
import { Archive, Bell, ChevronDown, Heart, RotateCcw, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n";
import { useConfirm } from "@/components/confirm-provider";
import { request } from "@/lib/api-client";
import { hydrateFromServer, store } from "@/lib/storage";
import { clearOfflineScope } from "@/lib/offline-store";
import { formatDate } from "@/lib/utils";
import { GlassCard } from "@/components/ui/glass-card";

type Deleted = {
  id: string; kind: string; byMe: boolean; label: string; expiresAt: string; canRestore: boolean; canPurge: boolean;
};
type Job = {
  id: string;
  type: string;
  channel: string;
  attempts: number;
  state: string;
  errorCode?: string | null;
  deferredUntil?: string | null;
  createdAt: string;
  retryAt?: string;
};
type Relation = {
  archives: { coupleId: string; couple: { startDate: string; archivedAt: string } }[];
  closed: boolean; pending: "mine" | "partner" | null; partner: { name: string } | null; expires: string | null;
};
const labels: Record<string, [string, string]> = {
  photo: ["照片", "Photo"], diary: ["日记", "Diary"], wish: ["心愿", "Wish"], place: ["地点", "Place"],
  complaint: ["吐槽", "Complaint"], anniversary: ["纪念日", "Anniversary"], message: ["消息", "Message"],
  hammer: ["互动", "Interaction"], apology: ["道歉", "Apology"], accepted: ["服务已接收", "Accepted"],
  retry: ["等待重试", "Retry pending"], failed: ["失败", "Failed"], sending: ["发送中", "Sending"],
  pending: ["待发送", "Queued"], cancelled: ["已取消", "Cancelled"],
  uncertain: ["结果待确认", "Outcome uncertain"], deferred: ["免打扰暂缓", "Quiet deferred"],
  capsule: ["时间胶囊", "Capsule"], bottle: ["漂流瓶", "Bottle"], relationship: ["关系", "Relationship"],
  question: ["每日问答", "Daily Q&A"], calendar: ["共同日程", "Calendar"], lowMood: ["低落关怀", "Low mood"],
  comment: ["评论", "Comment"], reply: ["回复", "Reply"], like: ["点赞", "Like"],
};
const button = "btn-glass text-xs inline-flex items-center justify-center gap-1 disabled:opacity-50";
const row = "glass-light rounded-2xl p-3 text-sm flex flex-wrap gap-2 items-center";

export function HistorySettings() {
  const { locale } = useI18n();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const label = (key: string) => labels[key]?.[en ? 1 : 0] ?? key;
  const [panel, setPanel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [trash, setTrash] = useState<Deleted[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [relation, setRelation] = useState<Relation>();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!panel) return;
    let active = true;
    const load = async () => {
      try {
        if (panel === "trash") {
          const rows = await request<Deleted[]>("/api/trash");
          if (active) setTrash(rows);
        } else if (panel === "deliveries") {
          const rows = await request<Job[]>("/api/deliveries");
          if (active) setJobs(rows);
        } else {
          const data = await request<Relation>("/api/relationship");
          if (active) setRelation(data);
        }
      } catch (e) { if (active) setError(e instanceof Error ? e.message : "Error"); }
    };
    void load();
    let timer: ReturnType<typeof setTimeout>;
    const sync = () => { clearTimeout(timer); timer = setTimeout(load, 300); };
    window.addEventListener("ld:storage", sync);
    return () => { active = false; clearTimeout(timer); window.removeEventListener("ld:storage", sync); };
  }, [panel, refresh]);

  const act = async (action: string, id?: string) => {
    if (busy) return;
    const warning: Record<string, string> = {
      purge: en ? "Delete permanently? This cannot be undone." : "彻底删除这条记录？此操作无法撤销。",
      rotate: en ? "Invalidate the old code?" : "重新生成后旧邀请码将立即失效，继续吗？",
      retry: en ? "Resend this notification? If the previous call timed out, this may cause a duplicate alert." : "向当前绑定渠道补发一条通用提醒？若上次请求超时，可能导致重复通知。",
      request: en ? "Request separation? Your partner must confirm." : "发起解除申请？需对方确认后才生效。",
      accept: en ? "Archive this home and start two separate homes? Both accounts will sign out." : "归档当前小屋并为双方各建一个空白小屋？双方都需要重新登录。",
      archive: en ? "Archive this home and start fresh? You will sign out." : "归档当前小屋并新建空白小屋？需要重新登录。",
      join: en ? "Archive this home and join the invited home? You will sign out." : "归档当前小屋并加入邀请码对应的小屋？需要重新登录。",
    };
    if (warning[action] && !(await askConfirm(warning[action]))) return;
    setBusy(true);
    setError("");
    try {
      await store.flushWrites();
      const result = await request<{ logout?: boolean }>("/api/" + panel, {
        method: "POST", body: JSON.stringify(panel === "relationship" ? { action, code, password } : { id, action }),
      });
      setPassword("");
      if (result.logout) {
        const uid = store.myId(), cid = store.coupleId();
        if (uid && cid) await clearOfflineScope(uid, cid);
        window.location.replace("/login");
        return;
      }
      setRefresh(n => n + 1);
      await hydrateFromServer();
    } catch (e) { setError(e instanceof Error ? e.message : "Error"); }
    finally { setBusy(false); }
  };
  const panels = [
    { key: "trash", icon: Trash2, title: en ? "Recently deleted" : "回收站" },
    { key: "deliveries", icon: Bell, title: en ? "Notification history" : "推送记录" },
    { key: "relationship", icon: Heart, title: en ? "Relationship & archives" : "关系管理与归档" },
  ];
  return <GlassCard variant="strong" className="p-5 space-y-3">
    {panels.map(({ key, icon: Icon, title }) => <div key={key}>
      <button disabled={busy} aria-expanded={panel === key} className="flex gap-3 w-full items-center text-sm font-medium"
        onClick={() => { setPanel(panel === key ? "" : key); setError(""); setPassword(""); setCode(""); }}>
        <span className="w-9 h-9 rounded-xl bg-white/50 dark:bg-white/10 grid place-items-center"><Icon size={17} className="text-rose-400" /></span>
        {title}<ChevronDown size={16} className={"ml-auto opacity-60 " + (panel === key ? "rotate-180" : "")} />
      </button>
      {panel === key && <fieldset disabled={busy} className="space-y-2 min-w-0 mt-3">
        <div className="flex justify-end">
          <button className={button} onClick={() => { setError(""); setRefresh(n => n + 1); }}><RotateCcw size={12}/>{en ? "Refresh" : "刷新"}</button>
        </div>
        {error && <p role="alert" className="text-sm text-rose-500">{error}</p>}
        {key === "trash" && <>
          <p className="text-xs opacity-70">{en ? "Recover records within 30 days. Private entries are visible only to their author." : "删除后保留 30 天。私密日记仅作者可见。"}</p>
          {!trash.length && <p className="text-sm opacity-60">{en ? "No deleted entries" : "暂无已删除记录"}</p>}
          {trash.map(item => <div className={row} key={item.id}>
            <div className="flex-1 min-w-[120px]">
              <div className="truncate">{label(item.kind)} · {item.label}</div>
              <p className="text-xs opacity-60">{item.byMe ? (en ? "Me" : "我删除的") : (en ? "Partner" : "TA 删除的")} · {en ? "Expires " : "到期 "}{formatDate(item.expiresAt, true)}</p>
            </div>
            {item.canRestore && <button className={button} onClick={() => act("restore", item.id)}>{en ? "Restore" : "恢复"}</button>}
            {item.canPurge && <button className={button + " text-rose-500"} onClick={() => act("purge", item.id)}>{en ? "Delete forever" : "彻底删除"}</button>}
          </div>)}
        </>}
        {key === "deliveries" && <>
          <p className="text-xs opacity-70">{en ? "Latest 50 alerts. Accepted does not confirm device delivery." : "最近 50 条业务推送。服务接收不代表设备已读。重试仅发送通用提醒。"}</p>
          {!jobs.length && <p className="text-sm opacity-60">{en ? "No alerts yet" : "暂无推送记录"}</p>}
          {jobs.map(job => <div className={row} key={job.id}>
            <div className="flex-1">
              {label(job.type)} · {job.channel} · {label(job.state)}
              <p className="opacity-60 text-xs">{formatDate(job.createdAt, true)} · ×{job.attempts}{job.errorCode ? ` · ${job.errorCode}` : ""}</p>
              {job.state === "deferred" && job.deferredUntil && <p className="text-xs opacity-70">{en ? "Deferred until " : "暂缓至 "}{formatDate(job.deferredUntil, true)}</p>}
              {job.state === "retry" && job.retryAt && <p className="text-xs opacity-70">{en ? "Retry after " : "下次重试时间 "}{formatDate(job.retryAt, true)}</p>}
            </div>
            {["retry", "failed", "uncertain"].includes(job.state) && <button className={button} onClick={() => act("retry", job.id)}>{en ? "Retry" : "补发"}</button>}
          </div>)}
        </>}
        {key === "relationship" && relation && <>
          <p className="text-sm font-medium">{relation.partner?.name ?? (en ? "Solo home" : "当前为单人小屋")}</p>
          <p className="text-xs opacity-75 leading-relaxed">{en ? "Archive before starting a new relationship. Members can download their own view of an archive. Recover deleted entries first." : "解除需双方确认。旧空间会转为只读，双方可各自下载有权查看的内容，新成员无法访问。请先恢复回收站所需记录并保存草稿。"}</p>
          {!relation.partner && !relation.closed && <div className={row}>
            <span className="text-xs">{relation.expires ? (en ? "Valid until " : "邀请码有效至 ") + formatDate(relation.expires, true) : (en ? "Rotate your invite" : "旧邀请码可刷新")}</span>
            <button className={button} onClick={() => act("rotate")}>{en ? "New code · 7 days" : "刷新邀请码 · 7 天"}</button>
          </div>}
          {relation.pending && <div className={row}>
            {relation.pending === "mine" ? (en ? "Waiting for partner" : "等待对方确认") : (en ? "Partner requested separation" : "TA 发起了解除申请")}
            <button className={button} onClick={() => act("cancel")}>{en ? "Cancel" : "取消申请"}</button>
          </div>}
          {relation.pending !== "mine" && <>
            <input className="input-glass text-sm" type="password" autoComplete="current-password" value={password}
              onChange={e => setPassword(e.target.value)} placeholder={en ? "Current password" : "输入当前账号密码确认操作"} />
            {relation.partner ? <button className={button} disabled={!password} onClick={() => act(relation.pending ? "accept" : "request")}>
              {relation.pending ? (en ? "Confirm separation" : "确认解除并归档") : (en ? "Request separation" : "申请解除绑定")}
            </button> : <>
              <button className={button} disabled={!password} onClick={() => act("archive")}>{en ? "Archive and start fresh" : "归档并创建新小屋"}</button>
              <div className="flex gap-2">
                <input className="input-glass text-sm flex-1 min-w-0" value={code} maxLength={6} placeholder={en ? "Invitation code" : "对方的 6 位邀请码"} onChange={e => setCode(e.target.value.toUpperCase())} />
                <button disabled={code.length !== 6 || !password} className={button} onClick={() => act("join")}>{en ? "Join" : "归档并加入"}</button>
              </div>
            </>}
          </>}
          {relation.archives.map(a => <a key={a.coupleId} className={row} href={"/api/backup/zip?archive=" + a.coupleId} download>
            <Archive size={16} /> {en ? "Archive" : "只读归档"} · {formatDate(a.couple.archivedAt)} ↓ ZIP
          </a>)}
        </>}
      </fieldset>}
    </div>)}
  </GlassCard>;
}
