import { requiredText } from "@/lib/record-input";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { apiHandler, requireUser } from "@/lib/auth";

export async function POST(req: NextRequest) {
  return apiHandler(async () => {
    const me = await requireUser();
    const body = await req.json();
    if (body.action === "pick") {
      const list = await prisma.bottle.findMany({
        where: { coupleId: me.coupleId, pickedAt: null, authorId: { not: me.id } },
      });
      if (list.length === 0) return { picked: null };
      const pick = list[Math.floor(Math.random() * list.length)];
      const pickedAt = new Date();
      const updated = await prisma.bottle.updateMany({
        where: { id: pick.id, pickedAt: null },
        data: { pickedAt },
      });
      return { picked: updated.count ? { ...pick, pickedAt } : null };
    }
    const text = requiredText(body.text, "漂流瓶内容", 3000);
    const created = await prisma.bottle.create({
      data: { coupleId: me.coupleId, authorId: me.id, text },
    });
    return { created };
  });
}
