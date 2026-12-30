import { apiHandler, requireUser } from "@/lib/auth";
import { commitImportJob } from "@/lib/backup-jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    let expectedPreviewHash: string | undefined;
    try {
      const body = (await req.json()) as { expectedPreviewHash?: unknown };
      if (typeof body.expectedPreviewHash === "string") {
        expectedPreviewHash = body.expectedPreviewHash;
      }
    } catch {
      // 允许空 body 提交
    }
    return commitImportJob(me, params.id, expectedPreviewHash);
  });
}
