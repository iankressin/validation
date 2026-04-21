import { NextRequest } from "next/server";
import { bus } from "@/lib/state/broadcast";
import { window_ } from "@/lib/state/rolling-window";
import { DEFAULT_CHAIN_ID } from "@/lib/chains";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function sse(obj: unknown): Uint8Array {
  const s = `data: ${JSON.stringify(obj)}\n\n`;
  return new TextEncoder().encode(s);
}

export async function GET(req: NextRequest) {
  const chain = req.nextUrl.searchParams.get("chain") ?? DEFAULT_CHAIN_ID;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      // Replay recent snapshots so a new client isn't staring at an empty feed.
      const recent = window_.getSnapshots(chain).slice(-20);
      for (const snap of recent) {
        controller.enqueue(sse({ kind: "verdict", payload: snap }));
      }
      controller.enqueue(sse({ kind: "heartbeat", payload: { ts: Date.now() } }));

      const unsubscribe = bus.subscribe((ev) => {
        try {
          if (ev.kind === "verdict") {
            const payload: any = ev.payload;
            if (payload?.chain && payload.chain !== chain) return;
          }
          controller.enqueue(sse(ev));
        } catch {
          /* client went away */
        }
      });

      const hb = setInterval(() => {
        try {
          controller.enqueue(sse({ kind: "heartbeat", payload: { ts: Date.now() } }));
        } catch {
          /* ignore */
        }
      }, 15_000);

      const abort = () => {
        clearInterval(hb);
        unsubscribe();
        try {
          controller.close();
        } catch {
          /* ignore */
        }
      };
      req.signal.addEventListener("abort", abort);
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
      connection: "keep-alive",
    },
  });
}
