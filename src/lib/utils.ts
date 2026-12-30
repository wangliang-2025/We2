import { daysBetween, isDateOnly, localDate } from "./calendar";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function pad(n: number, len = 2) {
  return String(n).padStart(len, "0");
}

export type Duration = {
  years: number;
  months: number;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalDays: number;
  totalHours: number;
  totalMinutes: number;
  totalSeconds: number;
};

export function getDuration(from: Date, to: Date = new Date()): Duration {
  const diffMs = Math.max(0, to.getTime() - from.getTime());
  const totalSeconds = Math.floor(diffMs / 1000);
  const totalMinutes = Math.floor(totalSeconds / 60);
  const totalHours = Math.floor(totalMinutes / 60);
  const totalDays = Math.max(0, daysBetween(to, from));

  const end = to < from ? from : to;
  let span = (end.getFullYear() - from.getFullYear()) * 12 + end.getMonth() - from.getMonth();
  const anchor = (months: number) => {
    const d = new Date(from);
    d.setDate(1);
    d.setMonth(d.getMonth() + months);
    d.setDate(Math.min(from.getDate(), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    return d;
  };
  if (anchor(span) > end) span--;
  const years = Math.floor(span / 12);
  const months = span % 12;
  const days = daysBetween(end, anchor(span));

  return {
    years: Math.max(0, years),
    months: Math.max(0, months),
    days: Math.max(0, days),
    hours: from.getHours() === 0 && from.getMinutes() === 0 && from.getSeconds() === 0 ? end.getHours() : totalHours % 24,
    minutes: totalMinutes % 60,
    seconds: totalSeconds % 60,
    totalDays,
    totalHours,
    totalMinutes,
    totalSeconds,
  };
}

export function formatDate(d: Date | string, withTime = false) {
  const date = typeof d === "string" ? (isDateOnly(d) ? localDate(d) : new Date(d)) : d;
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  if (!withTime) return `${y}-${m}-${day}`;
  return `${y}-${m}-${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function daysUntil(targetMonth: number, targetDay: number): number {
  const now = new Date();
  let target = new Date(now.getFullYear(), targetMonth - 1, targetDay);
  if (target.getTime() < now.setHours(0, 0, 0, 0)) {
    target = new Date(now.getFullYear() + 1, targetMonth - 1, targetDay);
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function uid() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}
