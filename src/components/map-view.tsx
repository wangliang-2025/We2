"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { Place } from "@/lib/storage";
import { useTheme } from "@/components/theme-provider";
import { useI18n } from "@/i18n";
import { cn } from "@/lib/utils";
import { AnimatePresence, motion } from "framer-motion";
import {
  Compass,
  Crosshair,
  Globe2,
  Heart,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minimize2,
  Minus,
  Pencil,
  Plus,
  Route,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import {
  VectorGlobeMap,
  type ProjectionMode,
  type VectorMapHandle,
  type VectorStyleKey,
} from "@/components/map/vector-globe-map";
import {
  JournalAtlas,
  type AtlasHandle,
  type AtlasScope,
} from "@/components/map/journal-atlas";
import { searchPresetPlaces, type GeoSuggestion } from "@/lib/geo/places-presets";

export type MapMode = "vector" | "atlas";

export type MapViewHandle = {
  focusPlace: (place: Place) => void;
};

type Props = {
  places: Place[];
  pinningPlace?: Place | null;
  selectedId?: string | null;
  onSelectChange?: (place: Place | null) => void;
  onPin?: (latitude: number, longitude: number) => void;
  onCancelPin?: () => void;
  onEditPlace?: (place: Place) => void;
  onStartRepin?: (place: Place) => void;
};

const STORAGE_MODE_KEY = "we2_map_mode";
const STORAGE_STYLE_KEY = "we2_map_style";
const STORAGE_PROJ_KEY = "we2_map_proj";

export const MapView = forwardRef<MapViewHandle, Props>(function MapView(
  {
    places,
    pinningPlace,
    selectedId: controlledSelectedId,
    onSelectChange,
    onPin,
    onCancelPin,
    onEditPlace,
    onStartRepin,
  },
  ref
) {
  const { resolved } = useTheme();
  const { t } = useI18n();
  const isDark = resolved === "dark";

  const [mode, setMode] = useState<MapMode>("vector");
  const [styleKey, setStyleKey] = useState<VectorStyleKey>("pastel");
  const [manualStyle, setManualStyle] = useState(false);
  const [projection, setProjection] = useState<ProjectionMode>("globe");
  const [atlasScope, setAtlasScope] = useState<AtlasScope>("china");
  const [showArcs, setShowArcs] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [fallbackNotice, setFallbackNotice] = useState(false);
  const [atlasStats, setAtlasStats] = useState({ lit: 0, total: 34, wishOnly: 0 });

  const [internalSelected, setInternalSelected] = useState<Place | null>(null);
  const selectedPlace =
    controlledSelectedId !== undefined
      ? places.find((p) => p.id === controlledSelectedId) ?? null
      : internalSelected;

  const setSelected = useCallback(
    (p: Place | null) => {
      setInternalSelected(p);
      onSelectChange?.(p);
    },
    [onSelectChange]
  );

  // Quick search bar state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<GeoSuggestion[]>([]);
  const [searching, setSearching] = useState(false);

  const vectorRef = useRef<VectorMapHandle>(null);
  const atlasRef = useRef<AtlasHandle>(null);

  // Restore saved preferences on mount
  useEffect(() => {
    try {
      const m = localStorage.getItem(STORAGE_MODE_KEY);
      if (m === "vector" || m === "atlas") setMode(m);
      const s = localStorage.getItem(STORAGE_STYLE_KEY);
      if (s === "pastel" || s === "voyager" || s === "midnight" || s === "china") {
        setStyleKey(s);
        setManualStyle(true);
      }
      const p = localStorage.getItem(STORAGE_PROJ_KEY);
      if (p === "globe" || p === "mercator") setProjection(p);
    } catch {}
  }, []);

  // Sync dark mode automatically unless user explicitly chose a style
  useEffect(() => {
    if (manualStyle) return;
    setStyleKey(isDark ? "midnight" : "pastel");
  }, [isDark, manualStyle]);

  // Esc exits fullscreen
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    const id = setTimeout(() => vectorRef.current?.resize(), 120);
    return () => {
      window.removeEventListener("keydown", onKey);
      clearTimeout(id);
    };
  }, [fullscreen]);

  useEffect(() => {
    const id = setTimeout(() => vectorRef.current?.resize(), 150);
    return () => clearTimeout(id);
  }, [fullscreen, mode]);

  // Debounced place search
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    // Instant local matches first
    setSearchResults(searchPresetPlaces(q, 5));
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/places/search?q=${encodeURIComponent(q)}`);
        if (!cancelled && res.ok) {
          const data = (await res.json()) as { results?: GeoSuggestion[] };
          if (data.results && data.results.length > 0) {
            setSearchResults(data.results);
          }
        }
      } catch {
        // Keep instant local results
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 240);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  useImperativeHandle(ref, () => ({
    focusPlace(place: Place) {
      setSelected(place);
      if (place.latitude != null && place.longitude != null) {
        if (mode === "vector") {
          vectorRef.current?.flyTo(place.latitude, place.longitude, 9);
        } else {
          // If place is outside China while in China atlas, switch smoothly to World atlas
          const inChina =
            place.longitude >= 70 &&
            place.longitude <= 138 &&
            place.latitude >= 15 &&
            place.latitude <= 56;
          if (atlasScope === "china" && !inChina) {
            setAtlasScope("world");
            setTimeout(() => atlasRef.current?.flyTo(place.latitude!, place.longitude!), 60);
          } else {
            atlasRef.current?.flyTo(place.latitude, place.longitude);
          }
        }
      }
    },
  }));

  const handleModeChange = (next: MapMode) => {
    setMode(next);
    try {
      localStorage.setItem(STORAGE_MODE_KEY, next);
    } catch {}
  };

  const handleStyleChange = (next: VectorStyleKey) => {
    setStyleKey(next);
    setManualStyle(true);
    setFallbackNotice(false);
    try {
      localStorage.setItem(STORAGE_STYLE_KEY, next);
    } catch {}
  };

  const handleProjectionToggle = () => {
    const next: ProjectionMode = projection === "globe" ? "mercator" : "globe";
    setProjection(next);
    try {
      localStorage.setItem(STORAGE_PROJ_KEY, next);
    } catch {}
  };

  const handleAutoFallback = useCallback(() => {
    setStyleKey("china");
    setFallbackNotice(true);
  }, []);

  const handleFlyToSuggestion = (item: GeoSuggestion) => {
    setSearchOpen(false);
    setSearchQuery("");
    if (pinningPlace && onPin) {
      onPin(item.latitude, item.longitude);
      return;
    }
    if (mode === "vector") {
      vectorRef.current?.flyTo(item.latitude, item.longitude, 9.5);
    } else {
      const inChina =
        item.longitude >= 70 &&
        item.longitude <= 138 &&
        item.latitude >= 15 &&
        item.latitude <= 56;
      if (atlasScope === "china" && !inChina) {
        setAtlasScope("world");
        setTimeout(() => atlasRef.current?.flyTo(item.latitude, item.longitude), 60);
      } else {
        atlasRef.current?.flyTo(item.latitude, item.longitude);
      }
    }
  };

  const styleOptions: Array<{ key: VectorStyleKey; label: string; dot: string }> = [
    { key: "pastel", label: t("map.stylePastel"), dot: "bg-gradient-to-br from-rose-200 to-sky-200" },
    { key: "voyager", label: t("map.styleVoyager"), dot: "bg-gradient-to-br from-amber-200 to-emerald-200" },
    { key: "midnight", label: t("map.styleMidnight"), dot: "bg-gradient-to-br from-indigo-800 to-purple-900" },
    { key: "china", label: t("map.styleChina"), dot: "bg-gradient-to-br from-emerald-300 to-teal-300" },
  ];

  const isPinning = Boolean(pinningPlace && onPin);
  const progressPct =
    atlasStats.total > 0 ? Math.min(100, Math.round((atlasStats.lit / atlasStats.total) * 100)) : 0;

  return (
    <div
      className={cn(
        "relative overflow-hidden transition-all duration-300",
        fullscreen
          ? "fixed inset-3 sm:inset-5 z-[60] rounded-3xl glass-strong shadow-2xl"
          : "w-full h-[440px] sm:h-[540px] rounded-3xl glass-strong glass-highlight shadow-xl"
      )}
    >
      {/* Underlying Map Engine */}
      {mode === "vector" ? (
        <VectorGlobeMap
          ref={vectorRef}
          places={places}
          styleKey={styleKey}
          projection={projection}
          showArcs={showArcs}
          isDark={isDark}
          selectedId={selectedPlace?.id ?? null}
          pinning={isPinning}
          onSelect={setSelected}
          onPin={onPin}
          onAutoFallback={handleAutoFallback}
        />
      ) : (
        <JournalAtlas
          ref={atlasRef}
          places={places}
          scope={atlasScope}
          showArcs={showArcs}
          isDark={isDark}
          selectedId={selectedPlace?.id ?? null}
          pinning={isPinning}
          onSelect={setSelected}
          onPin={onPin}
          onStatsChange={setAtlasStats}
        />
      )}

      {/* Top-Left HUD: Mode Switch + Sub-options */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 flex flex-wrap items-start justify-between gap-2">
        <div className="pointer-events-auto flex flex-col gap-2 max-w-[calc(100%-96px)]">
          {/* Primary Dual-Mode Switcher */}
          <div className="glass-strong rounded-2xl p-1 inline-flex items-center gap-1 shadow-lg w-fit">
            <button
              type="button"
              onClick={() => handleModeChange("vector")}
              className={cn(
                "px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5",
                mode === "vector"
                  ? "bg-gradient-to-r from-rose-400 to-pink-400 text-white shadow-sm"
                  : "hover:bg-white/40 dark:hover:bg-white/10 opacity-80"
              )}
            >
              <Globe2 size={14} />
              <span>{t("map.modeVector")}</span>
            </button>
            <button
              type="button"
              onClick={() => handleModeChange("atlas")}
              className={cn(
                "px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5",
                mode === "atlas"
                  ? "bg-gradient-to-r from-emerald-400 to-teal-400 text-white shadow-sm"
                  : "hover:bg-white/40 dark:hover:bg-white/10 opacity-80"
              )}
            >
              <Sparkles size={14} />
              <span>{t("map.modeAtlas")}</span>
            </button>
          </div>

          {/* Secondary bar: Vector styles + 3D toggle OR Atlas scope + Light-up progress */}
          {mode === "vector" ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="glass-strong rounded-full p-1 inline-flex items-center gap-0.5 shadow-md">
                {styleOptions.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => handleStyleChange(opt.key)}
                    className={cn(
                      "px-2.5 py-1 rounded-full text-[11px] font-medium transition-all flex items-center gap-1.5",
                      styleKey === opt.key
                        ? "bg-white/85 dark:bg-white/20 shadow-sm font-semibold"
                        : "opacity-75 hover:opacity-100 hover:bg-white/30 dark:hover:bg-white/10"
                    )}
                  >
                    <span className={cn("w-2.5 h-2.5 rounded-full ring-1 ring-black/10 shrink-0", opt.dot)} />
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleProjectionToggle}
                className={cn(
                  "glass-strong rounded-full px-2.5 py-1 text-[11px] font-medium shadow-md flex items-center gap-1 transition-all",
                  projection === "globe"
                    ? "ring-1 ring-rose-400/60 text-rose-600 dark:text-rose-300"
                    : "opacity-80 hover:opacity-100"
                )}
                title={t("map.toggleGlobe")}
              >
                {projection === "globe" ? <Globe2 size={12} /> : <MapIcon size={12} />}
                <span>{projection === "globe" ? t("map.globe3d") : t("map.flatMap")}</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <div className="glass-strong rounded-full p-1 inline-flex items-center gap-0.5 shadow-md">
                <button
                  type="button"
                  onClick={() => setAtlasScope("china")}
                  className={cn(
                    "px-2.5 py-1 rounded-full text-[11px] font-medium transition-all",
                    atlasScope === "china"
                      ? "bg-white/85 dark:bg-white/20 shadow-sm font-semibold"
                      : "opacity-75 hover:opacity-100"
                  )}
                >
                  {t("map.scopeChina")}
                </button>
                <button
                  type="button"
                  onClick={() => setAtlasScope("world")}
                  className={cn(
                    "px-2.5 py-1 rounded-full text-[11px] font-medium transition-all",
                    atlasScope === "world"
                      ? "bg-white/85 dark:bg-white/20 shadow-sm font-semibold"
                      : "opacity-75 hover:opacity-100"
                  )}
                >
                  {t("map.scopeWorld")}
                </button>
              </div>
              <div className="glass-strong rounded-full px-3 py-1 text-[11px] font-medium shadow-md flex items-center gap-2">
                <span className="text-emerald-600 dark:text-emerald-300 font-semibold tabular-nums">
                  {atlasScope === "china"
                    ? t("map.litChina", { n: atlasStats.lit, total: atlasStats.total })
                    : t("map.litWorld", { n: atlasStats.lit })}
                </span>
                {atlasScope === "china" && (
                  <span className="w-12 h-1.5 rounded-full bg-black/10 dark:bg-white/15 overflow-hidden">
                    <span
                      className="block h-full rounded-full bg-gradient-to-r from-emerald-400 to-sky-400 transition-all duration-500"
                      style={{ width: `${Math.max(progressPct, atlasStats.lit > 0 ? 6 : 0)}%` }}
                    />
                  </span>
                )}
              </div>
            </div>
          )}

          {fallbackNotice && mode === "vector" && (
            <div className="glass-strong rounded-full px-3 py-1 text-[11px] opacity-85 w-fit flex items-center gap-1.5">
              <span>{t("map.fallbackChina")}</span>
              <button
                type="button"
                onClick={() => setFallbackNotice(false)}
                className="opacity-60 hover:opacity-100"
                aria-label={t("common.close")}
              >
                <X size={11} />
              </button>
            </div>
          )}
        </div>

        {/* Top-Right HUD: Search, Arcs, Fullscreen */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            className={cn(
              "glass-strong w-9 h-9 rounded-full flex items-center justify-center shadow-md transition-all hover:scale-105",
              searchOpen && "ring-2 ring-rose-400/70 text-rose-500"
            )}
            title={t("map.quickSearch")}
            aria-label={t("map.quickSearch")}
          >
            <Search size={15} />
          </button>
          <button
            type="button"
            onClick={() => setShowArcs((v) => !v)}
            className={cn(
              "glass-strong h-9 px-2.5 rounded-full flex items-center gap-1 text-xs font-medium shadow-md transition-all hover:scale-105",
              showArcs
                ? "text-rose-500 dark:text-rose-300 ring-1 ring-rose-400/50"
                : "opacity-65"
            )}
            title={t("map.toggleArcs")}
          >
            <Route size={14} />
            <span className="hidden sm:inline">{t("map.arcs")}</span>
          </button>
          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            className="glass-strong w-9 h-9 rounded-full flex items-center justify-center shadow-md transition-all hover:scale-105"
            title={fullscreen ? t("map.exitFullscreen") : t("map.fullscreen")}
            aria-label={fullscreen ? t("map.exitFullscreen") : t("map.fullscreen")}
          >
            {fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </div>

      {/* Quick Search Dropdown Overlay */}
      <AnimatePresence>
        {searchOpen && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ duration: 0.18 }}
            className="absolute top-14 right-3 z-30 w-64 sm:w-72 glass-strong rounded-2xl p-2.5 shadow-2xl"
          >
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("map.searchPlaceholder")}
                className="input-glass pl-8 pr-7 py-2 text-xs rounded-xl"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-55 hover:opacity-100"
                >
                  <X size={13} />
                </button>
              )}
            </div>
            <div className="mt-2 max-h-52 overflow-y-auto space-y-1">
              {searching && searchResults.length === 0 && (
                <div className="text-center text-xs opacity-60 py-3">{t("common.loading")}</div>
              )}
              {!searching && searchQuery.trim() && searchResults.length === 0 && (
                <div className="text-center text-xs opacity-60 py-3">{t("map.searchEmpty")}</div>
              )}
              {searchResults.map((item, idx) => (
                <button
                  key={`${item.name}-${idx}`}
                  type="button"
                  onClick={() => handleFlyToSuggestion(item)}
                  className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-white/60 dark:hover:bg-white/10 transition-colors flex items-center gap-2.5"
                >
                  <span className="text-base shrink-0">{item.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold truncate">{item.name}</div>
                    <div className="text-[10px] opacity-60 truncate">{item.subtitle}</div>
                  </div>
                  <span className="text-[10px] text-rose-500 dark:text-rose-300 shrink-0 font-medium">
                    {isPinning ? t("map.dropHere") : t("map.flyHere")}
                  </span>
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pinning Mode Banner */}
      <AnimatePresence>
        {isPinning && pinningPlace && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="absolute top-16 sm:top-3 left-1/2 -translate-x-1/2 z-30 glass-strong rounded-full px-4 py-1.5 text-xs font-medium shadow-xl ring-1 ring-rose-400/50 flex items-center gap-2 max-w-[90%]"
          >
            <Crosshair size={14} className="text-rose-500 animate-spin shrink-0" style={{ animationDuration: "6s" }} />
            <span className="truncate">
              {t("map.pick")} · <strong>{pinningPlace.name}</strong>
            </span>
            {onCancelPin && (
              <button
                type="button"
                onClick={onCancelPin}
                className="ml-1 px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-300 hover:bg-rose-500/25 transition-colors shrink-0"
              >
                {t("common.cancel")}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom-Right Custom Liquid Glass Zoom & Fit Controls */}
      <div className="absolute bottom-4 right-3 z-20 flex flex-col gap-1.5">
        <div className="glass-strong rounded-2xl p-1 flex flex-col gap-1 shadow-lg">
          <button
            type="button"
            onClick={() => (mode === "vector" ? vectorRef.current?.zoomIn() : atlasRef.current?.zoomIn())}
            className="w-8 h-8 rounded-xl flex items-center justify-center hover:bg-white/50 dark:hover:bg-white/15 transition-colors"
            aria-label={t("map.zoomIn")}
            title={t("map.zoomIn")}
          >
            <Plus size={15} />
          </button>
          <button
            type="button"
            onClick={() => (mode === "vector" ? vectorRef.current?.zoomOut() : atlasRef.current?.zoomOut())}
            className="w-8 h-8 rounded-xl flex items-center justify-center hover:bg-white/50 dark:hover:bg-white/15 transition-colors"
            aria-label={t("map.zoomOut")}
            title={t("map.zoomOut")}
          >
            <Minus size={15} />
          </button>
          <div className="h-px bg-black/10 dark:bg-white/10 mx-1.5" />
          <button
            type="button"
            onClick={() => (mode === "vector" ? vectorRef.current?.fitAll() : atlasRef.current?.resetView())}
            className="w-8 h-8 rounded-xl flex items-center justify-center hover:bg-white/50 dark:hover:bg-white/15 transition-colors text-rose-500 dark:text-rose-300"
            aria-label={t("map.fitAll")}
            title={t("map.fitAll")}
          >
            <Compass size={15} />
          </button>
        </div>
      </div>

      {/* Bottom-Left Floating Liquid Glass Place Detail Card */}
      <AnimatePresence>
        {selectedPlace && !isPinning && (
          <motion.div
            key={selectedPlace.id}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 360, damping: 28 }}
            className="absolute bottom-10 left-3 right-14 sm:right-auto sm:w-80 z-20 glass-strong glass-highlight rounded-2xl p-4 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="absolute top-2.5 right-2.5 p-1.5 rounded-full hover:bg-white/40 dark:hover:bg-white/10 opacity-70 hover:opacity-100 transition-all"
              aria-label={t("common.close")}
            >
              <X size={14} />
            </button>

            <div className="flex items-start gap-3 pr-6">
              <div
                className={cn(
                  "w-11 h-11 rounded-2xl flex items-center justify-center text-2xl shrink-0 shadow-sm",
                  selectedPlace.type === "visited"
                    ? "bg-gradient-to-br from-emerald-100 to-sky-100 dark:from-emerald-900/50 dark:to-sky-900/50"
                    : "bg-gradient-to-br from-rose-100 to-pink-100 dark:from-rose-900/50 dark:to-pink-900/50"
                )}
              >
                {selectedPlace.emoji || (selectedPlace.type === "visited" ? "📍" : "💖")}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className="font-bold text-sm truncate">{selectedPlace.name}</h3>
                  <span
                    className={cn(
                      "px-2 py-0.5 rounded-full text-[10px] font-semibold inline-flex items-center gap-0.5",
                      selectedPlace.type === "visited"
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-rose-500/15 text-rose-600 dark:text-rose-300"
                    )}
                  >
                    {selectedPlace.type === "visited" ? <MapPin size={10} /> : <Heart size={10} />}
                    {selectedPlace.type === "visited" ? t("map.visited") : t("map.wishlist")}
                  </span>
                </div>
                {selectedPlace.visitDate && (
                  <p className="text-[11px] opacity-65 mt-0.5 tabular-nums">{selectedPlace.visitDate}</p>
                )}
                {selectedPlace.notes && (
                  <p className="text-xs opacity-85 mt-1.5 line-clamp-3 leading-relaxed">
                    {selectedPlace.notes}
                  </p>
                )}
              </div>
            </div>

            <div className="mt-3 pt-2.5 border-t border-black/5 dark:border-white/10 flex items-center justify-between gap-2">
              <span className="text-[10px] opacity-55 tabular-nums truncate">
                {selectedPlace.latitude != null && selectedPlace.longitude != null
                  ? `${Math.abs(selectedPlace.latitude).toFixed(2)}°${selectedPlace.latitude >= 0 ? "N" : "S"}, ${Math.abs(selectedPlace.longitude).toFixed(2)}°${selectedPlace.longitude >= 0 ? "E" : "W"}`
                  : t("map.unpinned")}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {onStartRepin && (
                  <button
                    type="button"
                    onClick={() => onStartRepin(selectedPlace)}
                    className="btn-glass px-2.5 py-1 text-[11px] flex items-center gap-1"
                  >
                    <MapPin size={11} />
                    {t(selectedPlace.latitude == null ? "map.pin" : "map.repin")}
                  </button>
                )}
                {onEditPlace && (
                  <button
                    type="button"
                    onClick={() => onEditPlace(selectedPlace)}
                    className="btn-glass px-2.5 py-1 text-[11px] flex items-center gap-1"
                  >
                    <Pencil size={11} />
                    {t("common.edit")}
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});
