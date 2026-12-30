import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { apiHandler, requireUser } from "@/lib/auth";
import { openBackupJobFile } from "@/lib/backup-jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: { id: string; key: string } }
) {
  try {
    const me = await requireUser();
    const { filePath, filename, contentType } = await openBackupJobFile(me, params.id, params.key);
    const stream = createReadStream(filePath);
    const safeName = filename.replace(/[^\w.-]/g, "_");
    return new Response(Readable.toWeb(stream) as ReadableStream, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${safeName}"`,
      },
    });
  } catch (error) {
    return apiHandler(async () => {
      throw error;
    });
  }
}
