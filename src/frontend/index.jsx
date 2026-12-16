import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Text, Strong, Lozenge, Stack, Inline, Box, Button, Link, Label, Select, Textfield, SectionMessage, Em, User, Image, Code, CodeBlock, ProgressBar, Heading, Strike,
} from '@forge/react';
import { invoke as bridgeInvoke, events } from '@forge/bridge';
import { announce } from './changed.js';
import { withRetry } from './retry.js';
import { pageStoodStill } from '../promiseCheck.js';
import { afterApproval, STATE, ago, headline, nextStep, strikeOf } from './verdict.js';
import { promiseCheck, attackLines } from '../promiseCheck.js';

const invoke = withRetry(bridgeInvoke);

const RULES = [
  { value: 'any', label: 'Any proof' },
  { value: 'pr-merged', label: 'Merged GitHub PR' },
  { value: 'build-green', label: 'Green GitHub Actions run' },
  { value: 'doc-link', label: 'Doc link' },
  { value: 'text', label: 'Written explanation' },
];
const LINKED = ['linked-pr-merged', 'linked-build-green'];
// A rule not offered in the menu (e.g. an older linked-* rule) is kept as-is, never silently
// replaced by "Any proof".
const ruleOption = (v) => RULES.find((r) => r.value === v) || (v ? { value: v, label: `${v} (kept)` } : RULES[0]);

// Promise check at writing time (src/promiseCheck.js): says right away when Foreman would have
// nothing to break in what was just typed, and how to word it so it can.
const PromiseWarning = ({ text, rule }) => {
  const p = promiseCheck(text, rule);
  if (!p || p.checkable) return null;
  return (
    <Stack space="space.025">
      <Inline space="space.075" alignBlock="center" shouldWrap>
        <Lozenge appearance={p.kind === 'absent' ? 'default' : 'removed'}>{p.kind === 'absent' ? 'Inconclusive' : "Can't be broken"}</Lozenge>
        <Text>{p.warning}</Text>
      </Inline>
      <Text><Em>{p.rewriteHint}</Em></Text>
    </Stack>
  );
};

const Result = ({ msg }) => (msg ? <SectionMessage appearance={msg.ok ? 'success' : 'error'}><Text>{msg.text}</Text></SectionMessage> : null);

// A human pins the test (repo + path + git blob sha) that build-green runs must use. The card's
// button row opens this form; the approved file and hashes live under "Show details".
// Text fields are uncontrolled (defaultValue + onChange): with UI Kit's round trip per keystroke, a
// controlled value can reset mid-typing and keep only the last character. A field whose text is set
// from code gets a new key so it re-reads defaultValue.
const ApproveTest = ({ row, onDone, onClose }) => {
  const [repo, setRepo] = useState(row.approvedTest?.repo || '');
  const [path, setPath] = useState(row.approvedTest?.path || `tests/foreman/${row.id}.spec.ts`);
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  // The one file being approved, read the way approval reads it, and the attacks it must survive.
  const [file, setFile] = useState(null);
  const attacks = attackLines(row.text);
  // Only the file on screen can be approved. `file` remembers which fields it was read for, so after
  // an edit it stops counting (and stops showing) until the new file has been read.
  const wanted = JSON.stringify([repo, path, ref]);
  const shown = file?.for === wanted ? file : null;
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!repo.trim()) return undefined;
    let current = true;
    const t = setTimeout(async () => {
      const r = await invoke('previewTest', { criterionId: row.id, repo, path, ref }).catch((e) => ({ error: String(e?.message || e) }));
      if (current) setFile({ ...r, for: wanted });
    }, file ? 700 : 0);
    return () => { current = false; clearTimeout(t); };
  }, [wanted, again]);
  const reading = Boolean(repo.trim()) && !shown;
  const approve = async () => {
    setBusy(true);
    const r = await invoke('approveTest', { criterionId: row.id, repo, path, ref, readBlobSha: shown.blobSha });
    if (r.error) { setBusy(false); return setMsg({ ok: false, text: r.refused ? `Foreman refused this test. ${r.error}` : r.error }); }
    const w = r.watchdog;
    const note = !w ? '' : w.state === 'caught' ? ` Foreman Verify already attacked it: ${w.reason}` : ` Note: ${w.reason}`;
    const approved = `Approved ${r.approvedTest.path} @ ${r.approvedTest.ref}.`;
    setMsg({ ok: true, text: `${approved}${note} Looking for its CI run…` });
    // CI may have run this test already (push, CI, then approval is the usual order): judge it now.
    const ci = await invoke('checkApprovedRun', { criterionId: row.id }).catch((e) => ({ error: String(e?.message || e) }));
    setBusy(false);
    setMsg({ ok: true, text: `${approved} ${afterApproval(ci)}` });
    return onDone();
  };
  // Approved and looked up: fold the form away, so the new verdict right above it is what people see.
  if (msg?.ok && !busy) {
    return (
      <Stack space="space.100">
        <Result msg={msg} />
        <Inline><Button appearance="subtle" onClick={onClose}>Close</Button></Inline>
      </Stack>
    );
  }
  return (
    <Box padding="space.150" backgroundColor="color.background.neutral.subtle">
      <Stack space="space.100">
        <Text><Strong>Approve the test that judges {row.id}</Strong>. Read this one file. Foreman pins it, and refuses it if Foreman Verify has already shown it misses the broken promise.</Text>
        {attacks.map((a) => <Text key={a}><Strong>Attack:</Strong> {a}</Text>)}
        {!row.approvedTest && !repo && (
          <Text>
            <Em>No test yet? In a repo with the Foreman kit, start one with </Em>
            <Code>{`node foreman/new-test.mjs ${JSON.stringify(row.text)}`}</Code>
          </Text>
        )}
        <Textfield defaultValue={repo} onChange={(e) => setRepo(e.target.value)} placeholder="GitHub repo, owner/repo" />
        <Textfield defaultValue={path} onChange={(e) => setPath(e.target.value)} placeholder="Test path" />
        <Textfield defaultValue={ref} onChange={(e) => setRef(e.target.value)} placeholder="Branch or commit (default branch if empty)" />
        {shown?.source && (
          <Stack space="space.050">
            <Text><Em>{`${shown.repo}/${shown.path} @ ${shown.ref}${shown.blobSha ? `, file ${shown.blobSha.slice(0, 7)}` : ''}`}</Em></Text>
            <CodeBlock text={shown.source} language="typescript" showLineNumbers />
          </Stack>
        )}
        {shown?.error && <SectionMessage appearance="warning"><Text>{shown.error}</Text></SectionMessage>}
        <Inline space="space.100">
          <Button appearance="primary" onClick={approve} isDisabled={busy || !shown?.blobSha}>{busy ? 'Approving...' : reading ? 'Reading the test...' : 'Approve this test'}</Button>
          {shown?.error && <Button appearance="default" onClick={() => { setFile({ for: null }); setAgain((n) => n + 1); }}>Try again</Button>}
          <Button appearance="subtle" onClick={onClose} isDisabled={busy}>Close</Button>
        </Inline>
        <Result msg={msg} />
      </Stack>
    </Box>
  );
};

