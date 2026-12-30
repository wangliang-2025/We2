import { NextRequest } from "next/server";
import { apiHandler, requireUser } from "@/lib/auth";
import { computeReviewReport } from "@/lib/review";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const type = req.nextUrl.searchParams.get("type");
    const period = req.nextUrl.searchParams.get("period");
    const scope = req.nextUrl.searchParams.get("scope") === "share" ? "share" : "personal";
    return computeReviewReport(me, type, period, scope);
  });
}
