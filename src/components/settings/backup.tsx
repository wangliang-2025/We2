"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Archive,
  CheckCircle2,
  ChevronDown,
  Download,
  FileArchive,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Upload,
  X,
} from "lucide-react";
import { useI18n } from "@/i18n";
import { useConfirm } from "@/components/confirm-provider";
import { api, request } from "@/lib/api-client";
import type { ModuleKey, RestoreReport } from "@/lib/backup";
import type { BackupEstimate, BackupJobView } from "@/lib/backup-jobs";
import { hydrateFromServer, store } from "@/lib/storage";
import { formatDate } from "@/lib/utils";
import { flushAutosaveFields } from "@/components/ui/autosave-field";
import { getPendingOfflineCounts } from "@/lib/offline-store";
import { GlassCard } from "@/components/ui/glass-card";
import { ModalLayer, ModalPresence } from "@/components/ui/modal-layer";

const MODULE_LABELS: Record<ModuleKey, [string, string]> = {
  diaries: ["日记", "Diaries"],
  drafts: ["草稿", "Drafts"],
  photos: ["照片", "Photos"],
  messages: ["消息", "Messages"],
  bottles: ["漂流瓶", "Bottles"],
  complaints: ["吐槽", "Complaints"],
  anniversaries: ["纪念日", "Anniversaries"],
  wishes: ["心愿", "Wishes"],
  places: ["地点", "Places"],
  moods: ["心情", "Moods"],
};

const MODULE_KEYS = Object.keys(MODULE_LABELS) as ModuleKey[];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}

