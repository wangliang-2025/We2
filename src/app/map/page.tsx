"use client";

import { ModalLayer, ModalPresence } from "@/components/ui/modal-layer";

import { useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { useUndoToast } from "@/components/toast-provider";
import { useConfirm } from "@/components/confirm-provider";
import { store, type Place } from "@/lib/storage";
import {
  MapPinned,
  Plus,
  Pencil,
  Trash2,
  X,
  MapPin,
  Heart,
  Plane,
  Search,
  CheckCircle2,
  Navigation,
} from "lucide-react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { MapView, type MapViewHandle } from "@/components/map-view";
import {
  haversineKm,
  searchPresetPlaces,
  type GeoSuggestion,
} from "@/lib/geo/places-presets";

const placeEmojis = ["📍", "🏔️", "🏖️", "🏛️", "🌃", "🎡", "🌸", "🍜", "☕", "🏰", "✈️", "🚂", "❄️", "🌌"];

export default function MapPage() {
  const { t } = useI18n();
  const undoToast = useUndoToast();
  const askConfirm = useConfirm();
  const mapRef = useRef<MapViewHandle>(null);

  const [places, setPlaces] = useState<Place[]>([]);
  const [pinning, setPinning] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Place | null | undefined>();
  const [tab, setTab] = useState<"visited" | "wishlist">("visited");

  useEffect(() => {
    const refresh = () => setPlaces(store.places.list());
    refresh();
    window.addEventListener("ld:storage", refresh);
    return () => window.removeEventListener("ld:storage", refresh);
  }, []);

  const visited = useMemo(() => places.filter((p) => p.type === "visited"), [places]);
  const wish = useMemo(() => places.filter((p) => p.type === "wishlist"), [places]);
  const filtered = tab === "visited" ? visited : wish;

  // Total chronological journey distance across pinned visited places
  const totalDistanceKm = useMemo(() => {
    const pinnedVisited = visited
      .filter(
        (p): p is Place & { latitude: number; longitude: number } =>
          p.latitude != null && p.longitude != null
      )
      .sort((a, b) => (a.visitDate || "9999").localeCompare(b.visitDate || "9999"));
    let sum = 0;
    for (let i = 0; i < pinnedVisited.length - 1; i++) {
      sum += haversineKm(
        { lat: pinnedVisited[i].latitude, lng: pinnedVisited[i].longitude },
        { lat: pinnedVisited[i + 1].latitude, lng: pinnedVisited[i + 1].longitude }
      );
    }
    return Math.round(sum);
  }, [visited]);

  const pinningPlace = pinning ? places.find((p) => p.id === pinning) ?? null : null;

  const focusPlaceOnMap = (p: Place) => {
    setSelectedId(p.id);
    if (p.latitude != null && p.longitude != null) {
      mapRef.current?.focusPlace(p);
      document.getElementById("place-map")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  };

  return (
    <div className="space-y-5 animate-fade-up">
      <PageHeader
        title={t("map.title")}
        subtitle={t("map.subtitle")}
        icon={<MapPinned className="text-emerald-500" size={24} />}
        actions={
          <button onClick={() => setDraft(null)} className="btn-macaron text-sm flex items-center gap-1.5">
            <Plus size={16} /> {t("map.add")}
          </button>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <GlassCard variant="strong" className="p-4 sm:p-5 bg-gradient-to-br from-emerald-100/60 to-mint-100/60 dark:from-emerald-900/30 dark:to-mint-900/30">
          <div className="flex items-center gap-2 text-xs sm:text-sm opacity-80 mb-1">
            <MapPin size={15} className="text-emerald-500" />
            {t("map.visited")}
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-gradient-warm tabular-nums">{visited.length}</div>
          <div className="text-[11px] sm:text-xs opacity-60 mt-0.5">{t("map.visitedCount", { n: visited.length })}</div>
        </GlassCard>
        <GlassCard variant="strong" className="p-4 sm:p-5 bg-gradient-to-br from-pink-100/60 to-rose-100/60 dark:from-pink-900/30 dark:to-rose-900/30">
          <div className="flex items-center gap-2 text-xs sm:text-sm opacity-80 mb-1">
            <Heart size={15} className="text-rose-500" />
            {t("map.wishlist")}
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-gradient-warm tabular-nums">{wish.length}</div>
          <div className="text-[11px] sm:text-xs opacity-60 mt-0.5">{t("map.wishCount", { n: wish.length })}</div>
        </GlassCard>
        <GlassCard
          variant="strong"
          className="col-span-2 sm:col-span-1 p-4 sm:p-5 bg-gradient-to-br from-sky-100/60 to-violet-100/60 dark:from-sky-900/30 dark:to-violet-900/30"
        >
          <div className="flex items-center gap-2 text-xs sm:text-sm opacity-80 mb-1">
            <Plane size={15} className="text-sky-500 dark:text-sky-400" />
            {t("map.distanceTitle")}
          </div>
          <div className="text-2xl sm:text-3xl font-bold text-gradient tabular-nums">
            {totalDistanceKm.toLocaleString()}
            <span className="text-sm font-semibold ml-1 opacity-75">km</span>
          </div>
          <div className="text-[11px] sm:text-xs opacity-60 mt-0.5">
            {totalDistanceKm > 0 ? t("map.distanceDesc") : t("map.distanceEmpty")}
          </div>
        </GlassCard>
      </div>

      <div id="place-map" className="scroll-mt-6">
        <MapView
          ref={mapRef}
          places={places}
          pinningPlace={pinningPlace}
          selectedId={selectedId}
          onSelectChange={(p) => setSelectedId(p?.id ?? null)}
          onCancelPin={() => setPinning(null)}
          onEditPlace={(p) => setDraft(p)}
          onStartRepin={(p) => {
            setPinning(p.id);
            document.getElementById("place-map")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }}
          onPin={
            pinning
              ? async (lat, lng) => {
                  if (await store.places.update(pinning, { latitude: lat, longitude: lng })) {
                    setSelectedId(pinning);
                    setPinning(null);
                  }
                }
              : undefined
          }
        />
      </div>

      <div className="glass glass-highlight rounded-2xl p-1.5 inline-flex gap-1">
        <button
          onClick={() => setTab("visited")}
          className={cn(
            "px-4 py-2 rounded-xl text-sm font-medium transition-all flex items-center gap-1.5",
            tab === "visited"
              ? "bg-gradient-to-r from-emerald-400 to-mint-400 text-white shadow-md"
              : "hover:bg-white/40 dark:hover:bg-white/10"
          )}
        >
          <MapPin size={14} /> {t("map.visited")}
        </button>
        <button
          onClick={() => setTab("wishlist")}
          className={cn(
            "px-4 py-2 rounded-xl text-sm font-medium transition-all flex items-center gap-1.5",
            tab === "wishlist"
              ? "bg-gradient-to-r from-rose-400 to-pink-400 text-white shadow-md"
              : "hover:bg-white/40 dark:hover:bg-white/10"
          )}
        >
          <Heart size={14} /> {t("map.wishlist")}
        </button>
      </div>

      {filtered.length === 0 ? (
        <GlassCard className="p-12 text-center">
          <MapPinned className="mx-auto opacity-40 mb-3" size={48} />
          <p className="text-sm opacity-70">{t("map.empty")}</p>
        </GlassCard>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3">
          {filtered.map((p, i) => {
            const isSelected = selectedId === p.id;
            const hasCoords = p.latitude != null && p.longitude != null;
            return (
              <motion.div
                key={p.id}
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: Math.min(i, 8) * 0.04 }}
              >
                <GlassCard
                  variant="strong"
                  onClick={() => hasCoords && focusPlaceOnMap(p)}
                  className={cn(
                    "p-5 group relative overflow-hidden bg-gradient-to-br transition-all",
                    hasCoords && "cursor-pointer hover:-translate-y-0.5",
                    p.type === "visited"
                      ? "from-emerald-100/40 to-sky-100/40 dark:from-emerald-900/20 dark:to-sky-900/20"
                      : "from-rose-100/40 to-pink-100/40 dark:from-rose-900/20 dark:to-pink-900/20",
                    isSelected &&
                      (p.type === "visited"
                        ? "ring-2 ring-emerald-400/75 shadow-lg"
                        : "ring-2 ring-rose-400/75 shadow-lg")
                  )}
                >
                  <button
                    aria-label={t("common.edit")}
                    onClick={(e) => {
                      e.stopPropagation();
                      setDraft(p);
                    }}
                    className="absolute top-3 right-10 opacity-60 hover:opacity-100 p-1"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    aria-label={t("common.delete")}
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (!(await askConfirm(t("common.deleteConfirm")))) return;
                      if (await store.places.remove(p.id)) {
                        undoToast(p.id);
                        if (pinning === p.id) setPinning(null);
                        if (selectedId === p.id) setSelectedId(null);
                      }
                    }}
                    className="absolute top-3 right-3 opacity-60 group-hover:opacity-100 hover:text-rose-500 transition-all p-1"
                  >
                    <Trash2 size={14} />
                  </button>
                  <div className="flex items-start gap-3">
                    <div className="text-3xl">{p.emoji || (p.type === "visited" ? "📍" : "💖")}</div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-bold pr-12 break-words">{p.name}</h3>
                      <div className="flex items-center gap-2.5 flex-wrap mt-1.5">
                        {hasCoords ? (
                          <button
                            type="button"
                            className="text-xs text-emerald-600 dark:text-emerald-300 font-medium inline-flex items-center gap-1 hover:underline"
                            onClick={(e) => {
                              e.stopPropagation();
                              focusPlaceOnMap(p);
                            }}
                          >
                            <Navigation size={11} /> {t("map.locate")}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="text-xs opacity-70 hover:opacity-100 inline-flex items-center gap-1"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPinning(p.id);
                            document.getElementById("place-map")?.scrollIntoView({ behavior: "smooth" });
                          }}
                        >
                          <MapPin size={12} /> {t(hasCoords ? "map.repin" : "map.pin")}
                        </button>
                      </div>
                      {p.visitDate && (
                        <p className="text-xs opacity-60 mt-1 tabular-nums">{p.visitDate}</p>
                      )}
                      {p.notes && (
                        <p className="text-xs opacity-80 mt-2 line-clamp-2">{p.notes}</p>
                      )}
                    </div>
                  </div>
                </GlassCard>
              </motion.div>
            );
          })}
        </div>
      )}

      <ModalPresence>
        {draft !== undefined && (
          <NewPlaceModal
            initial={draft}
            initialType={tab}
            onSaved={(savedType, savedCoords) => {
              setTab(savedType);
              if (savedCoords) {
                setTimeout(() => {
                  const list = store.places.list();
                  const hit = list.find(
                    (x) =>
                      x.latitude != null &&
                      x.longitude != null &&
                      Math.abs(x.latitude - savedCoords.lat) < 0.001 &&
                      Math.abs(x.longitude - savedCoords.lng) < 0.001
                  );
                  if (hit) focusPlaceOnMap(hit);
                }, 120);
              }
            }}
            onClose={() => setDraft(undefined)}
          />
        )}
      </ModalPresence>
    </div>
  );
}

