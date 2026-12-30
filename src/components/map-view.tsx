"use client";

import { useEffect, useRef, useState } from "react";
import type { Place } from "@/lib/storage";
import type { Map as LeafletMap, LeafletMouseEvent, LatLngTuple } from "leaflet";

type Props = {
  places: Place[];
  onPin?: (latitude: number, longitude: number) => void;
};

const CLUSTER_THRESHOLD = 25;
const CLUSTER_GRID_PX = 48;

export function MapView({ places, onPin }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [leaflet, setLeaflet] = useState<typeof import("leaflet")>();
  const [map, setMap] = useState<LeafletMap>();
  const fitted = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let instance: LeafletMap | undefined;
    import("leaflet").then(L => {
      if (cancelled || !container.current) return;
      instance = L.map(container.current).setView([35, 105], 4);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        maxZoom: 18,
      }).addTo(instance);
      setLeaflet(L);
      setMap(instance);
    });
    return () => {
      cancelled = true;
      instance?.remove();
    };
  }, []);

  useEffect(() => {
    if (!map || !onPin) return;
    const select = (e: LeafletMouseEvent) => {
      const { lat, lng } = e.latlng.wrap();
      onPin(lat, lng);
    };
    map.on("click", select);
    return () => {
      map.off("click", select);
    };
  }, [map, onPin]);

  useEffect(() => {
    if (!map || !leaflet) return;
    const group = leaflet.layerGroup().addTo(map);
    const pinned = places.filter(
      (p): p is Place & { latitude: number; longitude: number } =>
        p.latitude != null && p.longitude != null
    );

    if (!fitted.current && pinned.length) {
      map.fitBounds(
        pinned.map(p => [p.latitude, p.longitude] as LatLngTuple),
        { padding: [30, 30], maxZoom: 12 }
      );
      fitted.current = true;
    }

    const addSingleMarker = (p: Place & { latitude: number; longitude: number }) => {
      const position: LatLngTuple = [p.latitude, p.longitude];
      const icon = document.createElement("span");
      icon.style.fontSize = "24px";
      icon.textContent = p.emoji || (p.type === "visited" ? "📍" : "🌟");
      const popup = document.createElement("div");
      popup.style.whiteSpace = "pre-line";
      popup.textContent = [p.name, p.notes, p.visitDate].filter(Boolean).join("\n");
      leaflet
        .marker(position, {
          icon: leaflet.divIcon({ html: icon, className: "", iconSize: [32, 32] }),
          title: p.name,
        })
        .bindPopup(popup)
        .addTo(group);
    };

    const renderMarkers = () => {
      group.clearLayers();
      const shouldCluster = pinned.length > CLUSTER_THRESHOLD && map.getZoom() < 15;
      if (!shouldCluster) {
        pinned.forEach(addSingleMarker);
        return;
      }

      const bounds = map.getBounds().pad(0.2);
      const buckets = new Map<string, Array<Place & { latitude: number; longitude: number }>>();
      for (const p of pinned) {
        if (!bounds.contains([p.latitude, p.longitude])) continue;
        const pt = map.latLngToContainerPoint([p.latitude, p.longitude]);
        const key = `${Math.floor(pt.x / CLUSTER_GRID_PX)}:${Math.floor(pt.y / CLUSTER_GRID_PX)}`;
        const arr = buckets.get(key) ?? [];
        arr.push(p);
        buckets.set(key, arr);
      }

      for (const list of buckets.values()) {
        if (list.length === 1) {
          addSingleMarker(list[0]);
          continue;
        }
        const lat = list.reduce((s, p) => s + p.latitude, 0) / list.length;
        const lng = list.reduce((s, p) => s + p.longitude, 0) / list.length;
        const badge = document.createElement("div");
        badge.style.cssText =
          "width:36px;height:36px;border-radius:9999px;background:linear-gradient(135deg,#ff8fa3,#c084fc);color:#fff;font-weight:700;font-size:12px;display:grid;place-items:center;box-shadow:0 4px 12px rgba(255,143,163,0.5);border:2px solid rgba(255,255,255,0.85);";
        badge.textContent = String(list.length);
        const marker = leaflet.marker([lat, lng], {
          icon: leaflet.divIcon({ html: badge, className: "", iconSize: [36, 36] }),
          title: `${list.length} 个地点`,
        });
        marker.on("click", () => {
          map.setView([lat, lng], Math.min(18, map.getZoom() + 2), { animate: true });
        });
        marker.addTo(group);
      }
    };

    renderMarkers();
    let timer: ReturnType<typeof setTimeout>;
    const scheduleRender = () => {
      clearTimeout(timer);
      timer = setTimeout(renderMarkers, 80);
    };
    map.on("moveend zoomend", scheduleRender);
    return () => {
      clearTimeout(timer);
      map.off("moveend zoomend", scheduleRender);
      group.remove();
    };
  }, [places, map, leaflet]);

  return (
    <div
      ref={container}
      className="relative z-0 w-full h-[400px] sm:h-[500px] rounded-2xl overflow-hidden"
      style={{ cursor: onPin ? "crosshair" : undefined }}
    />
  );
}
