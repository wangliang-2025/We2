import { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { subscribe, publish, type RealtimeEvent } from "@/lib/event-bus";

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

  publish(coupleId, { type: "status", actorId: myId, payload: { online: true, userId: myId } });

  const stream = new ReadableStream({
    start(controller) {
      let closed = false;
      const safeEnqueue = (chunk: Uint8Array) => {
        if (closed) return;
        try { controller.enqueue(chunk); } catch { closed = true; }
      };

      const send = (event: RealtimeEvent) => {
        if (event.actorId && event.actorId === myId && event.type !== "ping") return;
        safeEnqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };

      safeEnqueue(encoder.encode("retry: 5000\n\n"));
      safeEnqueue(encoder.encode(`event: hello\ndata: ${JSON.stringify({ coupleId, ts: Date.now() })}\n\n`));

      const unsubscribe = subscribe(coupleId, send);

      const pingTimer = setInterval(() => {
        send({ type: "ping", ts: Date.now() });
      }, 25000);

      req.signal.addEventListener("abort", () => {
        closed = true;
        clearInterval(pingTimer);
        unsubscribe();
        publish(coupleId, { type: "status", actorId: myId, payload: { online: false, userId: myId } });
        try { controller.close(); } catch {}
      });
    },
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
