import { subscribeToRun } from '@/lib/runRegistry';
import type { TransitionLogEntry } from '@/lib/types';

// The Engineering Timeline's live data source (Section 12) — every real transition
// RunLogger emits, streamed to the browser as it happens via Server-Sent Events. Never
// a simulated delay: this route only ever forwards genuine events already recorded by
// runRegistry (itself only ever fed by the real pipeline's onTransition callback).
export async function GET(_request: Request, { params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;

  let unsubscribe: (() => void) | undefined;

  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      const send = (event: string, data: unknown): void => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      unsubscribe = subscribeToRun(
        runId,
        (entry: TransitionLogEntry) => send('transition', entry),
        () => {
          send('done', {});
          controller.close();
        },
      );
    },
    cancel() {
      // The client disconnected — stop forwarding further events for this subscriber.
      unsubscribe?.();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
