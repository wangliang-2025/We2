"use client";

import { useState, useEffect } from "react";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { store, type Photo, type Diary, type Wish } from "@/lib/storage";
import { Search, X, Image as ImageIcon, BookHeart, ListChecks } from "lucide-react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";

type ResultItem = {
  kind: "photo" | "diary" | "wish";
  id: string;
  title: string;
  subtitle?: string;
  link: string;
  data: Photo | Diary | Wish;
};

export function SearchModal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ResultItem[]>([]);

  useEffect(() => {
    if (!query.trim()) { setResults([]); return; }
    const q = query.toLowerCase();
    const items: ResultItem[] = [];
    store.photos.list().forEach((p) => {
      if ((p.caption || "").toLowerCase().includes(q) || (p.location || "").toLowerCase().includes(q)) {
        items.push({ kind: "photo", id: p.id, title: p.caption || "照片", subtitle: p.location, link: "/album", data: p });
      }
    });
    store.diaries.list().forEach((d) => {
      if (d.title.toLowerCase().includes(q) || d.content.toLowerCase().includes(q)) {
        items.push({ kind: "diary", id: d.id, title: d.title || "日记", subtitle: d.content.slice(0, 50), link: "/diary", data: d });
      }
    });
    store.wishes.list().forEach((w) => {
      if (w.text.toLowerCase().includes(q) || (w.description || "").toLowerCase().includes(q)) {
        items.push({ kind: "wish", id: w.id, title: w.text, subtitle: w.description, link: "/wishlist", data: w });
      }
    });
    setResults(items.slice(0, 20));
  }, [query]);

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-start justify-center pt-20 px-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.95, y: -20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, y: -20 }}
        className="glass-strong glass-highlight rounded-3xl p-5 max-w-lg w-full max-h-[70vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 mb-4">
          <Search size={18} className="opacity-50" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索照片、日记、心愿..."
            className="flex-1 bg-transparent outline-none text-lg font-medium placeholder:opacity-40"
          />
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-white/40"><X size={18} /></button>
        </div>
        <AnimatePresence>
          {results.length === 0 && query && (
            <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-sm opacity-50 text-center py-6">没有找到结果</motion.p>
          )}
        </AnimatePresence>
        <div className="space-y-2">
          {results.map((r) => {
            const Icon = r.kind === "photo" ? ImageIcon : r.kind === "diary" ? BookHeart : ListChecks;
            return (
              <Link
                key={r.kind + "-" + r.id}
                href={r.link}
                onClick={onClose}
                className="flex items-center gap-3 p-3 rounded-2xl glass-light glass-highlight hover:bg-white/50 dark:hover:bg-white/15 transition-colors group"
              >
                <div className="w-9 h-9 rounded-xl glass grid place-items-center flex-shrink-0">
                  <Icon size={16} className="opacity-70" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{r.title}</div>
                  {r.subtitle && <div className="text-[10px] opacity-50 truncate">{r.subtitle}</div>}
                </div>
              </Link>
            );
          })}
        </div>
      </motion.div>
    </motion.div>
  );
}