"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { Place } from "@/lib/storage";
import { buildCurvedArc } from "@/lib/geo/places-presets";
import type { Map as MapLibreMap, Marker as MapLibreMarker, StyleSpecification } from "maplibre-gl";

export type VectorStyleKey = "pastel" | "voyager" | "midnight" | "china";
export type ProjectionMode = "globe" | "mercator";

export type VectorMapHandle = {
  flyTo: (lat: number, lng: number, zoom?: number) => void;
  fitAll: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resize: () => void;
};

type Props = {
  places: Place[];
  styleKey: VectorStyleKey;
  projection: ProjectionMode;
  showArcs: boolean;
  isDark: boolean;
  selectedId: string | null;
  pinning: boolean;
  onSelect: (place: Place | null) => void;
  onPin?: (latitude: number, longitude: number) => void;
  onAutoFallback?: () => void;
};

const CLUSTER_THRESHOLD = 25;
const CLUSTER_GRID_PX = 52;

const OPENFREEMAP_POSITRON = "https://tiles.openfreemap.org/styles/positron";

function buildRasterStyle(key: Exclude<VectorStyleKey, "pastel">, isDark: boolean): StyleSpecification {
  if (key === "china") {
    return {
      version: 8,
      sources: {
        amap: {
          type: "raster",
          tiles: [
            "https://webrd01.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x={x}&y={y}&z={z}",
            "https://webrd02.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x={x}&y={y}&z={z}",
            "https://webrd03.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x={x}&y={y}&z={z}",
            "https://webrd04.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=2&style=8&x={x}&y={y}&z={z}",
          ],
          tileSize: 256,
          maxzoom: 18,
          attribution: "© 高德地图",
        },
      },
      layers: [
        {
          id: "amap-base",
          type: "raster",
          source: "amap",
          paint: isDark
            ? {
                "raster-fade-duration": 220,
                "raster-brightness-max": 0.72,
                "raster-contrast": 0.14,
                "raster-saturation": -0.35,
              }
            : {
                "raster-fade-duration": 220,
                "raster-saturation": -0.22,
                "raster-brightness-min": 0.05,
                "raster-contrast": -0.04,
              },
        },
      ],
    };
  }

  if (key === "voyager") {
    return {
      version: 8,
      sources: {
        cartoVoyager: {
          type: "raster",
          tiles: [
            "https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png",
            "https://b.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png",
            "https://c.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png",
            "https://d.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png",
          ],
          tileSize: 256,
          maxzoom: 19,
          attribution: "© OpenStreetMap · © CARTO",
        },
      },
      layers: [
        {
          id: "carto-voyager",
          type: "raster",
          source: "cartoVoyager",
          paint: {
            "raster-fade-duration": 220,
            "raster-saturation": -0.06,
            "raster-brightness-min": 0.03,
          },
        },
      ],
    };
  }

  // Fallback raster dark (unused when midnight uses OpenFreeMap vector)
  return {
    version: 8,
    sources: {
      cartoDark: {
        type: "raster",
        tiles: [
          "https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png",
          "https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png",
        ],
        tileSize: 256,
        maxzoom: 19,
        attribution: "© OpenStreetMap · © CARTO",
      },
    },
    layers: [{ id: "carto-dark", type: "raster", source: "cartoDark" }],
  };
}

/** Recolor OpenFreeMap Positron vector layers into We2's dreamy pastel or starry midnight palette */
function applyVectorThemePalette(map: MapLibreMap, mode: "pastel" | "midnight") {
  const style = map.getStyle();
  if (!style?.layers) return;
  const dark = mode === "midnight";
  for (const layer of style.layers) {
    const id = layer.id.toLowerCase();
    try {
      if (layer.type === "background") {
        map.setPaintProperty(layer.id, "background-color", dark ? "#14162b" : "#fdf7f8");
      } else if (layer.type === "fill") {
        if (id.includes("water")) {
          map.setPaintProperty(layer.id, "fill-color", dark ? "#0a0f24" : "#d8ecff");
        } else if (id.includes("park") || id.includes("wood") || id.includes("grass") || id.includes("green")) {
          map.setPaintProperty(layer.id, "fill-color", dark ? "#162632" : "#dff6eb");
        } else if (id.includes("building")) {
          map.setPaintProperty(layer.id, "fill-color", dark ? "#1f2240" : "#f4eaee");
        } else if (id.includes("land") || id.includes("residential") || id.includes("urban")) {
          map.setPaintProperty(layer.id, "fill-color", dark ? "#181a33" : "#fcf4f6");
        }
      } else if (layer.type === "line") {
        if (id.includes("waterway") || id.includes("river")) {
          map.setPaintProperty(layer.id, "line-color", dark ? "#162244" : "#c4e2ff");
        } else if (id.includes("boundary") || id.includes("border") || id.includes("admin")) {
          map.setPaintProperty(layer.id, "line-color", dark ? "rgba(192,132,252,0.34)" : "#e4c5d5");
        } else if (id.includes("motorway") || id.includes("trunk") || id.includes("primary")) {
          map.setPaintProperty(layer.id, "line-color", dark ? "#3b2c59" : "#ffdbe4");
        } else if (id.includes("road") || id.includes("street") || id.includes("highway")) {
          map.setPaintProperty(layer.id, "line-color", dark ? "#272a4a" : "#ffffff");
        }
      } else if (layer.type === "symbol" && id.includes("label")) {
        map.setPaintProperty(layer.id, "text-color", dark ? "#d8daf0" : "#6e5a6b");
        map.setPaintProperty(layer.id, "text-halo-color", dark ? "rgba(12,14,30,0.9)" : "rgba(255,252,253,0.92)");
      }
    } catch {
      // Ignore individual layer properties not matching expression shape
    }
  }
}

