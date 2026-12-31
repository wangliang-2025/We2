"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Place } from "@/lib/storage";
import chinaDataRaw from "@/lib/geo/china-provinces.json";
import worldTopologyRaw from "world-atlas/countries-110m.json";
import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import {
  buildCurvedArc,
  inferProvinceFromName,
  pointInRings,
  shortProvinceName,
} from "@/lib/geo/places-presets";
import { cn } from "@/lib/utils";

export type AtlasScope = "china" | "world";

export type AtlasHandle = {
  flyTo: (lat: number, lng: number) => void;
  resetView: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
};

type ChinaFeature = {
  id: string;
  name: string;
  center: [number, number] | null;
  isDash?: boolean;
  rings: number[][][];
};

type RegionShape = {
  id: string;
  name: string;
  shortName: string;
  isDash?: boolean;
  rings: number[][][];
  labelPos: [number, number] | null;
};

type Props = {
  places: Place[];
  scope: AtlasScope;
  showArcs: boolean;
  isDark: boolean;
  selectedId: string | null;
  pinning: boolean;
  onSelect: (place: Place | null) => void;
  onPin?: (latitude: number, longitude: number) => void;
  onStatsChange?: (stats: { lit: number; total: number; wishOnly: number }) => void;
};

const CHINA_VIEW = { w: 920, h: 680, minLng: 72, maxLng: 136.5, minLat: 16.5, maxLat: 54.5 };
const WORLD_VIEW = { w: 1000, h: 540, minLng: -178, maxLng: 180, minLat: -58, maxLat: 82 };

/** Conformal Mercator Y expressed in degrees so X (longitude deg) and Y share identical units */
function latToMerc(lat: number): number {
  const clamped = Math.max(-80, Math.min(82, lat));
  const rad = (clamped * Math.PI) / 180;
  return (Math.log(Math.tan(Math.PI / 4 + rad / 2)) * 180) / Math.PI;
}

function mercToLat(yDeg: number): number {
  const y = (yDeg * Math.PI) / 180;
  return ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;
}

function makeProjector(scope: AtlasScope) {
  const v = scope === "china" ? CHINA_VIEW : WORLD_VIEW;
  const padX = scope === "china" ? 32 : 16;
  const padY = scope === "china" ? 26 : 18;
  const minY = latToMerc(v.minLat);
  const maxY = latToMerc(v.maxLat);
  const spanX = v.maxLng - v.minLng;
  const spanY = maxY - minY;
  const innerW = v.w - padX * 2;
  const innerH = v.h - padY * 2;
  const scale = Math.min(innerW / spanX, innerH / spanY);
  const offsetX = (v.w - spanX * scale) / 2;
  const offsetY = (v.h - spanY * scale) / 2;

  const project = (lng: number, lat: number): [number, number] => {
    const x = offsetX + (lng - v.minLng) * scale;
    const y = offsetY + (maxY - latToMerc(lat)) * scale;
    return [x, y];
  };

  const unproject = (x: number, y: number): [number, number] => {
    const lng = (x - offsetX) / scale + v.minLng;
    const mercY = maxY - (y - offsetY) / scale;
    const lat = mercToLat(mercY);
    return [lng, lat];
  };

  return { project, unproject, w: v.w, h: v.h };
}

function ringsToSvgPath(rings: number[][][], project: (lng: number, lat: number) => [number, number], close = true): string {
  const parts: string[] = [];
  for (const ring of rings) {
    if (ring.length < 2) continue;
    let d = "";
    let hasAntimeridianBreak = false;
    for (let i = 0; i < ring.length; i++) {
      const [x, y] = project(ring[i][0], ring[i][1]);
      const jumped = i > 0 && Math.abs(ring[i][0] - ring[i - 1][0]) > 180;
      if (jumped) hasAntimeridianBreak = true;
      d += (i === 0 || jumped ? "M" : "L") + x.toFixed(1) + "," + y.toFixed(1);
    }
    if (close && !hasAntimeridianBreak) d += "Z";
    parts.push(d);
  }
  return parts.join(" ");
}

function buildChinaShapes(): RegionShape[] {
  const raw = chinaDataRaw as ChinaFeature[];
  return raw.map((f) => ({
    id: f.id,
    name: f.name,
    shortName: f.name ? shortProvinceName(f.name) : "",
    isDash: f.isDash,
    rings: f.rings,
    labelPos: f.center,
  }));
}

