import { apiHandler, requireUser } from "@/lib/auth";
import { snapshot, signature, verifyBackup, restoreBackup } from "@/lib/backup";

export const dynamic = "force-dynamic";

export async function GET() {
  return apiHandler(async () => {
    const data = await snapshot(await requireUser());
    return { ...data, signature: signature(data).toString("hex") };
  });
}

export async function POST(req: Request) {
  return apiHandler(async () => {
    const me = await requireUser();
    return restoreBackup(me, verifyBackup(me, await req.json()), { mode: "json" });
  });
}
