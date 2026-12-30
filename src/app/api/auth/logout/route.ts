import { apiHandler, clearSession, requireUser } from "@/lib/auth";

export async function POST() {
  return apiHandler(async () => {
    await requireUser();
    await clearSession();
    return { ok: true };
  });
}