function triggerDownload(url: string, filename?: string) {
  const a = document.createElement("a");
  a.href = url;
  if (filename) a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function extractPartNumberFromName(name: string): number | null {
  const match = /part-0*(\d+)-of-\d+\.zip$/i.exec(name);
  return match ? Number(match[1]) : null;
}

const btnClass = "btn-glass text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-50";

export function BackupSettings() {
  const { locale } = useI18n();
  const askConfirm = useConfirm();
  const en = locale === "en";
  const [expanded, setExpanded] = useState(false);
  const [estimate, setEstimate] = useState<BackupEstimate | null>(null);
  const [estimateError, setEstimateError] = useState("");
  const [loadingEstimate, setLoadingEstimate] = useState(false);
  const [partSizeMiB, setPartSizeMiB] = useState<50 | 100>(100);
  const [activeJob, setActiveJob] = useState<BackupJobView | null>(null);
  const [pendingParts, setPendingParts] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [statusText, setStatusText] = useState("");
  const [errorText, setErrorText] = useState("");
  const [lastReport, setLastReport] = useState<RestoreReport | null>(null);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [committingUnknown, setCommittingUnknown] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const loadEstimate = useCallback(async () => {
    setLoadingEstimate(true);
    setEstimateError("");
    try {
      const data = await api.backupEstimate();
      setEstimate(data);
      if (data.activeJobs.length && !activeJob) {
        setActiveJob(data.activeJobs[0]);
      }
    } catch (e) {
      setEstimateError(e instanceof Error ? e.message : en ? "Failed to estimate backup size" : "容量估算失败");
    } finally {
      setLoadingEstimate(false);
    }
  }, [activeJob, en]);

  useEffect(() => {
    if (!expanded) return;
    void loadEstimate();
  }, [expanded, refreshTick]); // eslint-disable-line react-hooks/exhaustive-deps

  const ensureSavedBeforeExport = async (): Promise<boolean> => {
    const saved = await flushAutosaveFields();
    if (!saved) {
      setErrorText(
        en
          ? "Some changes could not be saved yet. Retry saving before exporting."
          : "仍有修改未能保存，请先在页面中重试保存后再导出。"
      );
      return false;
    }
    return true;
  };

  const confirmPrivacy = async (multiPart = false) => {
    const pending = await getPendingOfflineCounts(store.myId(), store.coupleId());
    const pendingNote = pending.total
      ? (en
        ? ` Note: ${pending.drafts} unsynced local draft(s) and ${pending.messages} pending message(s) are not included in server backups.`
        : ` 提示：当前本机还有 ${pending.drafts} 份未同步草稿和 ${pending.messages} 条待发消息不会进入服务器备份。`)
      : "";
    const msg = en
      ? `Backups are not encrypted and may contain private chats, diaries, and original photo location metadata.${pendingNote}${
          multiPart ? " Keep the manifest and all ZIP parts in the same folder." : ""
        } Continue?`
      : `备份文件未加密，可能包含私人对话、日记和原图定位信息。签名仅用于校验来源与完整性，无法阻止他人读取已下载的文件。${pendingNote}${
          multiPart ? "请将总清单与全部 ZIP 分卷保存在同一目录。" : ""
        }继续导出吗？`;
    return askConfirm({ message: msg, tone: "default" });
  };

  const exportJson = async () => {
    if (busy) return;
    setErrorText("");
    setStatusText("");
    if (!(await ensureSavedBeforeExport())) return;
    if (!(await confirmPrivacy(false))) return;
    setBusy(true);
    setStatusText(en ? "Exporting JSON…" : "正在导出 JSON…");
    try {
      const data = await api.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      triggerDownload(url, "love-diary-export-" + new Date().toISOString().slice(0, 10) + ".json");
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatusText(en ? "Download initiated (JSON)." : "已发起 JSON 下载。");
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : en ? "Export failed" : "导出失败，请重试");
    } finally {
      setBusy(false);
    }
  };

  const exportSingleZip = async () => {
    if (busy) return;
    setErrorText("");
    setStatusText("");
    if (!(await ensureSavedBeforeExport())) return;
    if (!(await confirmPrivacy(false))) return;
    setStatusText(en ? "Download initiated (ZIP with media)." : "已发起含图片 ZIP 下载，请留意浏览器下载列表。");
    triggerDownload("/api/backup/zip");
  };

  const exportMultiPart = async () => {
    if (busy) return;
    setErrorText("");
    setStatusText("");
    if (!(await ensureSavedBeforeExport())) return;
    if (!(await confirmPrivacy(true))) return;
    setBusy(true);
    setStatusText(en ? "Creating snapshot and packing parts…" : "正在冻结快照并生成分卷备份…");
    try {
      const job = await api.createBackupExportJob(partSizeMiB);
      setActiveJob(job);
      setStatusText(
        en
          ? `Ready: download the manifest and all ${job.totalParts} ZIP parts.`
          : `已生成完成，请保存清单与全部 ${job.totalParts} 个 ZIP 分卷。`
      );
      setRefreshTick(n => n + 1);
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : en ? "Failed to create backup" : "生成分卷备份失败");
    } finally {
      setBusy(false);
    }
  };

  const uploadPartsForJob = async (job: BackupJobView, files: File[]) => {
    let current = job;
    const errors: string[] = [];
    for (const file of files) {
      let partNumber = extractPartNumberFromName(file.name);
      if (!partNumber) {
        const matchByName = current.parts.find(p => p.filename === file.name);
        if (matchByName) partNumber = matchByName.partNumber;
      }
      if (!partNumber) {
        const missing = current.parts.find(p => p.status !== "verified");
        if (missing) partNumber = missing.partNumber;
      }
      if (!partNumber) {
        errors.push(
          en
            ? `Could not determine part number for ${file.name}.`
            : `无法识别「${file.name}」的卷号，请保留原文件名或按卷号单独上传。`
        );
        continue;
      }
      setStatusText(
        en
          ? `Uploading and verifying part ${partNumber} / ${current.totalParts}…`
          : `正在上传并校验第 ${partNumber} / ${current.totalParts} 卷…`
      );
      try {
        const updated = await api.uploadBackupPart(current.id, partNumber, file);
        current = updated;
        setActiveJob(updated);
      } catch (e) {
        errors.push(e instanceof Error ? e.message : `${file.name} 上传失败`);
      }
    }
    if (errors.length) {
      setErrorText(errors.join("；"));
    } else if (current.stage === "preview") {
      setStatusText(en ? "All parts verified. Review preview to restore." : "全部分卷已校验通过，请核对预览后确认恢复。");
      setShowPreviewModal(true);
    } else {
      const missing = current.missingParts.join(", ");
      setStatusText(
        en
          ? `Verified ${current.completedParts} / ${current.totalParts} parts. Missing: ${missing}`
          : `已验证 ${current.completedParts} / ${current.totalParts} 卷，还缺第 ${missing} 卷。`
      );
    }
    setPendingParts([]);
  };

  const handleImportFiles = async (fileList: FileList | null) => {
    if (!fileList || !fileList.length || busy) return;
    const files = Array.from(fileList);
    setErrorText("");
    setStatusText("");

    const manifestFile = files.find(
      f => f.name.toLowerCase().endsWith("-manifest.json") || f.name.toLowerCase() === "manifest.json"
    );
    const jsonFile = !manifestFile ? files.find(f => f.name.toLowerCase().endsWith(".json")) : undefined;
    const zipFiles = files.filter(f => f.name.toLowerCase().endsWith(".zip"));

    // 情况 1：选择了 V2 清单（可同时携带部分或全部 ZIP，支持乱序）
    if (manifestFile || (jsonFile && zipFiles.length > 0)) {
      const chosenJson = manifestFile ?? jsonFile!;
      setBusy(true);
      try {
        await flushAutosaveFields();
        const parsed = JSON.parse(await chosenJson.text()) as { formatVersion?: number };
        if (parsed.formatVersion !== 2) {
          throw new Error(en ? "This JSON is not a multi-part manifest." : "该 JSON 不是分卷总清单，请单独导入。");
        }
        const job = await api.createBackupImportJob(parsed);
        setActiveJob(job);
        if (zipFiles.length) {
          await uploadPartsForJob(job, zipFiles);
        } else {
          setStatusText(
            en
              ? `Manifest accepted. Upload ${job.totalParts} ZIP parts (${job.missingParts.join(", ")}).`
              : `已识别清单，请继续选择第 ${job.missingParts.join("、")} 卷 ZIP 文件。`
          );
        }
      } catch (e) {
        setErrorText(e instanceof Error ? e.message : en ? "Import failed" : "导入失败，请检查文件");
      } finally {
        setBusy(false);
      }
      return;
    }

    // 情况 2：已有进行中的分卷导入任务，本次补传 ZIP 卷
    if (activeJob && activeJob.kind === "import" && ["uploading", "preview"].includes(activeJob.stage) && zipFiles.length > 0) {
      setBusy(true);
      try {
        await uploadPartsForJob(activeJob, zipFiles);
      } finally {
        setBusy(false);
      }
      return;
    }

    // 情况 3：单文件旧版兼容（V1 JSON 或 V1 单卷 ZIP）
    const single = files[0];
    const isZip = single.name.toLowerCase().endsWith(".zip");
    if (isZip && single.size > 128 * 1024 * 1024) {
      setErrorText(
        en
          ? "Single ZIP exceeds the 128 MiB web limit. Use multi-part export or server snapshot restore."
          : "单个 ZIP 超过网页导入上限（128 MiB）。请使用分卷备份或在服务器通过整站快照恢复。"
      );
      return;
    }
    if (
      !(await askConfirm({
        message: en
          ? "Append missing personal and shared records from this account? Existing data stays unchanged."
          : "仅追加当前小屋缺失的个人记录及共同心愿、地点和纪念日。ZIP 可恢复本人照片与关联草稿。已有数据不会被覆盖。继续吗？",
        tone: "default",
      }))
    ) {
      return;
    }
    setBusy(true);
    setStatusText(isZip ? (en ? "Uploading & restoring ZIP…" : "正在上传并校验 ZIP…") : (en ? "Restoring JSON…" : "正在恢复 JSON…"));
    try {
      await flushAutosaveFields();
      const report = isZip
        ? await request<RestoreReport>("/api/backup/zip", {
            method: "POST",
            body: single,
            signal: AbortSignal.timeout(120000),
          })
        : await api.importData(await single.text());
      setLastReport(report);
      setShowReportModal(true);
      setStatusText(
        en ? `Restored ${report.restored} records.` : `已追加 ${report.restored} 条记录。`
      );
      await hydrateFromServer();
      setRefreshTick(n => n + 1);
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : en ? "Import failed" : "导入失败");
    } finally {
      setBusy(false);
    }
  };

  const commitJob = async () => {
    if (!activeJob || busy || committingUnknown) return;
    setBusy(true);
    setErrorText("");
    setStatusText(en ? "Writing records and media…" : "正在写入记录与媒体文件…");
    try {
      const { report, job } = await api.commitBackupJob(activeJob.id, activeJob.preview?.previewHash);
      setActiveJob(job);
      setLastReport(report);
      setShowPreviewModal(false);
      setShowReportModal(true);
      setStatusText(en ? `Done: added ${report.restored} records.` : `恢复完成：新增 ${report.restored} 条记录。`);
      await hydrateFromServer();
      setRefreshTick(n => n + 1);
    } catch (e) {
      const msg = e instanceof Error ? e.message : en ? "Commit failed" : "提交失败";
      if (/timeout|network|fetch/i.test(msg)) {
        setCommittingUnknown(true);
        setStatusText(en ? "Checking previous restore result…" : "正在确认上次恢复结果，请稍候…");
        setErrorText(en ? "Connection interrupted. Query status before retrying." : "请求中断，请先点击「查询状态」确认结果，避免重复提交。");
      } else {
        setErrorText(msg);
        try {
          const latest = await api.getBackupJob(activeJob.id);
          setActiveJob(latest);
        } catch {}
      }
    } finally {
      setBusy(false);
    }
  };

  const checkJobStatus = async () => {
    if (!activeJob || busy) return;
    setBusy(true);
    setErrorText("");
    try {
      const latest = await api.getBackupJob(activeJob.id);
      setActiveJob(latest);
      setCommittingUnknown(latest.stage === "committing");
      if (latest.stage === "done" && latest.result) {
        setLastReport(latest.result);
        setShowPreviewModal(false);
        setShowReportModal(true);
        setStatusText(en ? "Previous restore completed." : "上次恢复已确认完成。");
        await hydrateFromServer();
      } else if (latest.stage === "committing") {
        setStatusText(en ? "Still committing, please check again in a moment." : "正在确认上次恢复结果，请稍后再试。");
      }
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : "查询失败");
    } finally {
      setBusy(false);
    }
  };

  const cancelJob = async () => {
    if (!activeJob || busy) return;
    if (!(await askConfirm(en ? "Cancel this backup job and remove temporary files?" : "取消当前备份任务并清理暂存文件？"))) return;
    setBusy(true);
    setErrorText("");
    try {
      await api.cancelBackupJob(activeJob.id);
      setActiveJob(null);
      setShowPreviewModal(false);
      setCommittingUnknown(false);
      setStatusText(en ? "Job cancelled." : "任务已取消并清理暂存。");
      setRefreshTick(n => n + 1);
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : "取消失败");
    } finally {
      setBusy(false);
    }
  };

  const uploadSingleMissingPart = async (partNumber: number, file?: File) => {
    if (!activeJob || !file || busy) return;
    setBusy(true);
    setErrorText("");
    try {
      const updated = await api.uploadBackupPart(activeJob.id, partNumber, file);
      setActiveJob(updated);
      if (updated.stage === "preview") {
        setStatusText(en ? "All parts verified." : "全部分卷已校验通过，请核对预览后确认恢复。");
        setShowPreviewModal(true);
      } else {
        setStatusText(
          updated.partReused
            ? (en ? `Part ${partNumber} already verified.` : `第 ${partNumber} 卷内容一致，已复用校验结果。`)
            : (en ? `Verified part ${partNumber}.` : `第 ${partNumber} 卷校验通过。`)
        );
      }
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : "上传失败");
    } finally {
      setBusy(false);
    }
  };

  const progressPct =
    activeJob && activeJob.totalParts > 0
      ? Math.round((activeJob.completedParts / activeJob.totalParts) * 100)
      : 0;

  return (
    <GlassCard variant="strong" className="p-5 space-y-3">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(v => !v)}
        className="flex gap-3 w-full items-center text-sm font-medium"
      >
        <span className="w-9 h-9 rounded-xl bg-white/50 dark:bg-white/10 grid place-items-center">
          <Archive size={17} className="text-sky-500" />
        </span>
        <span className="text-left">
          <span className="block font-semibold">{en ? "Personal backup & restore" : "个人备份与恢复"}</span>
          <span className="block text-xs opacity-60 font-normal">
            {en ? "JSON, single ZIP, or multi-part ZIP" : "容量估算 · JSON / 单卷 ZIP / 分卷备份与补传"}
          </span>
        </span>
        <ChevronDown size={16} className={"ml-auto opacity-60 transition-transform " + (expanded ? "rotate-180" : "")} />
      </button>

      {expanded && (
        <div className="space-y-3 pt-1">
          {/* 容量统计 */}
          <div className="glass-light rounded-2xl p-3 text-xs space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="font-medium opacity-80">{en ? "Backup estimate" : "当前可见数据估算"}</span>
              <button
                type="button"
                disabled={loadingEstimate}
                onClick={() => setRefreshTick(n => n + 1)}
                className="ml-auto inline-flex items-center gap-1 opacity-70 hover:opacity-100"
              >
                <RotateCcw size={12} className={loadingEstimate ? "animate-spin" : ""} />
                {en ? "Refresh" : "刷新"}
              </button>
            </div>
            {estimateError && <p className="text-rose-500">{estimateError}</p>}
            {estimate && (
              <>
                <p className="opacity-80 leading-relaxed">
                  {en
                    ? `Photos ${estimate.counts.photos}, diaries ${estimate.counts.diaries}, messages ${estimate.counts.messages}, drafts ${estimate.counts.drafts}.`
                    : `可见照片 ${estimate.counts.photos} 张、日记 ${estimate.counts.diaries} 篇、消息 ${estimate.counts.messages} 条、草稿 ${estimate.counts.drafts} 份。`}
                </p>
                <p className="opacity-70 leading-relaxed">
                  {en
                    ? `Media (deduped): ${formatBytes(estimate.media.totalBytes)} · Main ${estimate.media.main.count}, Thumb ${estimate.media.thumb.count}, Originals ${estimate.media.original.count}${
                        estimate.media.missing ? `, Missing ${estimate.media.missing}` : ""
                      }`
                    : `去重媒体约 ${formatBytes(estimate.media.totalBytes)}（主图 ${estimate.media.main.count} / 缩略图 ${estimate.media.thumb.count} / 本人原图 ${estimate.media.original.count}${
                        estimate.media.missing ? ` / 缺失 ${estimate.media.missing}` : ""
                      }）`}
                </p>
                <p className="opacity-70">
                  {en
                    ? `Total ~${formatBytes(estimate.totalEstimatedBytes)} · est. ${estimate.estimatedParts100} part(s) @100 MiB or ${estimate.estimatedParts50} @50 MiB`
                    : `总体积约 ${formatBytes(estimate.totalEstimatedBytes)} · 预计 ${estimate.estimatedParts100} 卷（100 MiB）或 ${estimate.estimatedParts50} 卷（50 MiB）`}
                </p>
                {estimate.lastExportedAt && (
                  <p className="opacity-60">
                    {en ? "Last multi-part export: " : "最近分卷导出："}
                    {formatDate(estimate.lastExportedAt, true)}
                  </p>
                )}
              </>
            )}
          </div>

          <p className="text-xs opacity-65 flex items-start gap-1.5 leading-relaxed">
            <ShieldAlert size={14} className="shrink-0 mt-0.5 text-amber-500" />
            <span>
              {en
                ? "Exports are unencrypted and include only records visible to you. Originals are included only for photos you chose to keep."
                : "导出文件未加密，仅含你可见的记录及本人保留的原图；不含对方私密日记、未解锁胶囊正文与账号密钥。"}
            </span>
          </p>

          {/* 操作按钮 */}
          <div className="grid sm:grid-cols-2 gap-2">
            <button type="button" disabled={busy} onClick={exportJson} className={btnClass + " py-2.5"}>
              <Download size={14} /> {en ? "Export JSON" : "导出 JSON"}
            </button>
            <button type="button" disabled={busy} onClick={exportSingleZip} className={btnClass + " py-2.5"}>
              <FileArchive size={14} /> {en ? "Download single ZIP" : "下载单卷 ZIP"}
            </button>
          </div>

          <div className="glass-light rounded-2xl p-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium">{en ? "Multi-part export" : "分卷导出（大相册推荐）"}</span>
              <select
                value={partSizeMiB}
                onChange={e => setPartSizeMiB(Number(e.target.value) === 50 ? 50 : 100)}
                className="input-glass text-xs py-1 px-2 w-auto ml-auto"
                disabled={busy}
              >
                <option value={100}>{en ? "100 MiB / part" : "每卷 100 MiB"}</option>
                <option value={50}>{en ? "50 MiB / part" : "每卷 50 MiB"}</option>
              </select>
            </div>
            <button type="button" disabled={busy} onClick={exportMultiPart} className={btnClass + " w-full py-2"}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Archive size={14} />}
              {en ? "Generate multi-part backup" : "生成分卷备份"}
            </button>
          </div>

          <label className="btn-glass text-xs flex items-center justify-center gap-2 py-2.5 w-full cursor-pointer">
            <Upload size={14} />
            {en ? "Import JSON / ZIP / manifest + parts" : "导入 JSON / ZIP / 清单与分卷"}
            <input
              type="file"
              hidden
              multiple
              accept=".json,.zip,application/json,application/zip"
              disabled={busy}
              onChange={e => {
                void handleImportFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
          {pendingParts.length > 0 && (
            <p className="text-xs opacity-70">{pendingParts.length} pending</p>
          )}

          {statusText && (
            <p role="status" className="text-xs text-emerald-700 dark:text-emerald-300 leading-relaxed break-words">
              {statusText}
            </p>
          )}
          {errorText && (
            <p role="alert" className="text-xs text-rose-600 dark:text-rose-300 leading-relaxed break-words">
              {errorText}
            </p>
          )}

          {/* 进行中的分卷任务 */}
          {activeJob && !["done", "cancelled", "expired"].includes(activeJob.stage) && (
            <div className="glass-light rounded-2xl p-3 space-y-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold">
                  {activeJob.kind === "export"
                    ? (en ? `Export batch ${activeJob.batchId}` : `导出批次 ${activeJob.batchId}`)
                    : (en ? `Import batch ${activeJob.batchId}` : `恢复批次 ${activeJob.batchId}`)}
                </span>
                <span className="ml-auto opacity-70">
                  {activeJob.completedParts} / {activeJob.totalParts} ({progressPct}%)
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-white/40 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-rose-300 to-sky-300 transition-all"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="opacity-65">
                {en ? "Expires: " : "任务有效期至："}
                {formatDate(activeJob.expiresAt, true)}
              </p>

              {activeJob.kind === "export" && activeJob.stage === "ready" && (
                <div className="space-y-1.5 pt-1">
                  <button
                    type="button"
                    className={btnClass + " w-full"}
                    onClick={() => triggerDownload(`/api/backup/jobs/${activeJob.id}/files/manifest`, activeJob.manifestFilename ?? undefined)}
                  >
                    <Download size={12} /> {activeJob.manifestFilename ?? (en ? "Download manifest" : "下载总清单")}
                  </button>
                  {activeJob.parts.map(p => (
                    <button
                      key={p.partNumber}
                      type="button"
                      className={btnClass + " w-full justify-between text-left break-all"}
                      onClick={() => triggerDownload(`/api/backup/jobs/${activeJob.id}/files/part-${p.partNumber}`, p.filename)}
                    >
                      <span className="truncate">{p.filename}</span>
                      <span className="shrink-0 opacity-70">{formatBytes(p.compressedBytes)}</span>
                    </button>
                  ))}
                </div>
              )}

              {activeJob.kind === "import" && (
                <div className="space-y-1.5 pt-1">
                  {activeJob.parts.map(p => (
                    <div key={p.partNumber} className="flex flex-wrap items-center gap-2 py-1 border-t border-white/20">
                      <span className="flex-1 min-w-[120px] break-all">
                        #{p.partNumber} · {p.filename}
                      </span>
                      {p.status === "verified" ? (
                        <span className="text-emerald-600 dark:text-emerald-300 inline-flex items-center gap-1">
                          <CheckCircle2 size={12} /> {en ? "Verified" : "已校验"}
                        </span>
                      ) : (
                        <label className={btnClass + " cursor-pointer py-1"}>
                          <Upload size={11} /> {en ? "Upload" : "补传此卷"}
                          <input
                            type="file"
                            hidden
                            accept=".zip,application/zip"
                            disabled={busy}
                            onChange={e => {
                              void uploadSingleMissingPart(p.partNumber, e.target.files?.[0]);
                              e.target.value = "";
                            }}
                          />
                        </label>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                {activeJob.kind === "import" && activeJob.stage === "preview" && !committingUnknown && (
                  <button type="button" className="btn-macaron text-xs" onClick={() => setShowPreviewModal(true)}>
                    {en ? "Review & restore" : "查看预览并确认恢复"}
                  </button>
                )}
                {(committingUnknown || activeJob.stage === "committing") && (
                  <button type="button" className={btnClass} disabled={busy} onClick={checkJobStatus}>
                    {en ? "Check status" : "查询状态"}
                  </button>
                )}
                {activeJob.stage !== "committing" && (
                  <button type="button" className={btnClass + " text-rose-500 ml-auto"} disabled={busy} onClick={cancelJob}>
                    {en ? "Cancel job" : "取消任务"}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <ModalPresence>
        {showPreviewModal && activeJob?.preview && (
          <ModalLayer
            className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
            busy={busy}
            onClose={() => setShowPreviewModal(false)}
          >
            <div className="glass glass-highlight rounded-3xl p-5 w-full max-w-md space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <h3 className="font-bold">{en ? "Restore preview" : "恢复预览"}</h3>
                <button type="button" onClick={() => setShowPreviewModal(false)} aria-label="close">
                  <X size={16} />
                </button>
              </div>
              <ReportSummary report={activeJob.preview} en={en} />
              <div className="flex gap-2 justify-end pt-2">
                <button type="button" className={btnClass} disabled={busy} onClick={() => setShowPreviewModal(false)}>
                  {en ? "Cancel" : "稍后"}
                </button>
                <button
                  type="button"
                  disabled={busy || committingUnknown}
                  className="btn-macaron text-xs inline-flex items-center gap-1"
                  onClick={commitJob}
                >
                  {busy && <Loader2 size={13} className="animate-spin" />}
                  {en ? "Confirm restore" : "确认恢复"}
                </button>
              </div>
            </div>
          </ModalLayer>
        )}

        {showReportModal && lastReport && (
          <ModalLayer
            className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"
            onClose={() => setShowReportModal(false)}
          >
            <div className="glass glass-highlight rounded-3xl p-5 w-full max-w-md space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <h3 className="font-bold">{en ? "Restore summary" : "恢复结果"}</h3>
                <button type="button" onClick={() => setShowReportModal(false)} aria-label="close">
                  <X size={16} />
                </button>
              </div>
              <ReportSummary report={lastReport} en={en} />
              <div className="flex justify-end pt-2">
                <button type="button" className="btn-macaron text-xs" onClick={() => setShowReportModal(false)}>
                  {en ? "Done" : "完成"}
                </button>
              </div>
            </div>
          </ModalLayer>
        )}
      </ModalPresence>
    </GlassCard>
  );
}

function ReportSummary({ report, en }: { report: RestoreReport; en: boolean }) {
  return (
    <div className="space-y-2 text-xs">
      <p className="text-sm font-medium">
        {en
          ? `Records to add / added: ${report.restored}`
          : `新增记录合计：${report.restored} 条`}
      </p>
      <p className="opacity-75">
        {en
          ? `Media: restored ${report.media.restored} (originals ${report.media.originalsRestored}), reused ${report.media.reused}, conflicted ${report.media.conflicted}, missing ${report.media.missing}`
          : `媒体文件：新增 ${report.media.restored}（含本人原图 ${report.media.originalsRestored}）、复用 ${report.media.reused}、冲突保护 ${report.media.conflicted}、缺失 ${report.media.missing}`}
      </p>
      <div className="max-h-52 overflow-y-auto space-y-1 border-t border-white/20 pt-2">
        {MODULE_KEYS.map(key => {
          const stat = report.modules[key];
          if (!stat || stat.added + stat.existing + stat.pendingMedia + stat.skippedPermission + stat.failed === 0) {
            return null;
          }
          return (
            <div key={key} className="flex flex-wrap gap-x-2 justify-between py-0.5 border-b border-white/10">
              <span className="font-medium">{MODULE_LABELS[key][en ? 1 : 0]}</span>
              <span className="opacity-75">
                {en
                  ? `+${stat.added} · exist ${stat.existing}${stat.pendingMedia ? ` · wait media ${stat.pendingMedia}` : ""}${
                      stat.skippedPermission ? ` · skip ${stat.skippedPermission}` : ""
                    }`
                  : `新增 ${stat.added} · 已有 ${stat.existing}${stat.pendingMedia ? ` · 待补图 ${stat.pendingMedia}` : ""}${
                      stat.skippedPermission ? ` · 无权/锁定 ${stat.skippedPermission}` : ""
                    }`}
              </span>
            </div>
          );
        })}
      </div>
      {report.reasons.length > 0 && (
        <ul className="list-disc pl-4 space-y-1 opacity-80 leading-relaxed pt-1">
          {report.reasons.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