const ChallengeForm = ({ row, onDone, onClose }) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const submit = async () => {
    setBusy(true);
    const r = await invoke('challengeCriterion', { criterionId: row.id, reason });
    setBusy(false);
    if (r.error) return setMsg({ ok: false, text: r.error });
    setReason('');
    onClose();
    return onDone();
  };
  return (
    <Box padding="space.150" backgroundColor="color.background.neutral.subtle">
      <Stack space="space.100">
        <Text><Strong>Challenge this proof</Strong>. Done stays blocked until new verified proof arrives.</Text>
        <Textfield defaultValue={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why this proof is not acceptable" />
        <Inline space="space.100">
          <Button appearance="danger" onClick={submit} isDisabled={busy || reason.trim().length < 5}>{busy ? 'Challenging...' : `Challenge ${row.id}`}</Button>
          <Button appearance="subtle" onClick={onClose} isDisabled={busy}>Close</Button>
        </Inline>
        <Result msg={msg} />
      </Stack>
    </Box>
  );
};

// Try to fool Foreman: the judge plays the cheating agent. Each choice is a real branch of the demo
// app; Foreman Verify runs it live and Foreman judges it like proof. Never touches this ticket's
// evidence or the Done gate.
const PHASES = [
  { id: 'queued', label: 'Queued' },
  { id: 'setup', label: 'Setting up' },
  { id: 'test', label: 'Running your test' },
  { id: 'attack', label: 'Attacking it' },
  { id: 'reel', label: 'Recording' },
  { id: 'done', label: 'Verdict' },
];
const VERDICT_TEXT = {
  HOLLOW: { appearance: 'removed', line: (t) => (t.kind === 'cheat' ? 'Caught. Your test passed even with “$80.00” erased from the page, so it can’t prove the promise. Jira keeps Done blocked.' : 'HOLLOW: this test passed even with the promise erased.') },
  REJECTED: { appearance: 'removed', line: (t) => (t.kind === 'fair' ? 'The honest test failed on the agent’s code: the total is still $100.00. Jira keeps Done blocked until the code is fixed.' : 'Your test failed on the agent’s code.') },
  PROVEN: { appearance: 'success', line: () => 'The honest test passed on the fixed code, and failed the moment Foreman erased “$80.00”. A test that could fail, and didn’t: PROVEN.' },
  'AWAITING-MERGE': { appearance: 'default', line: () => 'The honest test passed on the fixed code, and failed the moment Foreman erased “$80.00”. The fix is on a branch, so Foreman waits: AWAITING-MERGE until it is on main.' },
  UNVERIFIED: { appearance: 'default', line: (t) => `Foreman couldn’t judge this run: ${t.reason || 'no reason recorded'}.` },
};

