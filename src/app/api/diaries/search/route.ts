import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser } from "@/lib/auth";
import { requiredText } from "@/lib/record-input";
import { homeToday } from "@/lib/calendar";

// 搜索词可能是私密内容，放在请求体里，避免写入 URL 和访问日志。
export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const { query } = await req.json();
    const q = requiredText(query, "关键词").toLowerCase();
    const today = homeToday();
    // SQLite instr 按字面匹配，% 和 _ 不会当作通配符。
    return prisma.$queryRaw<{ id: string; title: string; preview: string }[]>`
      SELECT id, title, substr(content, max(1, instr(lower(content), ${q}) - 12), 60) AS preview
      FROM Diary
      WHERE coupleId = ${me.coupleId}
        AND (privacy = 'public' OR (privacy = 'private' AND authorId = ${me.id})
          OR (privacy = 'capsule' AND unlockAt <= ${today} AND length(unlockAt) = 10))
        AND (instr(lower(title), ${q}) > 0 OR instr(lower(content), ${q}) > 0)
      ORDER BY createdAt DESC, id DESC LIMIT 30
    `;
  });
}
