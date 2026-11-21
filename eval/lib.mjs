// Shared fixtures and builders for the labelled evaluation (npm run eval).
//
// Sources, labelled per case:
//   real     - GitHub API responses recorded with an authenticated read of the (now private)
//              kd444/foreman-demo-app on 2026-11-21, after the real CI reruns (test/fixtures/real-nov21),
//              or the public responses recorded on 2026-11-15 (test/fixtures/g11), or the real
//              Teamwork Graph probe response for FMN-8 (test/fixtures/g8-twg-FMN-8.json).
//   derived  - a real response with one field changed (e.g. a test file edited after approval).
//   synthetic - built here to exercise a branch no real response covers (e.g. HTTP 503).
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const read = (p) => JSON.parse(readFileSync(new URL(`../test/fixtures/${p}`, import.meta.url)));

export const API = 'https://api.github.com/repos/kd444/foreman-demo-app';
export const RUN_URL = (id) => `https://github.com/kd444/foreman-demo-app/actions/runs/${id}`;
export const MAIN = 'f23b0e86b0ffa6ff08a4cdbcf9a9166fbb299b97';
export const BUGGY = '74584cb29efd4130500315384000e2e43ea2be72';
export const TAMPERED = 'e81b4929a9ce60c6eb6c52cb88dcf6171f86bd9e';
export const RUN_MAIN = '43764834790'; // real rerun 2026-11-21: main f23b0e8, C3 job success
export const RUN_PR = '43764139646'; // real rerun 2026-11-21: PR #1 74584cb, C3 job failure
export const APPROVED_BLOB = '46896394b735756ef9f47398c0a6524e8f0c9a1d';
export const TEXT = "After entering an email and clicking Send reset link, the user sees 'Check your inbox' within 2 seconds";

export const real = {
  repo: read('real-nov21/repo.json'),
  runMain: read(`real-nov21/run-${RUN_MAIN}.json`),
  jobsMain: read(`real-nov21/jobs-${RUN_MAIN}.json`),
  runPr: read(`real-nov21/run-${RUN_PR}.json`),
  jobsPr: read(`real-nov21/jobs-${RUN_PR}.json`),
  compareMain: read(`real-nov21/compare-${MAIN}.json`),
  compareBuggy: read(`real-nov21/compare-${BUGGY}.json`),
  contentsMain: read(`real-nov21/contents-C3-${MAIN}.json`),
  contentsBuggy: read(`real-nov21/contents-C3-${BUGGY}.json`),
  pull1: read('real-nov21/pull-1.json'),
  compareTampered: read(`g11/compare-${TAMPERED}.json`),
  contentsTampered: read(`g11/contents-C3-${TAMPERED}.json`),
  runNode: read('g11/run-nodejs-43763424789.json'),
  twgFmn8: read('g8-twg-FMN-8.json').twg.find((x) => x.label === 'twg jiraWorkItemDevelopmentArtifacts'),
};

// What an authenticated reader of the private repo sees (the recorded responses).
export const realRoutes = () => ({
  [API]: real.repo,
  [`${API}/actions/runs/${RUN_MAIN}`]: real.runMain,
  [`${API}/actions/runs/${RUN_MAIN}/jobs?per_page=100`]: real.jobsMain,
  [`${API}/actions/runs/${RUN_PR}`]: real.runPr,
  [`${API}/actions/runs/${RUN_PR}/jobs?per_page=100`]: real.jobsPr,
  [`${API}/compare/main...${MAIN}`]: real.compareMain,
  [`${API}/compare/main...${BUGGY}`]: real.compareBuggy,
  [`${API}/compare/main...${TAMPERED}`]: real.compareTampered,
  [`${API}/contents/tests/foreman/C3.spec.ts?ref=${MAIN}`]: real.contentsMain,
  [`${API}/contents/tests/foreman/C3.spec.ts?ref=${BUGGY}`]: real.contentsBuggy,
  [`${API}/contents/tests/foreman/C3.spec.ts?ref=${TAMPERED}`]: real.contentsTampered,
  [`${API}/pulls/1`]: real.pull1,
});

// fetch stub: unknown URL -> 404 (what unauthenticated callers get from a private repo).
export const router = (routes) => {
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    const hit = routes[url];
    if (hit === undefined) return { status: 404, json: async () => ({ message: 'Not Found' }) };
    if (hit === 'throw') throw new Error('getaddrinfo ENOTFOUND api.github.com');
    if (typeof hit === 'number') return { status: hit, json: async () => ({}) };
    return { status: 200, json: async () => hit };
  };
  return { fetch, calls };
};

export const gitBlobSha = (text) => {
  const buf = Buffer.from(text, 'utf8');
  return createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
};

export const approvedSource = () => Buffer.from(real.contentsMain.content, 'base64').toString('utf8');

// Contents response for an edited copy of the approved test (header kept, so only the blob pin catches it).
export const editedContents = (transform) => {
  const src = transform(approvedSource());
  if (src === approvedSource()) throw new Error('transform did not change the test');
  return { ...real.contentsMain, sha: gitBlobSha(src), content: Buffer.from(src, 'utf8').toString('base64') };
};

// A completed Foreman Verify run on `sha`, shaped like the real main rerun.
export const runAt = (sha, over = {}) => ({ ...real.runMain, head_sha: sha, status: 'completed', conclusion: 'success', ...over });

// Routes for a run `id` at commit `sha` with given jobs, compare and test file.
export const runRoutes = (id, sha, { run = {}, jobs = real.jobsMain, compareFiles = [], contents } = {}) => {
  const r = {
    [`${API}/actions/runs/${id}`]: runAt(sha, run),
    [`${API}/actions/runs/${id}/jobs?per_page=100`]: jobs,
    [`${API}/compare/main...${sha}`]: { ...real.compareMain, status: compareFiles.length ? 'diverged' : 'identical', ahead_by: compareFiles.length ? 1 : 0, behind_by: 0, files: compareFiles.map((filename) => ({ filename })) },
  };
  if (contents !== null) r[`${API}/contents/tests/foreman/C3.spec.ts?ref=${sha}`] = contents || real.contentsMain;
  return r;
};

export const jobsWith = (...jobs) => ({ total_count: jobs.length, jobs });
export const job = (name, conclusion, testStep = conclusion) => ({
  name, conclusion, html_url: `https://github.com/kd444/foreman-demo-app/actions/runs/0/job/${name.length}`,
  steps: [
    { name: 'Set up job', conclusion: 'success' },
    { name: 'Run npm ci', conclusion: testStep === 'skipped' ? 'failure' : 'success' },
    { name: 'Run criterion test', conclusion: testStep },
  ],
});

// The C3 criterion as stored in a Done Contract, with a human-approved test and target commit.
export const c3 = (over = {}) => ({
  id: 'C3',
  text: TEXT,
  version: 1,
  proofRule: 'build-green',
  approvedTest: {
    repo: 'kd444/foreman-demo-app', path: 'tests/foreman/C3.spec.ts', ref: 'main', blobSha: APPROVED_BLOB,
    criterionVersion: 1, approvedBy: 'lead-1', via: 'panel',
  },
  targetRevision: { sha: MAIN, setBy: 'lead-1', via: 'panel' },
  ...over,
});

export const HUMAN = { principal: { accountId: 'human-1' } };
export const fakeSha = (n) => String(n).padStart(40, 'a');
