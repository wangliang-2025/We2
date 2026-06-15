"use client";

import { useEffect, useRef, useState } from "react";
import { GlassCard } from "@/components/ui/glass-card";
import { store, type Place } from "@/lib/storage";
import { MapPin, Navigation } from "lucide-react";

export function MapView({ places }: { places: Place[] }) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !mapRef.current) return;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
      }
      const map = L.map(mapRef.current).setView([35, 105], 4);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a>',
        maxZoom: 18,
      }).addTo(map);
      mapInstanceRef.current = map;
      setReady(true);
    };
    init();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!ready || !mapInstanceRef.current) return;
    const L = (window as any).L;
    if (!L) return;
    const map = mapInstanceRef.current;
    map.eachLayer((layer: any) => { if (layer._isCustom) map.removeLayer(layer); });

    const visited = places.filter((p) => p.type === "visited");
    const wishlist = places.filter((p) => p.type === "wishlist");

    const addMarkers = (items: Place[], color: string, icon: string) => {
      items.forEach((p) => {
        const marker = L.marker([35 + Math.random() * 10, 105 + Math.random() * 15], {
          icon: L.divIcon({
            html: `<div style="font-size:24px;filter:drop-shadow(0 2px 4px rgba(0,0,0,0.3))">${p.emoji || icon}</div>`,
            className: "",
            iconSize: [32, 32],
          }),
        });
        (marker as any)._isCustom = true;
        marker.bindPopup(`<b>${p.name}</b>${p.notes ? `<br/>${p.notes}` : ""}${p.visitDate ? `<br/>${p.visitDate}` : ""}`).addTo(map);
      });
    };

    addMarkers(visited, "#10B981", "📍");
    addMarkers(wishlist, "#EC4899", "🌟");
  }, [places, ready]);

  return (
    <div ref={mapRef} className="w-full h-[400px] sm:h-[500px] rounded-2xl overflow-hidden" />
  );
}