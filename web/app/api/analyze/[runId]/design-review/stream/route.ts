import { subscribeToDesignReview } from '@/lib/designReviewRegistry';
import type { DesignReviewCategoryEvent } from '@/lib/types';

// The Design Review Progress Panel's live data source — every real category
// started/completed/failed event and streamed reasoning delta, forwarded as it
// happens (Additional Product Requirement #9). Same SSE shape as the Engineering
// Timeline's stream route, over the parallel designReviewRegistry.
export async function GET(_request: Request, { params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;

  let unsubscribe: (() => void) | undefined;

  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      const send = (event: string, data: unknown): void => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };

      unsubscribe = subscribeToDesignReview(
        runId,
        (entry: DesignReviewCategoryEvent) => send('category', entry),
        () => {
          send('done', {});
          controller.close();
        },
      );
    },
    cancel() {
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
