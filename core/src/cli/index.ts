import { runPipeline } from '../orchestrator/stateMachine.js';

/** Runs the full RenderRight pipeline against stub/fixture data and prints the final RunSummary. */
async function main(): Promise<void> {
  console.log('RenderRight — running full pipeline against stub/fixture data...\n');

  const result = await runPipeline();

  console.log('\n=== Run Summary ===');
  console.log(`Final state:        ${result.finalState}`);
  console.log(`Issues detected:    ${result.summary.totalIssuesDetected}`);
  console.log(`Issue groups:       ${result.summary.totalGroups}`);
  console.log(`Repaired:           ${result.summary.repairedCount}`);
  console.log(`Verified:           ${result.summary.verifiedCount}`);
  console.log(`Failed:             ${result.summary.failedCount}`);
  if (result.summary.failedIssueGroupIds.length > 0) {
    console.log(`Failed group IDs:   ${result.summary.failedIssueGroupIds.join(', ')}`);
  }
  const outcome = result.summary.githubOutcome;
  if (outcome.kind === 'pull-request') {
    console.log(`PR:                 ${outcome.prUrl}`);
    console.log(`Branch:             ${outcome.branchName}`);
  } else if (outcome.kind === 'issue') {
    console.log(`Issue:              ${outcome.issueUrl}`);
  } else {
    console.log(`GitHub artifact:    none (${outcome.reason})`);
  }
  console.log(`Log file:           ${result.logFilePath}`);

  if (result.finalState === 'ERROR') {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('RenderRight CLI failed unexpectedly:', error);
  process.exitCode = 1;
});
