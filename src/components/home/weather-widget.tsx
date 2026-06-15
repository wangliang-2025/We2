"use client";

import { useEffect, useState } from "react";
import { GlassCard } from "@/components/ui/glass-card";
import { useI18n } from "@/i18n";
import { store } from "@/lib/storage";
import { Cloud, Sun, CloudRain, CloudSnow, MapPin } from "lucide-react";

type Weather = {
  city: string;
  temp: number;
  condition: "sunny" | "cloudy" | "rainy" | "snowy";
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
  const { t } = useI18n();
  const [data, setData] = useState<Weather[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    const fetchWeather = async () => {
      const p = store.profile.get();
      const cities = [p.cityA, p.cityB].filter(Boolean);
      if (cities.length === 0) return;
      try {
        const res = await fetch("/api/weather");
        const json = await res.json();
        if (cancelled) return;
        if (json.data?.results) {
          const valid = json.data.results.filter((r: Weather & { error?: string }) => !r.error);
          setData(valid.length ? valid : cities.map((city: string) => ({ city, temp: 20, condition: "sunny" as const, desc: "晴" })));
        }
      } catch {
        if (!cancelled) {
          setData(cities.map((city: string) => ({ city, temp: 20, condition: "cloudy" as const, desc: "多云" })));
        }
      }
    };
    fetchWeather();
    window.addEventListener("ld:storage", fetchWeather);
    return () => { cancelled = true; window.removeEventListener("ld:storage", fetchWeather); };
  }, []);

  if (!data) return <GlassCard className="h-32 animate-pulse" />;

  return (
    <GlassCard variant="strong" className="p-5">
      <div className="flex items-center gap-2 text-sm font-medium opacity-80 mb-3">
        <MapPin size={16} className="text-sky-400" />
        {t("home.weather")}
      </div>
      <div className={data.length > 2 ? "grid grid-cols-2 gap-3" : "grid grid-cols-2 gap-3"}>
        {data.slice(0, 2).map((w, i) => (
          <div key={i} className="glass-light rounded-2xl p-3 flex items-center gap-3">
            <WeatherIcon c={w.condition} />
            <div className="min-w-0">
              <div className="text-xs opacity-70 truncate">{w.city}</div>
              <div className="text-xl font-bold tabular-nums">{w.temp}°</div>
              <div className="text-[10px] opacity-60">{w.desc}</div>
            </div>
          </div>
        ))}
      </div>
    </GlassCard>
  );
}