function buildWorldShapes(): RegionShape[] {
  const topo = worldTopologyRaw as unknown as Topology<{ countries: GeometryCollection<{ name?: string }> }>;
  const fc = feature(topo, topo.objects.countries);
  const out: RegionShape[] = [];
  for (const f of fc.features) {
    const geom = f.geometry;
    if (!geom) continue;
    const name = String(f.properties?.name || f.id || "");
    if (name === "Antarctica") continue;
    const rings: number[][][] = [];
    if (geom.type === "Polygon") {
      if (geom.coordinates[0]) rings.push(geom.coordinates[0]);
    } else if (geom.type === "MultiPolygon") {
      for (const poly of geom.coordinates) {
        if (poly[0]) rings.push(poly[0]);
      }
    }
    if (rings.length === 0) continue;
    out.push({
      id: String(f.id ?? name),
      name,
      shortName: name,
      rings,
      labelPos: null,
    });
  }
  return out;
}

const CHINA_SHAPES = buildChinaShapes();
const WORLD_SHAPES = buildWorldShapes();
const CHINA_PROVINCE_NAMES = CHINA_SHAPES.filter((s) => !s.isDash && s.name).map((s) => s.name);

export const JournalAtlas = forwardRef<AtlasHandle, Props>(function JournalAtlas(
  {
    places,
    scope,
    showArcs,
    isDark,
    selectedId,
    pinning,
    onSelect,
    onPin,
    onStatsChange,
  },
  ref
) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [transform, setTransform] = useState({ x: 0, y: 0, k: 1 });
  const [hoveredRegion, setHoveredRegion] = useState<{ name: string; count: number; wishCount: number } | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number; moved: boolean }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
    moved: false,
  });

  const shapes = scope === "china" ? CHINA_SHAPES : WORLD_SHAPES;
  const { project, unproject, w, h } = useMemo(() => makeProjector(scope), [scope]);

  // Reset pan/zoom when scope changes
  useEffect(() => {
    setTransform({ x: 0, y: 0, k: 1 });
  }, [scope]);

  // Map every place to its region (both coordinates AND fallback name matching)
  const regionMap = useMemo(() => {
    const visitedByRegion = new Map<string, Place[]>();
    const wishByRegion = new Map<string, Place[]>();

    for (const p of places) {
      let matchedId: string | null = null;
      if (p.latitude != null && p.longitude != null) {
        for (const s of shapes) {
          if (s.isDash) continue;
          if (pointInRings(p.longitude, p.latitude, s.rings)) {
            matchedId = s.id;
            break;
          }
        }
      }
      if (!matchedId && scope === "china") {
        const provName = inferProvinceFromName(p.name, CHINA_PROVINCE_NAMES);
        if (provName) {
          const hit = shapes.find((s) => s.name === provName);
          if (hit) matchedId = hit.id;
        }
      }
      if (!matchedId) continue;
      const target = p.type === "visited" ? visitedByRegion : wishByRegion;
      const arr = target.get(matchedId) ?? [];
      arr.push(p);
      target.set(matchedId, arr);
    }

    const total = shapes.filter((s) => !s.isDash).length;
    const lit = visitedByRegion.size;
    let wishOnly = 0;
    for (const id of wishByRegion.keys()) {
      if (!visitedByRegion.has(id)) wishOnly++;
    }
    return { visitedByRegion, wishByRegion, lit, total, wishOnly };
  }, [places, shapes, scope]);

  useEffect(() => {
    onStatsChange?.({
      lit: regionMap.lit,
      total: regionMap.total,
      wishOnly: regionMap.wishOnly,
    });
  }, [regionMap.lit, regionMap.total, regionMap.wishOnly, onStatsChange]);

  const shapePaths = useMemo(
    () =>
      shapes.map((s) => ({
        ...s,
        d: ringsToSvgPath(s.rings, project, !s.isDash),
        labelXY: s.labelPos ? project(s.labelPos[0], s.labelPos[1]) : null,
      })),
    [shapes, project]
  );

  // Filter pinned places visible in current scope
  const pinnedPlaces = useMemo(() => {
    return places
      .filter((p): p is Place & { latitude: number; longitude: number } => {
        if (p.latitude == null || p.longitude == null) return false;
        if (scope === "china") {
          return p.longitude >= 70 && p.longitude <= 138 && p.latitude >= 15 && p.latitude <= 56;
        }
        return true;
      })
      .map((p) => {
        const [px, py] = project(p.longitude, p.latitude);
        return { place: p, px, py };
      });
  }, [places, scope, project]);

  // Journey arcs in SVG coordinates
  const arcPaths = useMemo(() => {
    if (!showArcs) return [];
    const visited = pinnedPlaces
      .filter((item) => item.place.type === "visited")
      .sort((a, b) => {
        const ka = a.place.visitDate || "9999";
        const kb = b.place.visitDate || "9999";
        return ka.localeCompare(kb);
      });
    const out: string[] = [];
    for (let i = 0; i < visited.length - 1; i++) {
      const pts = buildCurvedArc(
        [visited[i].place.longitude, visited[i].place.latitude],
        [visited[i + 1].place.longitude, visited[i + 1].place.latitude],
        28
      );
      const d = pts
        .map(([lng, lat], idx) => {
          const [x, y] = project(lng, lat);
          return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(" ");
      out.push(d);
    }
    return out;
  }, [pinnedPlaces, showArcs, project]);

  useImperativeHandle(ref, () => ({
    flyTo(lat: number, lng: number) {
      const [px, py] = project(lng, lat);
      const targetK = scope === "china" ? 2.4 : 2.8;
      setTransform({
        k: targetK,
        x: w / 2 - px * targetK,
        y: h / 2 - py * targetK,
      });
    },
    resetView() {
      setTransform({ x: 0, y: 0, k: 1 });
    },
    zoomIn() {
      setTransform((t) => {
        const nextK = Math.min(6, t.k * 1.35);
        const ratio = nextK / t.k;
        return {
          k: nextK,
          x: w / 2 - (w / 2 - t.x) * ratio,
          y: h / 2 - (h / 2 - t.y) * ratio,
        };
      });
    },
    zoomOut() {
      setTransform((t) => {
        const nextK = Math.max(0.95, t.k / 1.35);
        if (nextK <= 1.02) return { x: 0, y: 0, k: 1 };
        const ratio = nextK / t.k;
        return {
          k: nextK,
          x: w / 2 - (w / 2 - t.x) * ratio,
          y: h / 2 - (h / 2 - t.y) * ratio,
        };
      });
    },
  }));

  // Convert client pointer position to SVG viewBox coordinate
  const clientToSvg = (clientX: number, clientY: number): [number, number] | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    // Account for preserveAspectRatio="xMidYMid meet"
    const scale = Math.min(rect.width / w, rect.height / h);
    const renderedW = w * scale;
    const renderedH = h * scale;
    const padX = (rect.width - renderedW) / 2;
    const padY = (rect.height - renderedH) / 2;
    const sx = (clientX - rect.left - padX) / scale;
    const sy = (clientY - rect.top - padY) / scale;
    return [sx, sy];
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const pt = clientToSvg(e.clientX, e.clientY);
    if (!pt) return;
    const [sx, sy] = pt;
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    setTransform((t) => {
      const nextK = Math.max(0.95, Math.min(6, t.k * factor));
      if (nextK <= 1.01 && e.deltaY > 0) return { x: 0, y: 0, k: 1 };
      const ratio = nextK / t.k;
      return {
        k: nextK,
        x: sx - (sx - t.x) * ratio,
        y: sy - (sy - t.y) * ratio,
      };
    });
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: transform.x,
      origY: transform.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true;
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const scale = Math.min(rect.width / w, rect.height / h) || 1;
    setTransform((t) => ({
      ...t,
      x: dragRef.current.origX + dx / scale,
      y: dragRef.current.origY + dy / scale,
    }));
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    if (wasMoved) return;
    if (pinning && onPin) {
      const pt = clientToSvg(e.clientX, e.clientY);
      if (!pt) return;
      const worldX = (pt[0] - transform.x) / transform.k;
      const worldY = (pt[1] - transform.y) / transform.k;
      const [lng, lat] = unproject(worldX, worldY);
      if (lat >= -85 && lat <= 85 && lng >= -180 && lng <= 180) {
        onPin(Number(lat.toFixed(4)), Number(lng.toFixed(4)));
      }
    }
  };

  const invK = 1 / transform.k;

  return (
    <div
      className={cn(
        "relative w-full h-full select-none overflow-hidden",
        isDark
          ? "bg-gradient-to-br from-[#0e1022] via-[#17132c] to-[#101c2a]"
          : "bg-gradient-to-br from-[#fff7fa] via-[#f5f7ff] to-[#f1fcf7]"
      )}
    >
      {/* Subtle stationery dot grid / night stars */}
      <div
        className="pointer-events-none absolute inset-0 opacity-50"
        style={{
          backgroundImage: isDark
            ? "radial-gradient(rgba(255,255,255,0.28) 1px, transparent 1px)"
            : "radial-gradient(rgba(244,114,182,0.16) 1px, transparent 1px)",
          backgroundSize: isDark ? "34px 34px" : "22px 22px",
        }}
      />

      <svg
        ref={svgRef}
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="xMidYMid meet"
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onClick={() => {
          if (!dragRef.current.moved && !pinning) onSelect(null);
        }}
        className="relative z-10 w-full h-full touch-none"
        style={{ cursor: pinning ? "crosshair" : dragRef.current.active ? "grabbing" : "grab" }}
      >
        <defs>
          <linearGradient id="we2LitVisitedLight" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#6ee7b7" />
            <stop offset="55%" stopColor="#7dd3fc" />
            <stop offset="100%" stopColor="#a7f3d0" />
          </linearGradient>
          <linearGradient id="we2LitVisitedDark" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#10b981" stopOpacity="0.82" />
            <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.72" />
          </linearGradient>
          <linearGradient id="we2LitWishLight" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fbcfe8" />
            <stop offset="100%" stopColor="#fecdd3" />
          </linearGradient>
          <linearGradient id="we2LitWishDark" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ec4899" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#a855f7" stopOpacity="0.34" />
          </linearGradient>
          <linearGradient id="we2ArcGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#fb7185" />
            <stop offset="50%" stopColor="#f472b6" />
            <stop offset="100%" stopColor="#a78bfa" />
          </linearGradient>
          <filter id="we2SoftGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <g
          transform={`translate(${transform.x} ${transform.y}) scale(${transform.k})`}
          style={{ transition: dragRef.current.active ? "none" : "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)" }}
        >
          {/* Regions */}
          {shapePaths.map((s) => {
            if (s.isDash) {
              return (
                <path
                  key={s.id}
                  d={s.d}
                  fill="none"
                  stroke={isDark ? "rgba(255,255,255,0.22)" : "rgba(180,145,168,0.45)"}
                  strokeWidth={1.1 * invK}
                  strokeDasharray={`${4 * invK} ${3 * invK}`}
                />
              );
            }
            const visitedHere = regionMap.visitedByRegion.get(s.id) ?? [];
            const wishHere = regionMap.wishByRegion.get(s.id) ?? [];
            const isVisited = visitedHere.length > 0;
            const isWishOnly = !isVisited && wishHere.length > 0;

            const fill = isVisited
              ? isDark
                ? "url(#we2LitVisitedDark)"
                : "url(#we2LitVisitedLight)"
              : isWishOnly
                ? isDark
                  ? "url(#we2LitWishDark)"
                  : "url(#we2LitWishLight)"
                : isDark
                  ? "rgba(38, 40, 66, 0.78)"
                  : "rgba(255, 255, 255, 0.88)";

            const stroke = isVisited
              ? isDark
                ? "rgba(167, 243, 208, 0.72)"
                : "rgba(255, 255, 255, 0.95)"
              : isWishOnly
                ? isDark
                  ? "rgba(244, 114, 182, 0.65)"
                  : "rgba(251, 113, 133, 0.55)"
                : isDark
                  ? "rgba(255, 255, 255, 0.13)"
                  : "rgba(224, 205, 222, 0.78)";

            return (
              <path
                key={s.id}
                d={s.d}
                fill={fill}
                stroke={stroke}
                strokeWidth={(isVisited ? 1.3 : 0.85) * invK}
                strokeDasharray={isWishOnly ? `${3.5 * invK} ${2.5 * invK}` : undefined}
                filter={isVisited && isDark ? "url(#we2SoftGlow)" : undefined}
                className="transition-opacity duration-200 hover:opacity-90"
                onMouseEnter={() =>
                  setHoveredRegion({
                    name: scope === "china" ? s.shortName : s.name,
                    count: visitedHere.length,
                    wishCount: wishHere.length,
                  })
                }
                onMouseLeave={() => setHoveredRegion(null)}
                onClick={(ev) => {
                  if (dragRef.current.moved || pinning) return;
                  const first = visitedHere[0] || wishHere[0];
                  if (first) {
                    ev.stopPropagation();
                    onSelect(first);
                  }
                }}
              />
            );
          })}

          {/* China province subtle short labels */}
          {scope === "china" &&
            shapePaths.map((s) => {
              if (s.isDash || !s.labelXY || !s.shortName) return null;
              const isLit = regionMap.visitedByRegion.has(s.id);
              return (
                <text
                  key={`lbl-${s.id}`}
                  x={s.labelXY[0]}
                  y={s.labelXY[1]}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={9.5 * Math.pow(invK, 0.75)}
                  fontWeight={isLit ? 700 : 500}
                  fill={
                    isLit
                      ? isDark
                        ? "#ecfdf5"
                        : "#065f46"
                      : isDark
                        ? "rgba(226, 232, 240, 0.48)"
                        : "rgba(100, 86, 108, 0.62)"
                  }
                  className="pointer-events-none select-none"
                >
                  {s.shortName}
                </text>
              );
            })}

          {/* Journey Curved Arcs */}
          {arcPaths.map((d, i) => (
            <g key={`arc-${i}`} className="pointer-events-none">
              <path
                d={d}
                fill="none"
                stroke={isDark ? "rgba(244,114,182,0.32)" : "rgba(255,143,163,0.32)"}
                strokeWidth={5 * invK}
                strokeLinecap="round"
              />
              <path
                d={d}
                fill="none"
                stroke="url(#we2ArcGrad)"
                strokeWidth={1.9 * invK}
                strokeLinecap="round"
                strokeDasharray={`${5 * invK} ${4 * invK}`}
              />
            </g>
          ))}

          {/* Pinned Places Markers */}
          {pinnedPlaces.map(({ place, px, py }) => {
            const isSelected = place.id === selectedId;
            const isVisited = place.type === "visited";
            const r = (isSelected ? 15 : 12.5) * Math.pow(invK, 0.85);
            return (
              <g
                key={place.id}
                transform={`translate(${px} ${py})`}
                className="cursor-pointer"
                onClick={(ev) => {
                  if (dragRef.current.moved) return;
                  ev.stopPropagation();
                  onSelect(place);
                }}
              >
                {isSelected && (
                  <circle
                    r={r * 1.55}
                    fill={isVisited ? "rgba(52,211,153,0.28)" : "rgba(251,113,133,0.30)"}
                  />
                )}
                <circle
                  r={r}
                  fill={isDark ? "rgba(30,30,48,0.92)" : "rgba(255,255,255,0.95)"}
                  stroke={isVisited ? "#34d399" : "#fb7185"}
                  strokeWidth={(isSelected ? 2.6 : 1.9) * Math.pow(invK, 0.85)}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={r * 1.1}
                  className="pointer-events-none select-none"
                >
                  {place.emoji || (isVisited ? "📍" : "💖")}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      {/* Hover region floating pill */}
      {hoveredRegion && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-20 glass-strong rounded-full px-3.5 py-1 text-xs font-medium flex items-center gap-2 shadow-md">
          <span>{hoveredRegion.name}</span>
          {hoveredRegion.count > 0 && (
            <span className="text-emerald-600 dark:text-emerald-300 font-semibold">
              已点亮 · {hoveredRegion.count} 处
            </span>
          )}
          {hoveredRegion.wishCount > 0 && (
            <span className="text-rose-500 dark:text-rose-300">
              想去 {hoveredRegion.wishCount} 处
            </span>
          )}
          {hoveredRegion.count === 0 && hoveredRegion.wishCount === 0 && (
            <span className="opacity-55">待共同探索</span>
          )}
        </div>
      )}
    </div>
  );
});
