import { NextRequest } from "next/server";
import { apiHandler, requireUser } from "@/lib/auth";
import { searchPresetPlaces, type GeoSuggestion } from "@/lib/geo/places-presets";

type OpenMeteoResult = {
  name?: string;
  country?: string;
  admin1?: string;
  latitude?: number;
  longitude?: number;
};

export async function GET(req: NextRequest) {
  return apiHandler(async () => {
    await requireUser();
    const q = (req.nextUrl.searchParams.get("q") || "").trim().slice(0, 60);
    if (!q) return { results: [] as GeoSuggestion[] };

    const local = searchPresetPlaces(q, 6);
    const merged: GeoSuggestion[] = [...local];

    // Augment with Open-Meteo Geocoding when fewer than 5 local hits (with short timeout & graceful fallback)
    if (merged.length < 5) {
      try {
        const res = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=zh&format=json`,
          { signal: AbortSignal.timeout(4000), next: { revalidate: 86400 } }
        );
        if (res.ok) {
          const data = (await res.json()) as { results?: OpenMeteoResult[] };
          for (const item of data.results ?? []) {
            if (typeof item.latitude !== "number" || typeof item.longitude !== "number" || !item.name) continue;
            const duplicate = merged.some(
              (m) =>
                Math.abs(m.latitude - item.latitude!) < 0.15 &&
                Math.abs(m.longitude - item.longitude!) < 0.15
            );
            if (duplicate) continue;
            const parts = [item.country, item.admin1].filter(Boolean);
            merged.push({
              name: item.name,
              subtitle: parts.join(" · ") || `${item.latitude.toFixed(2)}, ${item.longitude.toFixed(2)}`,
              latitude: Number(item.latitude.toFixed(4)),
              longitude: Number(item.longitude.toFixed(4)),
              emoji: "📍",
              country: item.country,
            });
            if (merged.length >= 6) break;
          }
        }
      } catch {
        // Offline or network timeout — local curated hits still return instantly
      }
    }

    return { results: merged.slice(0, 6) };
  });
}

export const dynamic = "force-dynamic";
