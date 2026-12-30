import { apiHandler, requireUser } from "@/lib/auth";
import { estimateBackup } from "@/lib/backup-jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    return estimateBackup(me);
  });
}
