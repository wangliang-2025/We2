"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n";
import { store } from "@/lib/storage";

const activeFlushers = new Set<() => Promise<boolean>>();

// 统一导出前保存流程：先等待所有已挂载的自动保存字段完成提交，再清空写入队列。
export async function flushAutosaveFields(): Promise<boolean> {
  const results = await Promise.all(Array.from(activeFlushers, fn => fn()));
  await store.flushWrites();
  return results.every(Boolean);
}

type Props = {
  value: string;
  onSave: (value: string) => Promise<boolean>;
  className?: string;
  placeholder?: string;
  type?: "text" | "date" | "textarea";
  maxLength?: number;
};

// 编辑草稿独立于轮询快照。新输入会取代尚未发出的请求，旧回包不能清掉新草稿。
export function AutosaveField({ value, onSave, type = "text", ...props }: Props) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const pending = useRef<(() => Promise<boolean>) | null>(null);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const draftRef = useRef<string | null>(null);
  const failedRef = useRef(false);
  const version = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const composing = useRef(false);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  const setDraftState = (next: string | null) => {
    draftRef.current = next;
    setDraft(next);
  };

  const setFailedState = (next: boolean) => {
    failedRef.current = next;
    setFailed(next);
  };

  const runSave = useCallback((text: string, current: number) => {
    const task = (async () => {
      const ok = await onSaveRef.current(text).catch(() => false);
      if (current === version.current) {
        if (ok) {
          setDraftState(null);
          setFailedState(false);
        } else {
          setFailedState(true);
        }
      }
      return ok;
    })();
    inFlight.current = task;
    void task.finally(() => {
      if (inFlight.current === task) inFlight.current = null;
    });
    return task;
  }, []);

  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current);
    const send = pending.current;
    pending.current = null;
    if (send) return send();
    if (inFlight.current) return inFlight.current;
    if (failedRef.current && draftRef.current !== null) {
      const current = ++version.current;
      setFailedState(false);
      return runSave(draftRef.current, current);
    }
    return Promise.resolve(true);
  }, [runSave]);

  useEffect(() => {
    activeFlushers.add(flush);
    const hide = () => {
      if (document.hidden) void flush();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      activeFlushers.delete(flush);
      document.removeEventListener("visibilitychange", hide);
      void flush();
    };
  }, [flush]);

  const change = (text: string) => {
    const current = ++version.current;
    setDraftState(text);
    setFailedState(false);
    clearTimeout(timer.current);
    pending.current = () => runSave(text, current);
    if (!composing.current) timer.current = setTimeout(() => void flush(), 450);
  };

  const input = {
    ...props,
    value: draft ?? value,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(e.target.value),
    onCompositionStart: () => {
      composing.current = true;
      clearTimeout(timer.current);
    },
    onCompositionEnd: (e: React.CompositionEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      composing.current = false;
      change(e.currentTarget.value);
    },
    onBlur: () => void flush(),
  };
  return (
    <>
      {type === "textarea" ? <textarea {...input} /> : <input type={type} {...input} />}
      {failed && (
        <button
          type="button"
          className="text-xs text-rose-500 mt-1"
          onClick={() => {
            if (draftRef.current !== null) {
              change(draftRef.current);
              void flush();
            }
          }}
        >
          {t("common.retrySave")}
        </button>
      )}
    </>
  );
}
