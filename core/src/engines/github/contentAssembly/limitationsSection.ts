// Fixed, standing content — identical in every PR and every Issue this engine produces.
// Not evidence-derived (there is no per-run field behind either statement), so this is
// the one content-assembly module with no completeness invariant to satisfy.
import type { ContentNode } from '../types.js';

export function limitationsSection(): ContentNode[] {
  return [
    { type: 'heading', level: 2, text: 'Limitations' },
    {
      type: 'paragraph',
      text:
        'Verification is bounded to the specific route/viewport combinations each defect was actually ' +
        'observed at — it does not exhaustively re-scan the entire application for every possible layout ' +
        'or interaction state.',
    },
    {
      type: 'paragraph',
      text: 'This output requires human review before merging. RenderRight never merges automatically.',
    },
  ];
}
