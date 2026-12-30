import { apiHandler, requireUser } from "@/lib/auth";
import { getAIUsageSummary } from "@/lib/ai";

export const dynamic = "force-dynamic";

export async function GET() {
  return apiHandler(async () => getAIUsageSummary(await requireUser()));
}
