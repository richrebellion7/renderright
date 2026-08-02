// Derives the compact Pipeline Graph's per-stage status (Additional Product
// Requirement #6) purely from the same real transitions the Engineering Timeline
// already renders — no separate progress model, no simulated stages.
import type { TransitionLogEntry } from './types';

export type StageKey = 'capture' | 'detect' | 'locate' | 'plan' | 'repair' | 'review' | 'verify' | 'github';
export type StageStatus = 'pending' | 'active' | 'completed' | 'failed';

export const PIPELINE_STAGES: ReadonlyArray<{ key: StageKey; label: string; state: string }> = [
  { key: 'capture', label: 'Capture', state: 'CAPTURING_BASELINE' },
  { key: 'detect', label: 'Detect', state: 'DETECTING' },
  { key: 'locate', label: 'Locate', state: 'LOCATING' },
  { key: 'plan', label: 'Plan', state: 'PLANNING' },
  { key: 'repair', label: 'Repair', state: 'REPAIRING' },
  { key: 'review', label: 'Review', state: 'REVIEWING' },
  { key: 'verify', label: 'Verify', state: 'VERIFYING' },
  { key: 'github', label: 'GitHub', state: 'PR_GENERATION' },
];

export function deriveStageStatuses(transitions: readonly TransitionLogEntry[]): Record<StageKey, StageStatus> {
  const statuses: Record<StageKey, StageStatus> = {
    capture: 'pending',
    detect: 'pending',
    locate: 'pending',
    plan: 'pending',
    repair: 'pending',
    review: 'pending',
    verify: 'pending',
    github: 'pending',
  };

  let highestIndexReached = -1;
  let ranToCompletion = false;
  let ranToError = false;

  for (const transition of transitions) {
    const stageIndex = PIPELINE_STAGES.findIndex((stage) => stage.state === transition.toState);
    if (stageIndex !== -1) {
      for (let i = 0; i < stageIndex; i += 1) {
        statuses[PIPELINE_STAGES[i].key] = 'completed';
      }
      statuses[PIPELINE_STAGES[stageIndex].key] = 'active';
      highestIndexReached = Math.max(highestIndexReached, stageIndex);
    }
    if (transition.toState === 'COMPLETE') ranToCompletion = true;
    if (transition.toState === 'ERROR') ranToError = true;
  }

  if (ranToCompletion) {
    for (const stage of PIPELINE_STAGES) {
      statuses[stage.key] = 'completed';
    }
  } else if (ranToError && highestIndexReached >= 0) {
    statuses[PIPELINE_STAGES[highestIndexReached].key] = 'failed';
  }

  return statuses;
}
