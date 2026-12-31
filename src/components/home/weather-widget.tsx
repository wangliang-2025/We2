"use client";

import { useEffect, useState } from "react";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { store } from "@/lib/storage";
import { Cloud, Sun, CloudRain, CloudSnow, MapPin } from "lucide-react";

type Weather = {
  city: string;
  temp?: number;
  condition?: "sunny" | "cloudy" | "rainy" | "snowy";
  desc: string;
};

function WeatherIcon({ c }: { c: Weather["condition"] }) {
  const cls = "w-8 h-8";
  if (c === "sunny") return <Sun className={`${cls} text-amber-400`} />;
  if (c === "cloudy") return <Cloud className={`${cls} text-slate-400`} />;
  if (c === "rainy") return <CloudRain className={`${cls} text-sky-400`} />;
  return <CloudSnow className={`${cls} text-cyan-300`} />;
}

export function WeatherWidget() {
  const { t, locale } = useI18n();
  const en = locale === "en";
  const [data, setData] = useState<Weather[] | null>(null);

  useEffect(() => {
    let lastKey = "";
    let lastFetch = 0;
    let controller: AbortController | undefined;
    const fetchWeather = async () => {
      const { cityA, cityB } = store.profile.get();
      const cities = [cityA, cityB].filter(Boolean);
      const key = JSON.stringify(cities);
      if (key === lastKey && Date.now() - lastFetch < 600000) return;
      lastKey = key;
      lastFetch = Date.now();
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      const unavailable = cities.map(city => ({ city, desc: en ? "Unavailable" : "暂时无法获取" }));
      try {
        const res = await fetch("/api/weather", { signal });
        const json = await res.json();
        if (signal.aborted) return;
        const results = json.data?.results;
        setData(unavailable.map((fallback, i) => results?.[i]?.temp != null ? results[i] : fallback));
      } catch {
        if (!signal.aborted) setData(unavailable);
      }
    };
    fetchWeather();
    window.addEventListener("ld:storage", fetchWeather);
    return () => { controller?.abort(); window.removeEventListener("ld:storage", fetchWeather); };
  }, [en]);

  if (!data) return <div className="h-32 rounded-3xl glass-skeleton" aria-busy="true" />;

  return (
    <GlassCard variant="strong" className="p-5">
      <div className="flex items-center gap-2 text-sm font-medium opacity-80 mb-3">
        <MapPin size={16} className="text-sky-400" />
        {t("home.weather")}
      </div>
      <div className="grid grid-cols-2 gap-3">
        {data.slice(0, 2).map((w, i) => (
          <div key={i} className="glass-light rounded-2xl p-3 flex items-center gap-3">
            {w.condition ? <WeatherIcon c={w.condition} /> : <Cloud className="w-8 h-8 opacity-40" />}
            <div className="min-w-0">
              <div className="text-xs opacity-70 truncate">{w.city}</div>
              <div className="text-xl font-bold tabular-nums">{w.temp == null ? "—" : w.temp + "°"}</div>
              <div className="text-[10px] opacity-60">{w.desc}</div>
            </div>
          </div>
        ))}
      </div>
    </GlassCard>
  );
}