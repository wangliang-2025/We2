"use client";

import { Children, cloneElement, isValidElement, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useIsPresent } from "framer-motion";

// 关闭后立即重开时，让新表单拥有独立状态，不复用正在淡出的草稿。
export function ModalPresence({ children }: { children: ReactNode }) {
  const [session, setSession] = useState(0);
  const items = Children.toArray(children).filter(isValidElement);
  const open = items.length > 0;
  useLayoutEffect(() => {
    if (!open) setSession(n => n + 1);
  }, [open]);
  return <AnimatePresence>
    {items.map(item => cloneElement(item, { key: session + "/" + item.key }))}
  </AnimatePresence>;
}

let openCount = 0;
let previousOverflow = "";

// 放到 body 下，避免页面入场动画、玻璃卡片成为 fixed 弹窗的定位容器。
export function ModalLayer({ children, className, onClose, busy = false }: {
  children: ReactNode;
  className: string;
  onClose?: () => void;
  busy?: boolean;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const present = useIsPresent();
  useLayoutEffect(() => {
    const node = layer.current!;
    node.inert = !present;
    if (!present) return;
    const previous = document.activeElement;
    if (openCount++ === 0) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    if (!node.contains(previous)) {
      const target = node.querySelector<HTMLElement>("[data-initial-focus]") ?? node;
      target.focus({ preventScroll: true });
    }
    const onWindowKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing && !busy) {
        onClose?.();
      }
    };
    window.addEventListener("keydown", onWindowKey);
    return () => {
      window.removeEventListener("keydown", onWindowKey);
      if (--openCount === 0) {
        document.body.style.overflow = previousOverflow;
        if (previous instanceof HTMLElement && previous.isConnected && node.contains(document.activeElement)) {
          previous.focus({ preventScroll: true });
        }
      }
    };
  }, [present, busy, onClose]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <motion.div
      ref={layer} role="dialog" aria-modal={present} aria-hidden={!present} aria-busy={busy} tabIndex={-1}
      style={{ pointerEvents: present ? "auto" : "none" }}
      className={className + " outline-none [&>div]:max-h-[90dvh] [&>div]:overflow-y-auto [&>div]:overscroll-contain"}
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      onClick={e => {
        if (present && !busy && e.target === e.currentTarget) onClose?.();
      }}
      onKeyDown={e => {
        if (!present || e.nativeEvent.isComposing) return;
        if (e.key === "Escape" && !busy) onClose?.();
        if (e.key !== "Tab") return;
        const controls = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(
          "a[href],button:enabled,input:enabled,textarea:enabled,select:enabled,[tabindex='0']"
        )).filter(el => el.getClientRects().length > 0);
        const first = controls[0], last = controls.at(-1);
        if (e.target === e.currentTarget || (e.target as HTMLElement).tabIndex < 0 || e.target === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first)?.focus();
        }
      }}
    >{children}</motion.div>,
    document.body
  );
}
