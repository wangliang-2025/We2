import { NextRequest } from "next/server";
import { apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function GET(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const cities = [me.couple.cityA, me.couple.cityB].filter(Boolean);
    if (cities.length === 0) return { results: [] };

    const results = await Promise.all(cities.map(async (city) => {
      try {
        const geoRes = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=zh&format=json`, { signal: AbortSignal.timeout(8000), next: { revalidate: 86400 } }
        );
        const geo = await geoRes.json();
        const loc = geo.results?.[0];
        if (!loc) return { city, error: "找不到城市" as const };

        const weatherRes = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current_weather=true&daily=temperature_2m_max,temperature_2m_min,weathercode&timezone=auto&forecast_days=1`, { signal: AbortSignal.timeout(8000), next: { revalidate: 600 } }
        );
        const weather = await weatherRes.json();
        const current = weather.current_weather;
        if (!current) return { city, error: "获取天气失败" as const };

        const code = current.weathercode;
        const condition =
          code <= 1 ? "sunny" : code <= 48 ? "cloudy" : (code >= 71 && code <= 77) || code === 85 || code === 86 ? "snowy" : "rainy";
        return {
          city,
          temp: Math.round(current.temperature),
          condition,
          desc: condition === "sunny" ? "晴" : condition === "cloudy" ? "多云" : condition === "rainy" ? "有雨" : "雪",
        };
      } catch {
        return { city, error: "获取失败" as const };
      }
    }));

    return { results };
  });
}
export const dynamic = "force-dynamic";
