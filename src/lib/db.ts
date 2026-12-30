import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  prismaPragmasInit?: boolean;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

// 开启 WAL 与 busy_timeout 降低并发读写锁冲突（容错忽略特殊或只读连接）。
if (!globalForPrisma.prismaPragmasInit && typeof process !== "undefined" && process.env.NEXT_PHASE !== "phase-production-build") {
  globalForPrisma.prismaPragmasInit = true;
  void prisma.$queryRawUnsafe("PRAGMA busy_timeout = 5000;").catch(() => {});
  void prisma.$queryRawUnsafe("PRAGMA journal_mode = WAL;").catch(() => {});
}
