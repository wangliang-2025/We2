import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { createExportJob, createImportJob, listBackupJobs } from "@/lib/backup-jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return apiHandler(async () => {
    const me = await requireUser();
    return listBackupJobs(me);
  });
}

export async function POST(req: Request) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = (await req.json()) as Record<string, unknown>;
    if (body.kind === "export") {
      const partSizeMiB = body.partSizeMiB === 50 ? 50 : 100;
      return createExportJob(me, partSizeMiB);
    }
    if (body.kind === "import") {
      return createImportJob(me, body.manifest);
    }
    throw new ApiError(400, "不支持的备份任务类型");
  });
}
