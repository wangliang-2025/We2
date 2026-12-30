import { NextRequest } from "next/server";
import { apiHandler, requireUser } from "@/lib/auth";
import { deleteDailyAnswer, submitDailyAnswer } from "@/lib/questions";

export const dynamic = "force-dynamic";

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => {
    const me = await requireUser();
    const { content } = (await req.json()) as { content?: unknown };
    return submitDailyAnswer(me, params.id, content);
  });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  return apiHandler(async () => deleteDailyAnswer(await requireUser(), params.id));
}