function applyAtmosphere(map: MapLibreMap, projection: ProjectionMode, isDark: boolean) {
  try {
    map.setProjection({ type: projection });
  } catch {}
  try {
    map.setSky(
      isDark
        ? {
            "sky-color": "#0b0d1f",
            "horizon-color": "#261b47",
            "fog-color": "#141129",
            "sky-horizon-blend": 0.55,
            "horizon-fog-blend": 0.5,
            "fog-ground-blend": 0.45,
            "atmosphere-blend": 0.85,
          }
        : {
            "sky-color": "#fce7f3",
            "horizon-color": "#dbeafe",
            "fog-color": "#fff5f8",
            "sky-horizon-blend": 0.55,
            "horizon-fog-blend": 0.5,
            "fog-ground-blend": 0.45,
            "atmosphere-blend": 0.72,
          }
    );
  } catch {}
}

function buildArcsGeoJson(places: Place[]) {
  const visited = places
    .filter(
      (p): p is Place & { latitude: number; longitude: number } =>
        p.type === "visited" && p.latitude != null && p.longitude != null
    )
    .sort((a, b) => {
      const ka = a.visitDate || "9999";
      const kb = b.visitDate || "9999";
      return ka.localeCompare(kb);
    });

  const features = [];
  for (let i = 0; i < visited.length - 1; i++) {
    const from: [number, number] = [visited[i].longitude, visited[i].latitude];
    const to: [number, number] = [visited[i + 1].longitude, visited[i + 1].latitude];
    const coords = buildCurvedArc(from, to, 40);
    features.push({
      type: "Feature" as const,
      properties: { order: i },
      geometry: {
        type: "LineString" as const,
        coordinates: coords,
      },
    });
  }
  return {
    type: "FeatureCollection" as const,
    features,
  };
}