function NewPlaceModal({
  initial,
  initialType,
  onSaved,
  onClose,
}: {
  initial: Place | null;
  initialType: Place["type"];
  onSaved: (type: Place["type"], coords?: { lat: number; lng: number }) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(initial?.name ?? "");
  const [type, setType] = useState(initial?.type ?? initialType);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [visitDate, setVisitDate] = useState(initial?.visitDate ?? "");
  const [emoji, setEmoji] = useState(initial?.emoji || "📍");
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    initial?.latitude != null && initial?.longitude != null
      ? { lat: initial.latitude, lng: initial.longitude }
      : null
  );

  // Smart place autocomplete
  const [suggestions, setSuggestions] = useState<GeoSuggestion[]>([]);
  const [showSuggest, setShowSuggest] = useState(false);

  useEffect(() => {
    const q = name.trim();
    if (!q || !showSuggest) {
      setSuggestions([]);
      return;
    }
    setSuggestions(searchPresetPlaces(q, 5));
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/places/search?q=${encodeURIComponent(q)}`);
        if (!cancelled && res.ok) {
          const data = (await res.json()) as { results?: GeoSuggestion[] };
          if (data.results && data.results.length > 0) setSuggestions(data.results);
        }
      } catch {}
    }, 240);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [name, showSuggest]);

  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (saving || !name.trim()) return;
    setSaving(true);
    const data: Partial<Place> = {
      name: name.trim(),
      type,
      notes,
      visitDate,
      emoji,
      ...(coords ? { latitude: coords.lat, longitude: coords.lng } : { latitude: null, longitude: null }),
    };
    const ok = await (initial
      ? store.places.update(initial.id, data)
      : store.places.add({
          name: name.trim(),
          type,
          notes,
          visitDate,
          emoji,
          ...(coords ? { latitude: coords.lat, longitude: coords.lng } : {}),
        }));
    setSaving(false);
    if (ok) {
      onSaved(type, coords ?? undefined);
      onClose();
    }
  };

  return (
    <ModalLayer
      onClose={onClose}
      busy={saving}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <motion.div
        initial={{ y: "100%" }}
        animate={{ y: 0 }}
        exit={{ y: "100%" }}
        transition={{ type: "spring", duration: 0.4 }}
        className="glass-strong glass-highlight rounded-t-3xl sm:rounded-3xl p-5 max-w-md w-full max-h-[90dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-lg">{initial ? t("common.edit") : t("map.add")}</h2>
          <button disabled={saving} onClick={onClose} className="p-2 rounded-full hover:bg-white/40 dark:hover:bg-white/10">
            <X size={20} />
          </button>
        </div>
        <div className="space-y-3">
          <div>
            <div className="relative">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 z-10 text-slate-500 dark:text-slate-300 pointer-events-none" />
              <input
                value={name}
                onFocus={() => setShowSuggest(true)}
                onChange={(e) => {
                  setName(e.target.value);
                  setShowSuggest(true);
                }}
                placeholder={t("map.placeSearchHint")}
                className="input-glass pl-9"
                data-initial-focus=""
              />
            </div>
            {showSuggest && suggestions.length > 0 && (
              <div className="mt-1.5 glass-strong rounded-2xl p-1.5 shadow-xl max-h-44 overflow-y-auto space-y-0.5 border border-white/50 dark:border-white/15">
                {suggestions.map((s, idx) => (
                  <button
                    key={`${s.name}-${idx}`}
                    type="button"
                    onClick={() => {
                      setName(s.name);
                      setCoords({ lat: s.latitude, lng: s.longitude });
                      if (s.emoji) setEmoji(s.emoji);
                      setShowSuggest(false);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded-xl hover:bg-white/60 dark:hover:bg-white/10 transition-colors flex items-center gap-2"
                  >
                    <span className="text-base">{s.emoji}</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate">{s.name}</div>
                      <div className="text-[10px] opacity-60 truncate">{s.subtitle}</div>
                    </div>
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-300 shrink-0 font-medium">
                      {t("map.autoLocate")}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {coords && (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-emerald-500/12 border border-emerald-400/30 text-xs">
              <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300 font-medium tabular-nums">
                <CheckCircle2 size={14} />
                {t("map.locatedCoords", {
                  lat: coords.lat.toFixed(2),
                  lng: coords.lng.toFixed(2),
                })}
              </span>
              <button
                type="button"
                onClick={() => setCoords(null)}
                className="text-[11px] opacity-70 hover:opacity-100 underline"
              >
                {t("map.clearCoords")}
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setType("visited")}
              className={cn(
                "py-2.5 rounded-xl text-sm font-medium flex items-center justify-center gap-1.5 transition-all",
                type === "visited"
                  ? "bg-gradient-to-r from-emerald-400 to-mint-400 text-white shadow-md"
                  : "bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20"
              )}
            >
              <MapPin size={14} /> {t("map.visited")}
            </button>
            <button
              type="button"
              onClick={() => setType("wishlist")}
              className={cn(
                "py-2.5 rounded-xl text-sm font-medium flex items-center justify-center gap-1.5 transition-all",
                type === "wishlist"
                  ? "bg-gradient-to-r from-rose-400 to-pink-400 text-white shadow-md"
                  : "bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20"
              )}
            >
              <Heart size={14} /> {t("map.wishlist")}
            </button>
          </div>
          {type === "visited" && (
            <input
              type="date"
              value={visitDate}
              onChange={(e) => setVisitDate(e.target.value)}
              placeholder={t("map.when")}
              className="input-glass"
            />
          )}
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t("map.notes")}
            className="input-glass min-h-[80px] resize-none"
          />
          <div className="flex gap-1.5 flex-wrap">
            {placeEmojis.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => setEmoji(e)}
                className={cn(
                  "w-9 h-9 rounded-xl text-lg transition-all",
                  emoji === e
                    ? "bg-gradient-to-br from-rose-200 to-pink-300 scale-110 shadow-md"
                    : "bg-white/40 dark:bg-white/10 hover:bg-white/60 dark:hover:bg-white/20"
                )}
              >
                {e}
              </button>
            ))}
          </div>
          <div className="flex gap-2 justify-end pt-2">
            <button type="button" disabled={saving} onClick={onClose} className="btn-glass text-sm">
              {t("common.cancel")}
            </button>
            <button type="button" onClick={save} disabled={saving || !name.trim()} className="btn-macaron text-sm">
              {t("common.save")}
            </button>
          </div>
        </div>
      </motion.div>
    </ModalLayer>
  );
}