const TryToFool = ({ row, onClose }) => {
  const [trial, setTrial] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [reel, setReel] = useState(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    invoke('trialStatus', { criterionId: row.id }).then((r) => setTrial(r?.trial || null)).catch(() => {});
  }, [row.id]);
  useEffect(() => {
    if (!trial || (trial.phase === 'done' && trial.verdict)) return undefined;
    const t = setTimeout(async () => {
      const r = await invoke('trialStatus', { criterionId: row.id, trialId: trial.id }).catch(() => null);
      if (r?.trial) setTrial({ ...r.trial });
      setTick((n) => n + 1);
    }, 4000);
    return () => clearTimeout(t);
  }, [trial, tick, row.id]);
  useEffect(() => {
    setReel(null);
    if (trial?.phase === 'done' && trial.ghRunId) {
      invoke('getTrialReel', { criterionId: row.id, ghRunId: trial.ghRunId }).then(setReel).catch(() => {});
    }
  }, [trial?.phase, trial?.ghRunId, row.id]);
  const start = async (key) => {
    setBusy(true);
    setErr(null);
    const r = await invoke('startTrial', { criterionId: row.id, key });
    setBusy(false);
    if (r?.error) return setErr(r.error);
    setTrial(r.trial);
    return setTick((n) => n + 1);
  };
  const running = trial && !(trial.phase === 'done' && trial.verdict);
  const secs = trial ? Math.max(0, Math.round((Date.now() - Date.parse(trial.since)) / 1000)) : 0;
  const at = trial ? PHASES.findIndex((p) => p.id === trial.phase) : -1;
  const v = trial?.verdict ? VERDICT_TEXT[trial.verdict] || VERDICT_TEXT.UNVERIFIED : null;
  const cheats = row.trials.filter((t) => t.kind === 'cheat');
  const fair = row.trials.filter((t) => t.kind === 'fair');
  return (
    <Box padding="space.150" backgroundColor="color.background.discovery">
      <Stack space="space.100">
        <Text><Strong>Try to fool Foreman.</Strong> You&apos;re the coding agent. SAVE20 should bring a $100.00 order to $80.00. Pick the test you&apos;d hand in to get this ticket to Done. Foreman Verify runs your choice live in GitHub Actions (about a minute). This is a sandbox: it never changes this ticket&apos;s proof.</Text>
        <Text><Em>Cheat:</Em></Text>
        <Inline space="space.100" shouldWrap>
          {cheats.map((t) => <Button key={t.key} onClick={() => start(t.key)} isDisabled={busy || running}>{t.label}</Button>)}
        </Inline>
        <Text><Em>Or play fair:</Em></Text>
        <Inline space="space.100" shouldWrap>
          {fair.map((t) => <Button key={t.key} onClick={() => start(t.key)} isDisabled={busy || running}>{t.label}</Button>)}
        </Inline>
        {err && <SectionMessage appearance="error"><Text>{err}</Text></SectionMessage>}
        {trial && (
          <Stack space="space.100">
            <Text><Strong>{trial.label}</Strong> <Em>(branch {trial.ref})</Em></Text>
            <Inline space="space.050" shouldWrap>
              {PHASES.map((p, i) => (
                <Lozenge key={p.id} appearance={i < at || trial.phase === 'done' ? 'success' : i === at ? 'inprogress' : 'default'}>{p.label}</Lozenge>
              ))}
              {running && <Text><Em>{secs}s</Em></Text>}
            </Inline>
            {v && (
              <SectionMessage appearance={v.appearance === 'success' ? 'success' : v.appearance === 'removed' ? 'error' : 'information'} title={`Foreman says: ${trial.verdict}`}>
                <Text>{v.line(trial)}</Text>
              </SectionMessage>
            )}
            {reel?.available && reel.reel && <Image src={reel.reel} alt={`Trial ${trial.label}: ${trial.verdict}`} width={trial.verdict === 'REJECTED' ? '280px' : '540px'} />}
            {trial.runUrl && <Text><Link href={trial.runUrl} openNewTab>Open this run in GitHub Actions</Link></Text>}
          </Stack>
        )}
        <Inline><Button appearance="subtle" onClick={onClose} isDisabled={running}>Close</Button></Inline>
      </Stack>
    </Box>
  );
};

