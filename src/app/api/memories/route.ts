import { NextRequest } from "next/server";
import { apiHandler, requireUser } from "@/lib/auth";
import { MEMORY_TYPES, queryMemories, type MemoryType } from "@/lib/memories";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const sp = req.nextUrl.searchParams;
    const mode = sp.get("mode") === "onThisDay" ? "onThisDay" : "timeline";
    const typesParam = sp.get("types");
    const types = typesParam
      ? (typesParam
          .split(",")
          .map(x => x.trim())
          .filter(x => (MEMORY_TYPES as readonly string[]).includes(x)) as MemoryType[])
      : undefined;
    const yearRaw = sp.get("year");
    const monthRaw = sp.get("month");
    const limitRaw = sp.get("limit");
    const year = yearRaw && /^\d{4}$/.test(yearRaw) ? Number(yearRaw) : undefined;
    const month = monthRaw && /^\d{1,2}$/.test(monthRaw) ? Number(monthRaw) : undefined;
    const limit = limitRaw && /^\d+$/.test(limitRaw) ? Number(limitRaw) : 30;
    const cursor = sp.get("cursor");

    return queryMemories(me, { mode, types, year, month, cursor, limit });
  });
}
