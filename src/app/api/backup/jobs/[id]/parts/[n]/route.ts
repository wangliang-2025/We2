import { ApiError, apiHandler, requireUser } from "@/lib/auth";
import { uploadImportPart } from "@/lib/backup-jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(
  req: Request,
  { params }: { params: { id: string; n: string } }
) {
  return apiHandler(async () => {
    const me = await requireUser();
    const partNumber = Number(params.n);
    if (!Number.isInteger(partNumber) || partNumber < 1) {
      throw new ApiError(400, "分卷编号无效");
    }
    return uploadImportPart(me, params.id, partNumber, req);
  });
}