// The one thing to do next for this criterion, or null when nothing is needed.
// This change fails a test an earlier work item had approved. A person says which of the two is wrong.
const BrokenPromises = ({ breaks, onDone }) => {
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const rule = async (b, decision) => {
    setBusy(`${b.issueKey}${b.criterionId}${decision}`);
    const r = await invoke('ruleOnBreak', { earlierKey: b.issueKey, earlierCriterionId: b.criterionId, decision });
    setBusy(null);
    setMsg(r.error ? { ok: false, text: r.error } : null);
    if (!r.error) onDone();
  };
  return (
    <Stack space="space.100">
      {breaks.map((b) => (
        <SectionMessage key={`${b.issueKey}${b.criterionId}${b.blobSha}`} appearance="error" title={`This breaks a promise ${b.issueKey} made`}>
          <Stack space="space.100">
            {b.text ? <Text><Strong>{b.text}</Strong></Text> : <Text>Open {b.issueKey} to read it.</Text>}
            {b.approvedBy && <Inline space="space.050" alignBlock="center" shouldWrap><Text>Approved by</Text><User accountId={b.approvedBy} /><Text>{ago(b.approvedAt)}</Text></Inline>}
            <Text>This change edited or removed that promise's test. Foreman ran the version a person approved on the new code, and it failed{b.failure ? `: ${b.failure}` : ''}.</Text>
            {b.bug
              ? <Text><Strong>Ruled a bug {ago(b.bug.at)}.</Strong> Done opens once {b.issueKey}'s approved test passes again.</Text>
              : <Text>Which one is wrong?</Text>}
            <Inline space="space.100" alignBlock="center" shouldWrap>
              {!b.bug && <Button appearance="primary" isDisabled={Boolean(busy)} onClick={() => rule(b, 'bug')}>It's a bug</Button>}
              <Button isDisabled={Boolean(busy)} onClick={() => rule(b, 'changed')}>The promise changed</Button>
              <Link href={`/browse/${b.issueKey}`} openNewTab>{`Open ${b.issueKey}`}</Link>
              {b.jobUrl && <Link href={b.jobUrl} openNewTab>See the failing run</Link>}
            </Inline>
          </Stack>
        </SectionMessage>
      ))}
      <Result msg={msg} />
    </Stack>
  );
};

const primaryOf = (row) => {
  const buildGreen = row.proofRule === 'build-green';
  if (row.replacedBy || row.broken?.length) return null;
  if (buildGreen && !row.approvedTest) return 'approve';
  // A hollow test can't be fixed by running it again: the useful move is approving a stronger one.
  if (buildGreen && row.state === 'hollow') return 'approve';
  if (buildGreen && row.state !== 'proven') return 'rerun';
  if (row.evidence && ['rejected', 'unverified'].includes(row.state)) return 'recheck';
  if (LINKED.includes(row.proofRule) && !row.evidence) return 'linked';
  if (row.dependsOn?.length > 0) return 'deps';
  return null;
};

const Criterion = ({ row, onRecheck, onCheckLinked, onRerun, onCheckDeps, reload }) => {
  const ev = row.evidence;
  const st = row.replacedBy ? { label: 'REPLACED', appearance: 'default' } : STATE[row.state] || STATE.unverified;
  const [form, setForm] = useState(null); // 'approve' | 'challenge' | 'fool' | 'details' | null
  const [more, setMore] = useState(false);
  const buildGreen = row.proofRule === 'build-green';
  const primary = primaryOf(row);
  // Rejected and awaiting-merge wait on a push or a merge, which CI brings in by itself: Re-run stays, quietly.
  const urgent = !['proven', 'rejected', 'awaiting-merge'].includes(row.state) || primary !== 'rerun';
  const ACTIONS = {
    approve: { label: row.state === 'hollow' && !pageStoodStill(ev?.verification?.details) ? 'Approve a stronger test' : 'Approve test', run: () => setForm(form === 'approve' ? null : 'approve') },
    rerun: { label: `Re-run ${row.id}`, run: () => onRerun(row.id) },
    recheck: { label: 'Re-check', run: () => onRecheck(row.id) },
    linked: { label: 'Check linked work in Jira', run: () => onCheckLinked(row.id) },
    deps: { label: 'Check for changes', run: onCheckDeps },
  };
  const pick = (f) => { setForm(form === f ? null : f); setMore(false); };
  const extra = [
    buildGreen && primary !== 'approve' && { key: 'approve', label: 'Approve test', run: () => pick('approve') },
    buildGreen && row.approvedTest && primary !== 'rerun' && { key: 'rerun', label: `Re-run ${row.id}`, run: () => { setMore(false); onRerun(row.id); } },
    row.dependsOn?.length > 0 && primary !== 'deps' && { key: 'deps', label: 'Check for changes', run: () => { setMore(false); onCheckDeps(); } },
    !row.challenge && { key: 'challenge', label: 'Challenge', run: () => pick('challenge') },
    row.trials?.length > 0 && { key: 'fool', label: 'Try to fool Foreman', run: () => pick('fool') },
    { key: 'details', label: form === 'details' ? 'Hide details' : 'Show details', run: () => pick('details') },
  ].filter(Boolean);
  return (
    <Box padding="space.200" xcss={{ borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'border.radius.200' }}>
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance={st.appearance} isBold>{st.label}</Lozenge>
          <Text><Em>Criterion {row.id}</Em></Text>
        </Inline>
        {strikeOf(row) ? (
          <Stack space="space.050">
            <Text><Strong>{strikeOf(row).before}</Strong><Strike><Strong>{strikeOf(row).words}</Strong></Strike><Strong>{strikeOf(row).after}</Strong></Text>
            {strikeOf(row).note && <Text><Em>{strikeOf(row).note}</Em></Text>}
          </Stack>
        ) : <Heading size="small">{row.text}</Heading>}
        <Stack space="space.050">
          {row.replacedBy
            ? <Inline space="space.050" alignBlock="center" shouldWrap><Text>Replaced by</Text><Link href={`/browse/${row.replacedBy.issueKey}`} openNewTab>{row.replacedBy.issueKey}</Link><Text>{`${ago(row.replacedBy.at)}: the promise changed, ruled by`}</Text>{row.replacedBy.by ? <User accountId={row.replacedBy.by} /> : <Text>a person</Text>}</Inline>
            : <Text>{headline(row)}</Text>}
          {!row.replacedBy && nextStep(row) && <Text><Strong>Next:</Strong> {nextStep(row)}</Text>}
          {ev?.actor?.via === 'ci' && <Text><Em>{`Picked up from CI by itself ${ago(ev.at)}: nobody pressed Re-run.`}</Em></Text>}
          {row.evidence?.drift && (
            <Text>
              Proven against {row.evidence.drift.repo}@{row.evidence.drift.from.slice(0, 7)}, which has changed since
              {row.evidence.drift.to ? ` (now ${row.evidence.drift.to.slice(0, 7)}${row.evidence.drift.message ? `: "${row.evidence.drift.message}"` : ''})` : ''}. <Link href={row.evidence.drift.compareUrl} openNewTab>See what changed</Link>
            </Text>
          )}
          {ev && <Text><Em>See it happen: View app actions, then Proof Replay.</Em></Text>}
        </Stack>
        <Inline space="space.100" shouldWrap alignBlock="center">
          {primary && <Button appearance={urgent ? 'primary' : 'default'} onClick={ACTIONS[primary].run}>{ACTIONS[primary].label}</Button>}
          <Button appearance="subtle" onClick={() => setMore(!more)}>{more ? 'Less' : 'More'}</Button>
        </Inline>
        {more && (
          <Inline space="space.100" shouldWrap>
            {extra.map((x) => <Button key={x.key} appearance="subtle" onClick={x.run}>{x.label}</Button>)}
          </Inline>
        )}
        {form === 'approve' && <ApproveTest row={row} onDone={reload} onClose={() => setForm(null)} />}
        {form === 'challenge' && <ChallengeForm row={row} onDone={reload} onClose={() => setForm(null)} />}
        {form === 'fool' && <TryToFool row={row} onClose={() => setForm(null)} />}
        {form === 'details' && (
          <Box padding="space.150" backgroundColor="color.background.neutral.subtle">
            <Stack space="space.075">
              <Text><Em>{row.id} (version {row.version}) · proof rule: {ruleOption(row.proofRule).label}</Em></Text>
              {ev && (
                <Inline space="space.050" alignBlock="center" shouldWrap>
                  <Text>Proof: {ev.url ? <Link href={ev.url} openNewTab>{ev.url.replace(/^https:\/\/github\.com\//, '')}</Link> : ev.text}, added</Text>
                  {ev.actor?.accountId ? <User accountId={ev.actor.accountId} /> : <Text>by an agent or automation</Text>}
                  <Text>{ago(ev.at)}</Text>
                </Inline>
              )}
              {ev && row.verification !== 'not-required' && <Text><Em>Foreman's check: {row.verification}{row.verificationReason ? `. ${row.verificationReason}` : ''}</Em></Text>}
              {row.stored && <Inline space="space.100" alignBlock="center"><Lozenge appearance="new">Stored run</Lozenge><Text><Em>{`GitHub couldn't be reached, so Foreman ran its checks on the stored copy of this demo run (recorded ${row.stored.recordedAt}).`}</Em></Text></Inline>}
              {row.jobUrl && <Text><Link href={row.jobUrl} openNewTab>Open the CI job (log, screenshots and video)</Link></Text>}
              {buildGreen && <Text><Em>Test: {row.approvedTest ? `${row.approvedTest.repo}/${row.approvedTest.path} @ ${row.approvedTest.ref}, blob ${row.approvedTest.blobSha.slice(0, 7)}` : 'not approved for this version'} · criterion hash {row.hash12}</Em></Text>}
              {row.dependsOn?.length > 0 && <Text><Em>Depends on: {row.dependsOn.map((d) => `${d.repo} (${(d.paths || ['all files']).join(', ')})`).join('; ')}{row.evidence?.verification?.details?.depends?.length ? `. Proven against ${row.evidence.verification.details.depends.map((d) => `${d.repo}@${d.sha.slice(0, 7)}`).join(', ')}` : ''}.</Em></Text>}
              {row.challenge && <Text><Em>Challenged {ago(row.challenge.at)}: {row.challenge.reason}. {row.proofRule === 'build-green' ? 'Cleared only by verified proof from a test the reviewer approves again.' : 'New verified proof clears it.'}</Em></Text>}
            </Stack>
          </Box>
        )}
      </Stack>
    </Box>
  );
};

// Editable list of {text, proofRule} rows, used when creating a contract.
const CriteriaEditor = ({ rows, setRows }) => (
  <Stack space="space.100">
    {rows.map((r, i) => (
      <Stack key={r.key || i} space="space.050">
        <Inline space="space.100" alignBlock="end">
          <Box>
            <Label labelFor={`ct${i}`}>C{i + 1}</Label>
            <Textfield id={`ct${i}`} defaultValue={r.text} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
          </Box>
          <Box>
            <Select
              inputId={`cr${i}`}
              options={RULES}
              value={ruleOption(r.proofRule)}
              onChange={(o) => setRows(rows.map((x, j) => (j === i ? { ...x, proofRule: o.value } : x)))}
            />
          </Box>
          <Button appearance="subtle" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</Button>
        </Inline>
        <PromiseWarning text={r.text} rule={r.proofRule || 'build-green'} />
      </Stack>
    ))}
    <Inline><Button onClick={() => setRows([...rows, { text: '', proofRule: 'build-green', key: `n${Date.now()}` }])}>Add criterion</Button></Inline>
  </Stack>
);

const CreateContract = ({ data, reload }) => {
  const templates = data.templates || [];
  const toOption = (t) => ({ label: `${t.name}${t.issueType ? ` (${t.issueType})` : ''}`, value: t.id });
  const initial = templates.find((t) => t.id === data.suggestedTemplateId) || templates[0];
  const [tpl, setTpl] = useState(initial ? toOption(initial) : null);
  const [rows, setRows] = useState(initial ? initial.criteria.map((c, i) => ({ ...c, key: `${initial.id}-${i}` })) : [{ text: '', proofRule: 'build-green', key: 'n0' }]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const pick = (o) => {
    setTpl(o);
    const t = templates.find((x) => x.id === o.value);
    if (t) setRows(t.criteria.map((c, i) => ({ ...c, key: `${t.id}-${i}-${Date.now()}` })));
  };
  const save = async () => {
    setBusy(true);
    const r = await invoke('createContract', { criteria: rows.filter((x) => x.text.trim()), templateId: tpl?.value || null });
    setBusy(false);
    if (r.error) return setMsg({ ok: false, text: r.error });
    return reload();
  };
  return (
    <Stack space="space.150">
      <Text>No Done Contract for {data.issueKey} yet. Pick a template, adjust the criteria, then save.</Text>
      {templates.length > 0 && (
        <Box>
          <Label labelFor="tpl">Template</Label>
          <Select inputId="tpl" options={templates.map(toOption)} value={tpl} onChange={pick} />
        </Box>
      )}
      <CriteriaEditor rows={rows} setRows={setRows} />
      <Result msg={msg} />
      <Inline><Button appearance="primary" onClick={save} isDisabled={busy}>{busy ? 'Saving...' : 'Create Done Contract'}</Button></Inline>
    </Stack>
  );
};

const ProofForm = ({ rows, onDone }) => {
  const opts = rows.map((r) => ({ label: `${r.id} ${r.text.slice(0, 50)}`, value: r.id }));
  // Start on the first criterion that still needs proof (or the only one).
  const firstOpen = rows.find((r) => r.state !== 'proven') || (rows.length === 1 ? rows[0] : null);
  const [crit, setCrit] = useState(firstOpen ? opts.find((o) => o.value === firstOpen.id) : null);
  const [url, setUrl] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [gen, setGen] = useState(0); // remounts the text fields to clear them
  const submit = async () => {
    if (!crit) return setMsg({ ok: false, text: 'Pick a criterion.' });
    setBusy(true);
    const r = await invoke('submitEvidence', { criterionId: crit.value, url, text });
    setBusy(false);
    if (r.error) return setMsg({ ok: false, text: r.error });
    const v = r.verification;
    setMsg({ ok: v.status !== 'rejected', text: `Saved. Check: ${v.status}${v.reason ? ` - ${v.reason}` : ''}${v.stored ? ` (checked on the stored copy of this demo run, recorded ${v.stored.recordedAt}, because GitHub couldn't be reached)` : ''}` });
    setUrl('');
    setText('');
    setGen((g) => g + 1);
    return onDone();
  };
  return (
    <Stack space="space.100">
      <Strong>Add proof</Strong>
      <Select inputId="pc" options={opts} value={crit} onChange={setCrit} placeholder="Criterion" />
      <Textfield key={`u${gen}`} defaultValue={url} onChange={(e) => setUrl(e.target.value)} placeholder="Proof URL (PR, CI run, doc)" />
      <Textfield key={`t${gen}`} defaultValue={text} onChange={(e) => setText(e.target.value)} placeholder="Or a short written explanation" />
      <Result msg={msg} />
      <Inline><Button appearance="primary" onClick={submit} isDisabled={busy}>{busy ? 'Checking...' : 'Submit proof'}</Button></Inline>
    </Stack>
  );
};

const EditForm = ({ rows, onDone }) => {
  const opts = [{ label: 'New criterion', value: '__new' }, ...rows.map((r) => ({ label: `${r.id} ${r.text.slice(0, 50)}`, value: r.id }))];
  const [crit, setCrit] = useState(null);
  const [text, setText] = useState('');
  const [rule, setRule] = useState(RULES[0]);
  const [msg, setMsg] = useState(null);
  const [gen, setGen] = useState(0); // remounts the text field when its text is set from code
  const pick = (o) => {
    setCrit(o);
    const r = rows.find((x) => x.id === o.value);
    setText(r ? r.text : '');
    setRule(ruleOption(r ? r.proofRule : 'build-green'));
    setGen((g) => g + 1);
  };
  const save = async () => {
    if (!crit) return setMsg({ ok: false, text: 'Pick a criterion or "New criterion".' });
    const r = crit.value === '__new'
      ? await invoke('addCriterion', { text, proofRule: rule.value })
      : await invoke('editCriterion', { criterionId: crit.value, text, proofRule: rule.value });
    if (r.error) return setMsg({ ok: false, text: r.error });
    setMsg({ ok: true, text: r.unchanged ? 'No change.' : crit.value === '__new' ? `Added ${r.criterionId}.` : `Saved. Old proof for ${crit.value} is now stale.` });
    setCrit(null);
    setText('');
    setGen((g) => g + 1);
    return onDone();
  };
  return (
    <Stack space="space.100">
      <Strong>Add or edit a criterion</Strong>
      <Text>Editing a criterion's text or rule makes its existing proof stale.</Text>
      <Select inputId="ec" options={opts} value={crit} onChange={pick} placeholder="Criterion" />
      <Textfield key={`e${gen}`} defaultValue={text} onChange={(e) => setText(e.target.value)} placeholder="Criterion text" />
      <PromiseWarning text={text} rule={rule.value} />
      <Select inputId="er" options={RULES} value={rule} onChange={setRule} />
      <Result msg={msg} />
      <Inline><Button onClick={save}>Save criterion</Button></Inline>
    </Stack>
  );
};

const blockerGlance = (rows = []) => {
  const bad = rows.filter((r) => r.state && r.state !== 'proven' && !r.replacedBy);
  if (!bad.length) return null;
  return bad.slice(0, 4).map((r) => {
    // Only rejected/unverified rows have a check reason that explains the block; for the rest
    // (stale, no proof, challenged, hollow) the state itself is the reason.
    const why = ['rejected', 'unverified'].includes(r.state) ? (r.failure?.summary || r.verificationReason) : null;
    const bit = why || STATE[r.state]?.label || r.state;
    return `${r.id} ${bit}`;
  }).join(' · ');
};


// Activity: who asked Foreman what about this work item, through which route, and the answer.
// Agents over MCP and the Rovo agent act as the Jira user who connected them; that user is shown.
const ROUTE = {
  mcp: { label: 'Agent · MCP', appearance: 'new' },
  rovo: { label: 'Rovo agent', appearance: 'new' },
  panel: { label: 'In Jira', appearance: 'default' },
  gate: { label: 'Done gate', appearance: 'moved' },
};
const Activity = ({ items }) => {
  const [all, setAll] = useState(false);
  if (!items?.length) return null;
  const shown = all ? items : items.slice(0, 4);
  return (
    <Stack space="space.100">
      <Heading size="xsmall">Activity</Heading>
      {shown.map((a, i) => {
        const r = ROUTE[a.via] || ROUTE.mcp;
        return (
          <Inline key={`${a.at}-${i}`} space="space.100" alignBlock="center" shouldWrap>
            <Lozenge appearance={r.appearance}>{r.label}</Lozenge>
            {a.accountId ? <User accountId={a.accountId} /> : <Text>An automation</Text>}
            <Text><Strong>{a.tool}</Strong>: {a.outcome}</Text>
            <Text><Em>{ago(a.at)}</Em></Text>
          </Inline>
        );
      })}
      {items.length > 4 && <Inline><Button appearance="subtle" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${items.length}`}</Button></Inline>}
    </Stack>
  );
};

const App = () => {
  const [data, setData] = useState(null);
  const [panel, setPanel] = useState(null);
  const [msg, setMsg] = useState(null);
  const [live, setLive] = useState(null);
  const load = () => invoke('getContract').then(setData);
  // After anything that may have changed a verdict: reload, and tell Proof Replay and the sidebar.
  const refreshAll = () => { announce(events); return load(); };
  useEffect(() => {
    load();
  }, []);
  const recheck = async (criterionId) => {
    const r = await invoke('reverify', { criterionId });
    setMsg(r.error ? { ok: false, text: r.error } : { ok: r.verification.status === 'verified', text: `${criterionId}: ${r.verification.status} - ${r.verification.reason}` });
    refreshAll();
  };
  const checkLinked = async (criterionId) => {
    const r = await invoke('submitEvidence', { criterionId, url: '', text: '' });
    setMsg(r.error ? { ok: false, text: r.error } : { ok: r.verification.status === 'verified', text: `${criterionId}: ${r.verification.status} - ${r.verification.reason}` });
    refreshAll();
  };
  const checkDeps = async () => {
    const r = await invoke('checkDependencies');
    if (r.error) {
      setMsg({ ok: false, text: r.error });
    } else {
      const changed = (r.found || []).filter((f) => f.drift);
      const errors = (r.found || []).filter((f) => f.error);
      setMsg(changed.length
        ? { ok: false, text: `Changed since proof: ${changed.map((f) => `${f.id} (${f.drift.repo}@${(f.drift.to || '').slice(0, 7)})`).join(', ')}. Re-run to prove it again.` }
        : errors.length ? { ok: false, text: `Couldn't check: ${errors.map((f) => f.error).join('; ')}` } : { ok: true, text: 'No changes in the repos these criteria depend on since they were proven.' });
    }
    refreshAll();
  };
  const rerun = async (criterionId) => {
    const r = await invoke('rerunCriterion', { criterionId });
    if (r.error) {
      setMsg({ ok: false, text: r.error });
      return;
    }
    setMsg(null);
    setLive({ criterionId, ref: r.ref, only: r.onlyTest || null, phase: 'queued', runUrl: null, startedAt: Date.now() });
    refreshAll();
  };
  // Follow a live Foreman Verify run until it finishes, then show its verdict (the panel reloads).
  useEffect(() => {
    if (!live || ['done', 'lost', 'timeout'].includes(live.phase)) return undefined;
    const t = setTimeout(async () => {
      if (Date.now() - live.startedAt > 10 * 60 * 1000) {
        setLive({ ...live, phase: 'timeout' });
        return;
      }
      const s = await invoke('rerunStatus', { criterionId: live.criterionId }).catch(() => ({ phase: live.phase }));
      if (s.phase === 'done') {
        const v = s.verification;
        setMsg(v
          ? { ok: v.status === 'verified', text: `${live.criterionId}: fresh Foreman Verify run finished. ${v.status} - ${v.reason}` }
          : { ok: false, text: s.error || 'The run finished, but Foreman could not record it.' });
        setLive({ ...live, phase: 'done', runUrl: s.runUrl });
        refreshAll();
      } else if (s.phase === 'none') {
        setLive({ ...live, phase: 'done' });
        refreshAll();
      } else {
        setLive({ ...live, phase: s.phase, runUrl: s.runUrl || live.runUrl });
      }
    }, 8000);
    return () => clearTimeout(t);
  }, [live]);
  // Resume following a run that was started before this panel opened.
  useEffect(() => {
    const pendingRow = (data?.rows || []).find((row) => row.pendingRun);
    if (pendingRow && !live) {
      setLive({ criterionId: pendingRow.id, ref: pendingRow.pendingRun.ref, phase: 'queued', runUrl: null, startedAt: Date.parse(pendingRow.pendingRun.since) || Date.now() });
    }
  }, [data]);
  if (!data) return <Text>Loading Done Contract...</Text>;
  if (!data.contract) return <CreateContract data={data} reload={refreshAll} />;
  const r = data.readiness;
  const glance = blockerGlance(data.rows);
  return (
    <Stack space="space.200">
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={!r.ready ? 'removed' : r.total ? 'success' : 'default'} isBold>{!r.ready ? 'DONE BLOCKED' : r.total ? 'READY FOR DONE' : 'REPLACED'}</Lozenge>
          {r.total > 0 && <Text><Strong>{r.proven} of {r.total}</Strong> {r.total === 1 ? 'criterion' : 'criteria'} proven</Text>}
        </Inline>
        {r.total > 0 && <ProgressBar value={r.proven / r.total} appearance={r.ready ? 'success' : 'default'} ariaLabel={`${r.proven} of ${r.total} proven`} />}
        <Text><Em>{r.ready
          ? r.total ? 'Every promise is proven.' : 'Nothing left to prove here: a person ruled that newer work replaced what this item promised.'
          : `Foreman breaks each tested promise in the running app; a test that still passes then can't close this item.${glance ? ` Still open: ${glance}.` : ''}`}</Em></Text>
      </Stack>
      {r.breaks?.length > 0 && <BrokenPromises breaks={r.breaks} onDone={refreshAll} />}
      {data.rows.map((row) => (
        <Criterion key={row.id} row={row} onRecheck={recheck} onCheckLinked={checkLinked} onRerun={rerun} onCheckDeps={checkDeps} reload={refreshAll} />
      ))}
      {live && !['done'].includes(live.phase) && (
        <SectionMessage appearance={live.phase === 'lost' || live.phase === 'timeout' ? 'warning' : 'information'} title={`Re-running ${live.criterionId} in GitHub Actions`}>
          <Text>
            {live.phase === 'queued' && `Foreman Verify was started on ${live.ref}${live.only ? `, for ${live.only}'s approved test only` : ''}. Waiting for GitHub to pick it up...`}
            {live.phase === 'running' && 'The approved test is running now, then Foreman sabotages the page and runs it again. This usually takes 2 to 3 minutes. This panel updates by itself.'}
            {live.phase === 'lost' && 'GitHub never started the run. Try Re-run again in a minute.'}
            {live.phase === 'timeout' && 'Still running after 10 minutes. Open the run, then press More for this work item, then Refresh, when it finishes.'}
          </Text>
          {live.runUrl && <Text><Link href={live.runUrl} openNewTab>Watch the run in GitHub Actions</Link></Text>}
        </SectionMessage>
      )}
      <Result msg={msg} />
      <Activity items={data.activity} />
      <Inline space="space.100" shouldWrap>
        <Button appearance="subtle" onClick={() => setPanel(panel === 'more' ? null : 'more')}>{panel ? 'Less' : 'More for this work item'}</Button>
        {panel && <Button appearance="subtle" onClick={refreshAll}>Refresh</Button>}
        {panel && <Button appearance="subtle" onClick={() => setPanel(panel === 'proof' ? 'more' : 'proof')}>Add proof by URL</Button>}
        {panel && <Button appearance="subtle" onClick={() => setPanel(panel === 'edit' ? 'more' : 'edit')}>Edit criteria</Button>}
      </Inline>
      {panel === 'proof' && <ProofForm rows={data.rows} onDone={refreshAll} />}
      {panel === 'edit' && <EditForm rows={data.rows} onDone={refreshAll} />}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
