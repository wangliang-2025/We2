import { apiHandler, requireUser } from "@/lib/auth";
import { cancelBackupJob, getBackupJob } from "@/lib/backup-jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    return getBackupJob(me, params.id);
  });
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    return cancelBackupJob(me, params.id);
  });
}
