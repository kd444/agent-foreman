// linked-* checkers (Teamwork Graph). The FMN-8 fixture is the REAL Teamwork Graph response from
// the G8 spike (fake PR/build data written by the probe app through Jira's DevOps APIs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { verifyEvidence } from '../src/verify/index.js';
import { parseDevArtifacts } from '../src/verify/graph.js';

const g8 = JSON.parse(readFileSync(new URL('./fixtures/teamwork-graph-dev-info.json', import.meta.url)));
const fmn8 = g8.twg.find((x) => x.label === 'twg jiraWorkItemDevelopmentArtifacts');
const graphOf = (status, body) => async () => parseDevArtifacts(status, body);
const run = (rule, graph) => verifyEvidence(rule, {}, { graph }, { criterion: { text: 'x', version: 1, proofRule: rule } });
const conn = (nodes) => ({ data: { jiraWorkItemDevelopmentArtifacts: { edges: nodes.map((node) => ({ node })), pageInfo: { hasNextPage: false } } } });

test('REAL FMN-8 response: merged PR and successful build -> verified', async () => {
  const pr = await run('linked-pr-merged', graphOf(fmn8.status, fmn8.body));
  assert.equal(pr.status, 'verified');
  assert.match(pr.reason, /#1 merged/);
  const build = await run('linked-build-green', graphOf(fmn8.status, fmn8.body));
  assert.equal(build.status, 'verified');
  assert.match(build.reason, /succeeded/);
});

test('nothing linked -> unverified with a plain reason', async () => {
  const empty = graphOf(200, conn([]));
  assert.equal((await run('linked-pr-merged', empty)).reason, 'No PR linked to this work item in Jira yet');
  assert.equal((await run('linked-build-green', empty)).reason, 'No build linked to this work item in Jira yet');
});

test('open PR -> unverified; all declined -> rejected; latest build failed -> rejected; running -> unverified', async () => {
  const open = await run('linked-pr-merged', graphOf(200, conn([{ __typename: 'ExternalPullRequest', status: 'OPEN', displayId: '#4' }])));
  assert.equal(open.status, 'unverified');
  assert.match(open.reason, /#4 is OPEN/);
  const declined = await run('linked-pr-merged', graphOf(200, conn([{ __typename: 'ExternalPullRequest', status: 'DECLINED' }])));
  assert.equal(declined.status, 'rejected');
  const builds = [
    { __typename: 'ExternalBuild', state: 'SUCCESSFUL', displayName: 'ci', buildNumber: 1, lastUpdatedAt: '2026-11-15T10:00:00Z' },
    { __typename: 'ExternalBuild', state: 'FAILED', displayName: 'ci', buildNumber: 2, lastUpdatedAt: '2026-11-15T11:00:00Z' },
  ];
  const failed = await run('linked-build-green', graphOf(200, conn(builds)));
  assert.equal(failed.status, 'rejected');
  assert.match(failed.reason, /ci #2 failed/);
  const running = await run('linked-build-green', graphOf(200, conn([{ __typename: 'ExternalBuild', state: 'IN_PROGRESS' }])));
  assert.equal(running.status, 'unverified');
});

test('no user context, GraphQL error, HTTP error, throw -> unverified', async () => {
  const noUser = await run('linked-pr-merged', null);
  assert.equal(noUser.status, 'unverified');
  assert.match(noUser.reason, /signed-in user/);
  const gqlErr = await run('linked-pr-merged', graphOf(200, { errors: [{ message: 'scope missing' }] }));
  assert.match(gqlErr.reason, /scope missing/);
  assert.equal((await run('linked-build-green', graphOf(401, null))).status, 'unverified');
  const boom = await run('linked-build-green', async () => { throw new Error('Authentication Required'); });
  assert.equal(boom.status, 'unverified');
});
