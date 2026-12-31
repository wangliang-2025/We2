import { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { subscribe, connect, type RealtimeEvent } from "@/lib/event-bus";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return new Response("Unauthorized", { status: 401 });
  }

  const encoder = new TextEncoder();
  const coupleId = user.coupleId;
  const myId = user.id;

  let cleanup: () => void;

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      const { partnerOnline, disconnect } = connect(coupleId, myId, () => cleanup?.());
      const safeEnqueue = (chunk: Uint8Array) => {
        if (closed) return;
        try { controller.enqueue(chunk); } catch { cleanup?.(); }
      };

      const send = (event: RealtimeEvent) => {
        if (event.type === "revoke") {
          if (!event.actorId || event.actorId === myId) cleanup();
          return;
        }
        if (event.payload?.notifyTo && event.payload.notifyTo !== myId) return;
        if (event.actorId === myId && (event.type === "draw" || event.type === "status" && event.payload?.online !== undefined)) return;
        safeEnqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };

      safeEnqueue(encoder.encode("retry: 5000\n\n"));
      safeEnqueue(encoder.encode(`event: hello\ndata: ${JSON.stringify({ coupleId, partnerOnline, ts: Date.now() })}\n\n`));

      const unsubscribe = subscribe(coupleId, send);

      const pingTimer = setInterval(async () => {
        const current = await prisma.user.findUnique({
          where: { id: myId }, select: { tokenVersion: true },
        }).catch(() => null);
        if (!current || current.tokenVersion !== user.tokenVersion) return cleanup();
        send({ type: "ping", ts: Date.now() });
      }, 25000);

      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(pingTimer);
        unsubscribe();
        disconnect();
        req.signal.removeEventListener("abort", cleanup);
        try { controller.close(); } catch {}
      };
      req.signal.addEventListener("abort", cleanup);
      if (req.signal.aborted) cleanup();
    },
    cancel() { cleanup(); },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
