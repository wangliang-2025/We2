import { NextRequest } from "next/server";
import { apiHandler, ApiError } from "@/lib/auth";
import { checkReminders } from "@/lib/reminders";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return apiHandler(async () => {
    const secret = process.env.CRON_SECRET;
    if (!secret || secret.length < 16 || request.headers.get("x-cron-secret") !== secret) {
      throw new ApiError(403, "定时任务未配置或密钥错误");
    }
    return checkReminders();
  });
}
