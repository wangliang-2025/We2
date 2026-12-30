import { apiHandler, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { requiredText } from "@/lib/record-input";

export async function POST(req: Request) {
  return apiHandler(async () => {
    const me = await requireUser();
    const query = requiredText((await req.json()).query, "关键词").toLowerCase();
    return prisma.$queryRaw`SELECT id, caption, location, album FROM Photo
      WHERE coupleId = ${me.coupleId} AND (instr(lower(caption), ${query}) > 0
        OR instr(lower(location), ${query}) > 0 OR instr(lower(album), ${query}) > 0)
      ORDER BY createdAt DESC, id DESC LIMIT 30`;
  });
}
