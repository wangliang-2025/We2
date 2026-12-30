import { NextRequest } from "next/server";
import { apiHandler, requireUser } from "@/lib/auth";
import { getCalendarMonth } from "@/lib/calendar-events";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const month = req.nextUrl.searchParams.get("month");
    return getCalendarMonth(me, month);
  });
}
