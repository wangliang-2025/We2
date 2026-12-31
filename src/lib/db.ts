import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  prismaPragmasPromise?: Promise<void>;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

async function initSQLitePragmas() {
  const pragmas = [
    "PRAGMA busy_timeout = 5000;",
    "PRAGMA journal_mode = WAL;",
    "PRAGMA synchronous = NORMAL;",
    "PRAGMA foreign_keys = ON;",
    "PRAGMA temp_store = MEMORY;",
    "PRAGMA cache_size = -16000;",
  ];
  for (const sql of pragmas) {
    await prisma.$queryRawUnsafe(sql).catch(() => {});
  }
}

// 开启 WAL、外键与并发参数（容错忽略构建期或只读连接）。
if (!globalForPrisma.prismaPragmasPromise && typeof process !== "undefined" && process.env.NEXT_PHASE !== "phase-production-build") {
  globalForPrisma.prismaPragmasPromise = initSQLitePragmas();
}

export async function ensureDbReady() {
  if (globalForPrisma.prismaPragmasPromise) {
    await globalForPrisma.prismaPragmasPromise;
  }
}
