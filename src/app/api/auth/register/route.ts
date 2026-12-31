import { normalizeEmail, findAccount, getSecret } from "@/lib/auth";
import { homeToday, isDateOnly } from "@/lib/calendar";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import {
  apiHandler,
  createSession,
  generateInviteCode,
  hashPassword,
  ApiError,
} from "@/lib/auth";
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library";
import { clientIp, consumeRateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    getSecret();
    const { email, password, name, startDate, cityA, cityB } = await req.json();

    if (!email || !password || !name) {
      throw new ApiError(400, "邮箱、密码、昵称必填");
    }
    if (typeof name !== "string" || !name.trim()) throw new ApiError(400, "昵称必填");
    const address = normalizeEmail(email);
    const ip = clientIp(req);
    if (!consumeRateLimit(`register:email:${address}`, 5, 60_000) || !consumeRateLimit(`register:ip:${ip}`, 60, 60_000)) {
      throw new ApiError(429, "操作过于频繁，请 1 分钟后重试");
    }
    if (typeof password !== "string" || password.length < 6) {
      throw new ApiError(400, "密码至少 6 位");
    }

    if (startDate && !isDateOnly(startDate)) throw new ApiError(400, "日期无效");
    if (await findAccount(address)) throw new ApiError(409, "这个邮箱已经注册过了");
    const inviteCode = generateInviteCode();
    const passwordHash = await hashPassword(password);

    try {
      const couple = await prisma.couple.create({
        data: {
          inviteCode,
          inviteExpiresAt: new Date(Date.now() + 7 * 86400000),
          startDate: startDate || homeToday(),
          cityA: cityA || "北京",
          cityB: cityB || "上海",
          users: {
            create: {
              email: address,
              passwordHash,
              name: name.trim(),
              role: "you",
              avatar: "🐰",
            },
          },
        },
        include: { users: true },
      });

      const user = couple.users[0];
      if (!user) throw new ApiError(500, "创建用户失败");
      await createSession({ userId: user.id, coupleId: couple.id, role: "you", tokenVersion: user.tokenVersion });

      return {
        user: { id: user.id, name: user.name, email: user.email },
        couple: { id: couple.id, inviteCode: couple.inviteCode },
      };
    } catch (err) {
      if (err instanceof PrismaClientKnownRequestError && err.code === "P2002") {
        throw new ApiError(409, "这个邮箱已经注册过了");
      }
      if (err instanceof ApiError) throw err;
      throw err;
    }
  });
}