export const VectorGlobeMap = forwardRef<VectorMapHandle, Props>(function VectorGlobeMap(
  {
    places,
    styleKey,
    projection,
    showArcs,
    isDark,
    selectedId,
    pinning,
    onSelect,
    onPin,
    onAutoFallback,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const libRef = useRef<typeof import("maplibre-gl") | null>(null);
  const markersRef = useRef<MapLibreMarker[]>([]);
  const fittedRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [styleLoadedTick, setStyleLoadedTick] = useState(0);

  // Keep fresh refs for event handlers
  const propsRef = useRef({ places, showArcs, isDark, projection, styleKey, pinning, onPin, onSelect, onAutoFallback });
  propsRef.current = { places, showArcs, isDark, projection, styleKey, pinning, onPin, onSelect, onAutoFallback };

  const fitToPlaces = (map: MapLibreMap, lib: typeof import("maplibre-gl"), list: Place[]) => {
    const pinned = list.filter(
      (p): p is Place & { latitude: number; longitude: number } =>
        p.latitude != null && p.longitude != null
    );
    if (pinned.length === 0) {
      map.flyTo({ center: [106, 34], zoom: 3.3, pitch: 0, bearing: 0, duration: 900 });
      return;
    }
    if (pinned.length === 1) {
      map.flyTo({
        center: [pinned[0].longitude, pinned[0].latitude],
        zoom: 7.5,
        pitch: propsRef.current.projection === "mercator" ? 20 : 0,
        duration: 1000,
      });
      return;
    }
    const bounds = new lib.LngLatBounds();
    for (const p of pinned) bounds.extend([p.longitude, p.latitude]);
    map.fitBounds(bounds, {
      padding: { top: 84, bottom: 96, left: 60, right: 60 },
      maxZoom: 11,
      duration: 1000,
    });
  };

  useImperativeHandle(ref, () => ({
    flyTo(lat: number, lng: number, zoom?: number) {
      const map = mapRef.current;
      if (!map) return;
      map.flyTo({
        center: [lng, lat],
        zoom: zoom ?? Math.max(map.getZoom(), 8.8),
        pitch: propsRef.current.projection === "mercator" ? 28 : 10,
        speed: 1.35,
        curve: 1.45,
        essential: true,
      });
    },
    fitAll() {
      if (mapRef.current && libRef.current) {
        fitToPlaces(mapRef.current, libRef.current, propsRef.current.places);
      }
    },
    zoomIn() {
      mapRef.current?.zoomIn({ duration: 260 });
    },
    zoomOut() {
      mapRef.current?.zoomOut({ duration: 260 });
    },
    resize() {
      mapRef.current?.resize();
    },
  }));

  // Initialize MapLibre once
  useEffect(() => {
    let cancelled = false;
    let instance: MapLibreMap | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

    import("maplibre-gl").then((mod) => {
      if (cancelled || !containerRef.current) return;
      const maplibregl = mod;
      maplibregl.setWorkerUrl("/maplibre-gl-worker.js");
      libRef.current = maplibregl;

      const isVectorStyle = (k: VectorStyleKey) => k === "pastel" || k === "midnight";
      const initialStyle = isVectorStyle(propsRef.current.styleKey)
        ? OPENFREEMAP_POSITRON
        : buildRasterStyle(propsRef.current.styleKey as Exclude<VectorStyleKey, "pastel">, propsRef.current.isDark);

      instance = new maplibregl.Map({
        container: containerRef.current,
        style: initialStyle,
        center: [106, 34],
        zoom: 3.2,
        maxZoom: 18,
        minZoom: 1.1,
        attributionControl: false,
        dragRotate: true,
        pitchWithRotate: true,
      });

      instance.addControl(
        new maplibregl.AttributionControl({ compact: true }),
        "bottom-left"
      );

      let vectorSucceeded = !isVectorStyle(propsRef.current.styleKey);

      const syncArcsOnMap = (m: MapLibreMap) => {
        try {
          const data = propsRef.current.showArcs
            ? buildArcsGeoJson(propsRef.current.places)
            : { type: "FeatureCollection" as const, features: [] };
          const existing = m.getSource("we2-arcs") as { setData: (d: unknown) => void } | undefined;
          if (existing) {
            existing.setData(data);
          } else {
            m.addSource("we2-arcs", { type: "geojson", data });
          }
          const darkArc = propsRef.current.isDark || propsRef.current.styleKey === "midnight";
          if (!m.getLayer("we2-arcs-glow")) {
            m.addLayer({
              id: "we2-arcs-glow",
              type: "line",
              source: "we2-arcs",
              layout: { "line-cap": "round", "line-join": "round" },
              paint: {
                "line-color": darkArc ? "#f472b6" : "#ff8fa3",
                "line-width": 6,
                "line-opacity": darkArc ? 0.34 : 0.26,
                "line-blur": 4,
              },
            });
          }
          if (!m.getLayer("we2-arcs-dash")) {
            m.addLayer({
              id: "we2-arcs-dash",
              type: "line",
              source: "we2-arcs",
              layout: { "line-cap": "round", "line-join": "round" },
              paint: {
                "line-color": darkArc ? "#fda4af" : "#f43f5e",
                "line-width": 2.4,
                "line-opacity": 0.92,
                "line-dasharray": [2.2, 1.8],
              },
            });
          }
        } catch {
          // Style still initializing; will retry on next style.load / idle
        }
      };

      const handleStyleLoad = () => {
        if (!instance || cancelled) return;
        setReady(true);
        const curStyle = propsRef.current.styleKey;
        if (curStyle === "pastel" || curStyle === "midnight") {
          vectorSucceeded = true;
          applyVectorThemePalette(instance, curStyle);
        }
        applyAtmosphere(
          instance,
          propsRef.current.projection,
          propsRef.current.isDark || curStyle === "midnight"
        );
        syncArcsOnMap(instance);
        setStyleLoadedTick((n) => n + 1);
      };

      instance.on("style.load", handleStyleLoad);
      instance.on("load", () => {
        if (cancelled || !instance) return;
        setReady(true);
        syncArcsOnMap(instance);
        if (!fittedRef.current) {
          const pinned = propsRef.current.places.filter(
            (p) => p.latitude != null && p.longitude != null
          );
          if (pinned.length > 0) {
            fitToPlaces(instance, maplibregl, propsRef.current.places);
          }
          fittedRef.current = true;
        }
      });

      instance.on("error", () => {
        if (!vectorSucceeded && isVectorStyle(propsRef.current.styleKey)) {
          vectorSucceeded = true;
          propsRef.current.onAutoFallback?.();
        }
      });

      if (isVectorStyle(propsRef.current.styleKey)) {
        fallbackTimer = setTimeout(() => {
          if (!vectorSucceeded && !cancelled && isVectorStyle(propsRef.current.styleKey)) {
            vectorSucceeded = true;
            propsRef.current.onAutoFallback?.();
          }
        }, 7000);
      }

      instance.on("click", (e) => {
        if (propsRef.current.pinning && propsRef.current.onPin) {
          const lngLat = e.lngLat.wrap();
          propsRef.current.onPin(Number(lngLat.lat.toFixed(5)), Number(lngLat.lng.toFixed(5)));
          return;
        }
        propsRef.current.onSelect(null);
      });

      mapRef.current = instance;
    });

    return () => {
      cancelled = true;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      instance?.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch map style reactively
  const prevStyleRef = useRef<{ styleKey: VectorStyleKey; isDark: boolean } | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (
      prevStyleRef.current &&
      prevStyleRef.current.styleKey === styleKey &&
      (styleKey !== "china" || prevStyleRef.current.isDark === isDark)
    ) {
      return;
    }
    const wasVector = prevStyleRef.current?.styleKey === "pastel" || prevStyleRef.current?.styleKey === "midnight";
    const nowVector = styleKey === "pastel" || styleKey === "midnight";
    const isInitial = prevStyleRef.current === null;
    prevStyleRef.current = { styleKey, isDark };
    if (isInitial) return;

    // Instant palette swap between Pastel <-> Midnight vector styles without reloading tiles!
    if (wasVector && nowVector && map.isStyleLoaded()) {
      applyVectorThemePalette(map, styleKey);
      applyAtmosphere(map, projection, isDark || styleKey === "midnight");
      setStyleLoadedTick((n) => n + 1);
      return;
    }

    const nextStyle = nowVector
      ? OPENFREEMAP_POSITRON
      : buildRasterStyle(styleKey as Exclude<VectorStyleKey, "pastel">, isDark);
    map.setStyle(nextStyle);
  }, [styleKey, isDark, projection]);

  // Switch 3D Globe / Flat Mercator projection & sky reactively
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    applyAtmosphere(map, projection, isDark || styleKey === "midnight");
  }, [projection, isDark, styleKey, styleLoadedTick]);

  // Render GPU Journey Arcs layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    try {
      const data = showArcs ? buildArcsGeoJson(places) : { type: "FeatureCollection" as const, features: [] };
      const existing = map.getSource("we2-arcs") as { setData: (d: unknown) => void } | undefined;

      if (existing) {
        existing.setData(data);
      } else if (map.getStyle()) {
        map.addSource("we2-arcs", { type: "geojson", data });
      }

      const darkArc = isDark || styleKey === "midnight";
      if (!map.getLayer("we2-arcs-glow") && map.getSource("we2-arcs")) {
        map.addLayer({
          id: "we2-arcs-glow",
          type: "line",
          source: "we2-arcs",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": darkArc ? "#f472b6" : "#ff8fa3",
            "line-width": 6,
            "line-opacity": darkArc ? 0.34 : 0.26,
            "line-blur": 4,
          },
        });
      }
      if (!map.getLayer("we2-arcs-dash") && map.getSource("we2-arcs")) {
        map.addLayer({
          id: "we2-arcs-dash",
          type: "line",
          source: "we2-arcs",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": darkArc ? "#fda4af" : "#f43f5e",
            "line-width": 2.4,
            "line-opacity": 0.92,
            "line-dasharray": [2.2, 1.8],
          },
        });
      }
    } catch {
      // Retry automatically when style.load fires
    }
  }, [places, showArcs, isDark, styleKey, styleLoadedTick, ready]);

  // Render Liquid Glass Markers with screen-space clustering
  useEffect(() => {
    const map = mapRef.current;
    const lib = libRef.current;
    if (!map || !lib) return;

    const pinned = places.filter(
      (p): p is Place & { latitude: number; longitude: number } =>
        p.latitude != null && p.longitude != null
    );

    const clearMarkers = () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
    };

    const addPlaceMarker = (p: Place & { latitude: number; longitude: number }) => {
      const isSelected = p.id === selectedId;
      const root = document.createElement("button");
      root.type = "button";
      root.className = [
        "we2-map-pin",
        p.type === "visited" ? "we2-map-pin--visited" : "we2-map-pin--wish",
        isSelected ? "we2-map-pin--selected" : "",
      ]
        .filter(Boolean)
        .join(" ");
      root.setAttribute("aria-label", p.name);

      const pulse = document.createElement("span");
      pulse.className = "we2-map-pin-pulse";
      root.appendChild(pulse);

      const bubble = document.createElement("span");
      bubble.className = "we2-map-pin-bubble";
      bubble.textContent = p.emoji || (p.type === "visited" ? "📍" : "💖");
      root.appendChild(bubble);

      const label = document.createElement("span");
      label.className = "we2-map-pin-label";
      label.textContent = p.name;
      root.appendChild(label);

      root.addEventListener("click", (ev) => {
        ev.stopPropagation();
        propsRef.current.onSelect(p);
        map.flyTo({
          center: [p.longitude, p.latitude],
          zoom: Math.max(map.getZoom(), 8.2),
          pitch: propsRef.current.projection === "mercator" ? 28 : 10,
          speed: 1.3,
          curve: 1.4,
          essential: true,
        });
      });

      const marker = new lib.Marker({ element: root, anchor: "bottom" })
        .setLngLat([p.longitude, p.latitude])
        .addTo(map);
      markersRef.current.push(marker);
    };

    const renderMarkers = () => {
      clearMarkers();
      const shouldCluster = pinned.length > CLUSTER_THRESHOLD && map.getZoom() < 13.5;
      if (!shouldCluster) {
        pinned.forEach(addPlaceMarker);
        return;
      }

      const buckets = new Map<string, Array<Place & { latitude: number; longitude: number }>>();
      for (const p of pinned) {
        const pt = map.project([p.longitude, p.latitude]);
        const key = `${Math.floor(pt.x / CLUSTER_GRID_PX)}:${Math.floor(pt.y / CLUSTER_GRID_PX)}`;
        const arr = buckets.get(key) ?? [];
        arr.push(p);
        buckets.set(key, arr);
      }

      for (const list of buckets.values()) {
        if (list.length === 1) {
          addPlaceMarker(list[0]);
          continue;
        }
        const lat = list.reduce((s, p) => s + p.latitude, 0) / list.length;
        const lng = list.reduce((s, p) => s + p.longitude, 0) / list.length;
        const badge = document.createElement("button");
        badge.type = "button";
        badge.className = "we2-map-cluster";
        badge.textContent = String(list.length);
        badge.title = `${list.length} 个足迹`;
        badge.addEventListener("click", (ev) => {
          ev.stopPropagation();
          map.flyTo({
            center: [lng, lat],
            zoom: Math.min(16, map.getZoom() + 2.4),
            duration: 600,
          });
        });
        const marker = new lib.Marker({ element: badge, anchor: "center" })
          .setLngLat([lng, lat])
          .addTo(map);
        markersRef.current.push(marker);
      }
    };

    renderMarkers();
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(renderMarkers, 90);
    };
    map.on("zoomend", schedule);
    map.on("moveend", schedule);

    return () => {
      clearTimeout(timer);
      map.off("zoomend", schedule);
      map.off("moveend", schedule);
      clearMarkers();
    };
  }, [places, selectedId, ready]);

  // Fit on initial pinned places load
  useEffect(() => {
    if (!ready || fittedRef.current || !mapRef.current || !libRef.current) return;
    const pinned = places.filter((p) => p.latitude != null && p.longitude != null);
    if (pinned.length > 0) {
      fitToPlaces(mapRef.current, libRef.current, places);
      fittedRef.current = true;
    }
  }, [places, ready]);

  const showCosmicBg = projection === "globe";
  const darkVisual = isDark || styleKey === "midnight";

  return (
    <div
      className={
        showCosmicBg
          ? darkVisual
            ? "relative w-full h-full we2-globe-sky-dark"
            : "relative w-full h-full we2-globe-sky-light"
          : darkVisual
            ? "relative w-full h-full bg-[#111325]"
            : "relative w-full h-full bg-[#fdf6f8]"
      }
    >
      <div
        ref={containerRef}
        className={isDark && styleKey === "china" ? "w-full h-full we2-amap-dark" : "w-full h-full"}
        style={{ cursor: pinning ? "crosshair" : undefined }}
      />
      {!ready && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="glass-strong rounded-full px-4 py-2 text-xs font-medium opacity-80 flex items-center gap-2">
            <span className="inline-block w-2 h-2 rounded-full bg-rose-400 animate-ping" />
            <span>正在渲染 60fps 浪漫地图…</span>
          </div>
        </div>
      )}
    </div>
  );
});
