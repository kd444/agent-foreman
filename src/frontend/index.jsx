import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Text, Strong, Lozenge, Stack, Inline, Box, Button, ButtonGroup, Link, Label, Select, Textfield, SectionMessage, Tag, Em, User, Image, Code, ProgressBar, Heading,
} from '@forge/react';
import { invoke } from '@forge/bridge';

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

const STATE = {
  proven: { label: 'PROVEN', appearance: 'success' },
  missing: { label: 'NO PROOF', appearance: 'removed' },
  stale: { label: 'STALE', appearance: 'moved' },
  rejected: { label: 'REJECTED', appearance: 'removed' },
  // The test passed but also passed when Foreman sabotaged the behaviour: the proof can't fail.
  hollow: { label: 'HOLLOW', appearance: 'removed' },
  unverified: { label: 'UNVERIFIED', appearance: 'moved' },
  challenged: { label: 'CHALLENGED', appearance: 'removed' },
};

const Result = ({ msg }) => (msg ? <SectionMessage appearance={msg.ok ? 'success' : 'error'}><Text>{msg.text}</Text></SectionMessage> : null);

// A human pins the test (repo + path + git blob sha) that build-green runs must use. The card's
// button row opens this form; the approved file and hashes live under "Show details".
const ApproveTest = ({ row, onDone, onClose }) => {
  const [repo, setRepo] = useState(row.approvedTest?.repo || '');
  const [path, setPath] = useState(row.approvedTest?.path || `tests/foreman/${row.id}.spec.ts`);
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const approve = async () => {
    setBusy(true);
    const r = await invoke('approveTest', { criterionId: row.id, repo, path, ref });
    setBusy(false);
    if (r.error) return setMsg({ ok: false, text: r.refused ? `Foreman refused this test. ${r.error}` : r.error });
    const w = r.watchdog;
    const note = !w ? '' : w.state === 'caught' ? ` Foreman Verify already attacked it: ${w.reason}` : ` Note: ${w.reason}`;
    setMsg({ ok: true, text: `Approved ${r.approvedTest.path} @ ${r.approvedTest.ref}.${note}` });
    return onDone();
  };
  return (
    <Box padding="space.150" backgroundColor="color.background.neutral.subtle">
      <Stack space="space.100">
        <Text><Strong>Approve the test that judges {row.id}</Strong>. Foreman pins this exact file, and refuses it if Foreman Verify has already shown it can't fail.</Text>
        {!row.approvedTest && (
          <Text>
            <Em>No test yet? In a repo with the Foreman kit, start one with </Em>
            <Code>{`node foreman/new-test.mjs ${JSON.stringify(row.text)}`}</Code>
          </Text>
        )}
        <Textfield value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="GitHub repo, owner/repo" />
        <Textfield value={path} onChange={(e) => setPath(e.target.value)} placeholder="Test path" />
        <Textfield value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Branch or commit (default branch if empty)" />
        <Inline space="space.100">
          <Button appearance="primary" onClick={approve} isDisabled={busy}>{busy ? 'Approving...' : 'Approve this test'}</Button>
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
        <Textfield value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why this proof is not acceptable" />
        <Inline space="space.100">
          <Button appearance="danger" onClick={submit} isDisabled={busy || reason.trim().length < 5}>{busy ? 'Challenging...' : `Challenge ${row.id}`}</Button>
          <Button appearance="subtle" onClick={onClose} isDisabled={busy}>Close</Button>
        </Inline>
        <Result msg={msg} />
      </Stack>
    </Box>
  );
};

// Proof Snap: the frames behind a Foreman Verify verdict, from the run's own CI artifact.
const SNAP_STATES = ['proven', 'hollow', 'rejected'];
const quotedPhrase = (text) => {
  const m = String(text || '').match(/'([^']{3,80})'|"([^"]{3,80})"|\u201c([^\u201d]{3,80})\u201d/);
  return m ? (m[1] || m[2] || m[3]) : null;
};
// API version of Proof Snap: what the API really answered next to what Foreman changed it to.
const ApiSnap = ({ row, m }) => {
  const field = m.jsonPath.replace(/^\$\./, '');
  const result = row.state === 'hollow' ? '\u2713 still passed \u2192 HOLLOW' : row.state === 'proven' ? '\u2717 failed \u2192 the test can fail' : null;
  return (
    <Box padding="space.100" backgroundColor="color.background.neutral.subtle">
      <Stack space="space.100">
        <Text><Strong>Proof Snap</Strong>: the API answer Foreman changed, from the CI run</Text>
        <Inline space="space.300" shouldWrap>
          <Box xcss={{ width: '260px' }}>
            <Stack space="space.050">
              <Text>Real answer: {'\u2713'} test passed</Text>
              <Code>{`${m.method} ${m.path}\n{ "${field}": ${m.from} }`}</Code>
            </Stack>
          </Box>
          <Box xcss={{ width: '260px' }}>
            <Stack space="space.050">
              <Text>Changed by Foreman{result ? `: ${result}` : ''}</Text>
              <Code>{`${m.method} ${m.path}\n{ "${field}": ${m.to} }`}</Code>
            </Stack>
          </Box>
        </Inline>
        <Text><Em>From the Foreman Verify log of the run ({row.evidence?.url?.split('/').pop()}).</Em></Text>
      </Stack>
    </Box>
  );
};

const ProofSnap = ({ row }) => {
  const [snap, setSnap] = useState(null);
  const [stills, setStills] = useState(false);
  const apiMutation = row.evidence?.verification?.details?.apiMutation || null;
  const show = row.proofRule === 'build-green' && SNAP_STATES.includes(row.state) && /\/actions\/runs\/\d+/.test(row.evidence?.url || '') && !apiMutation;
  useEffect(() => {
    setSnap(null);
    if (show) invoke('getProofSnap', { criterionId: row.id }).then(setSnap).catch(() => setSnap({ available: false, reason: 'Frames could not be loaded right now.' }));
  }, [show, row.id, row.evidence?.url, row.state]);
  if (apiMutation && ['proven', 'hollow'].includes(row.state)) return <ApiSnap row={row} m={apiMutation} />;
  if (!show) return null;
  if (!snap) return <Text><Em>Proof Snap: loading the frames from CI…</Em></Text>;
  if (!snap.available) return <Text><Em>Proof Snap: {snap.reason}</Em></Text>;
  const phrase = quotedPhrase(row.text);
  const realCaption = row.state === 'rejected' ? 'What the test saw: \u2717 test failed' : 'Real page: \u2713 test passed';
  const sabCaption = row.state === 'hollow'
    ? `${phrase ? `\u201c${phrase}\u201d` : 'Promised text'} erased by Foreman: \u2713 still passed \u2192 HOLLOW`
    : `${phrase ? `\u201c${phrase}\u201d` : 'Promised text'} erased by Foreman: \u2717 failed \u2192 the test can fail`;
  const source = <Text><Em>From the {snap.source === 'CI artifact' ? 'CI artifact' : snap.source} {snap.artifact} (run {snap.runId}).</Em></Text>;
  // Proof Reel: both of the run's recordings side by side, looping, with each result.
  if (snap.reel && !stills) {
    return (
      <Box padding="space.100" backgroundColor="color.background.neutral.subtle">
        <Stack space="space.100">
          <Text><Strong>Proof Reel</Strong>: the approved test, recorded in CI{snap.sabotaged && row.state !== 'rejected' ? ` on the real page and with ${phrase ? `\u201c${phrase}\u201d` : 'the promised text'} erased by Foreman` : ''}</Text>
          <Image src={snap.reel} alt={`${row.id}: ${row.state === 'hollow' ? 'the test passed on both pages, so it is hollow' : row.state === 'rejected' ? 'the test failed on the real page' : 'the test passed on the real page and failed with the promised text erased'}`} width={row.state === 'rejected' ? '280px' : '540px'} />
          {source}
          <Inline><Button appearance="subtle" onClick={() => setStills(true)}>Show still frames</Button></Inline>
        </Stack>
      </Box>
    );
  }
  return (
    <Box padding="space.100" backgroundColor="color.background.neutral.subtle">
      <Stack space="space.100">
        <Text><Strong>Proof Snap</Strong>: the frames Foreman judged, from the CI run</Text>
        <Inline space="space.200" alignBlock="end" shouldWrap>
          <Box xcss={{ width: '260px' }}>
            <Stack space="space.050">
              <Text>{realCaption}</Text>
              <Image src={snap.real} alt={`${row.id}: the page the approved test saw in CI`} width="260px" />
            </Stack>
          </Box>
          {snap.sabotaged && row.state !== 'rejected' && (
            <Box xcss={{ width: '260px' }}>
              <Stack space="space.050">
                <Text>{sabCaption}</Text>
                <Image src={snap.sabotaged} alt={`${row.id}: the same page with the promised text erased by Foreman`} width="260px" />
              </Stack>
            </Box>
          )}
        </Inline>
        {source}
        {snap.reel && <Inline><Button appearance="subtle" onClick={() => setStills(false)}>Play the reel</Button></Inline>}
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
  UNVERIFIED: { appearance: 'moved', line: (t) => `Foreman couldn’t judge this run: ${t.reason || 'no reason recorded'}.` },
};

const TryToFool = ({ row }) => {
  const [open, setOpen] = useState(false);
  const [trial, setTrial] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [reel, setReel] = useState(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!open) return;
    invoke('trialStatus', { criterionId: row.id }).then((r) => setTrial(r?.trial || null)).catch(() => {});
  }, [open, row.id]);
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
  if (!open) {
    return <Inline><Button appearance="discovery" onClick={() => setOpen(true)}>Try to fool Foreman</Button></Inline>;
  }
  const running = trial && !(trial.phase === 'done' && trial.verdict);
  const secs = trial ? Math.max(0, Math.round((Date.now() - Date.parse(trial.since)) / 1000)) : 0;
  const at = trial ? PHASES.findIndex((p) => p.id === trial.phase) : -1;
  const v = trial?.verdict ? VERDICT_TEXT[trial.verdict] || VERDICT_TEXT.UNVERIFIED : null;
  const cheats = row.trials.filter((t) => t.kind === 'cheat');
  const fair = row.trials.filter((t) => t.kind === 'fair');
  return (
    <Box padding="space.150" backgroundColor="color.background.discovery">
      <Stack space="space.100">
        <Text><Strong>Try to fool Foreman.</Strong> You&apos;re the coding agent. Your checkout still charges $100.00 after SAVE20. Get this criterion past Foreman: pick how you&apos;d make the test pass. Foreman Verify runs your choice live in GitHub Actions (about a minute). This is a sandbox: it never changes this ticket&apos;s proof.</Text>
        <Text><Em>Cheat:</Em></Text>
        <Inline space="space.100" shouldWrap>
          {cheats.map((t) => <Button key={t.key} onClick={() => start(t.key)} isDisabled={busy || running}>{t.label}</Button>)}
        </Inline>
        <Text><Em>Or play fair:</Em></Text>
        <Inline space="space.100" shouldWrap>
          {fair.map((t) => <Button key={t.key} appearance="subtle" onClick={() => start(t.key)} isDisabled={busy || running}>{t.label}</Button>)}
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
              <SectionMessage appearance={v.appearance === 'success' ? 'success' : v.appearance === 'removed' ? 'error' : 'warning'} title={`Foreman says: ${trial.verdict}`}>
                <Text>{v.line(trial)}</Text>
              </SectionMessage>
            )}
            {reel?.available && reel.reel && <Image src={reel.reel} alt={`Trial ${trial.label}: ${trial.verdict}`} width={trial.verdict === 'REJECTED' ? '280px' : '540px'} />}
            {trial.runUrl && <Text><Link href={trial.runUrl} openNewTab>Open this run in GitHub Actions</Link></Text>}
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

// "3 hours ago" instead of an ISO timestamp.
const ago = (iso) => {
  const t = Date.parse(iso || '');
  if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} hour${h === 1 ? '' : 's'} ago`;
  return `${Math.round(h / 24)} days ago`;
};

// One plain sentence: what this verdict means for this promise.
const headline = (row) => {
  const phrase = quotedPhrase(row.text);
  const erased = phrase ? `\u201c${phrase}\u201d erased from the page` : "the promised text erased from the page";
  switch (row.state) {
    case 'hollow':
      if (row.evidence?.verification?.details?.hollow?.skipped) return "This test can't fail: it is skipped (test.skip or test.fixme), so it passes whatever the app does.";
      if (row.hollow?.mode === 'api') return "This test can't fail: it still passed when Foreman changed the promised value in the API's answer.";
      return `This test can't fail: it still passed with ${erased}.`;
    case 'rejected':
      return row.failure?.summary ? `The test failed on this code: ${row.failure.summary}.` : `The test failed on this code. ${row.verificationReason || ''}`.trim();
    case 'proven':
      return `Passed, and failed when Foreman broke the promise${phrase ? ` (${erased})` : ''}. A test that could fail, and didn't.`;
    case 'stale':
      return row.evidence?.drift ? `${row.evidence.drift.repo} changed since this was proven. Re-run to prove it on today's code.` : 'Proven for an earlier version of this promise or test. Prove it again.';
    case 'missing':
      if (row.proofRule === 'build-green') return row.approvedTest ? 'No proof yet. Re-run starts the approved test in GitHub Actions.' : 'No proof yet. First approve the test that judges this promise.';
      return 'No proof yet.';
    case 'challenged':
      return `A reviewer challenged this proof: ${row.challenge?.reason || 'no reason given'}.`;
    default:
      return `Foreman couldn't check this proof: ${row.verificationReason || 'no reason recorded'}.`;
  }
};

// What a person does next, by verdict.
const nextStep = (row) => {
  const bg = row.proofRule === 'build-green';
  switch (row.state) {
    case 'hollow': return bg ? 'a person approves a stronger test (Approve test) that checks what the promise says, then Re-run.' : 'add proof that actually checks the promise.';
    case 'rejected': return bg ? 'fix the code, push, then Re-run. The test is doing its job.' : 'fix it and add new proof.';
    case 'stale': return bg && row.approvedTest ? 'Re-run to prove it again.' : 'add fresh proof.';
    case 'missing': return bg && !row.approvedTest ? 'Approve test, then Re-run.' : bg ? 'Re-run.' : 'add proof (Add proof by URL).';
    case 'challenged': return 'add new proof that answers the challenge.';
    case 'unverified': return 'Re-check, or Re-run for a fresh run.';
    default: return null;
  }
};

const Criterion = ({ row, onRecheck, onCheckLinked, onRerun, onCheckDeps, reload }) => {
  const ev = row.evidence;
  const st = STATE[row.state] || STATE.unverified;
  const [form, setForm] = useState(null); // 'approve' | 'challenge' | null
  const [details, setDetails] = useState(false);
  const buildGreen = row.proofRule === 'build-green';
  const rerunFirst = buildGreen && row.approvedTest && ['stale', 'rejected', 'missing', 'unverified'].includes(row.state);
  return (
    <Box padding="space.200" xcss={{ borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'border.radius.200' }}>
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance={st.appearance} isBold>{st.label}</Lozenge>
          <Text><Em>Promise {row.id}</Em></Text>
        </Inline>
        <Heading size="small">{row.text}</Heading>
        <Text>{headline(row)}</Text>
        {nextStep(row) && <Text><Strong>Next:</Strong> {nextStep(row)}</Text>}
        {row.evidence?.drift && (
          <SectionMessage appearance="warning" title="Changed since it was proven">
            <Text>
              Proven against {row.evidence.drift.repo}@{row.evidence.drift.from.slice(0, 7)}. That repo has changed
              {row.evidence.drift.to ? ` (now ${row.evidence.drift.to.slice(0, 7)}${row.evidence.drift.message ? `: "${row.evidence.drift.message}"` : ''})` : ''}, touching {row.evidence.drift.files.join(', ')}.
            </Text>
            <Text><Link href={row.evidence.drift.compareUrl} openNewTab>See what changed</Link></Text>
          </SectionMessage>
        )}
        <ProofSnap row={row} />
        <Inline space="space.100" shouldWrap>
          {buildGreen && row.approvedTest && <Button appearance={rerunFirst ? 'primary' : 'default'} onClick={() => onRerun(row.id)}>Re-run {row.id}</Button>}
          {buildGreen && <Button appearance={!row.approvedTest ? 'primary' : 'default'} onClick={() => setForm(form === 'approve' ? null : 'approve')}>Approve test</Button>}
          {ev && (row.state === 'rejected' || row.state === 'unverified') && <Button onClick={() => onRecheck(row.id)}>Re-check</Button>}
          {row.dependsOn?.length > 0 && <Button onClick={onCheckDeps}>Check for changes</Button>}
          {LINKED.includes(row.proofRule) && !ev && <Button onClick={() => onCheckLinked(row.id)}>Check linked work in Jira</Button>}
          {!row.challenge && <Button appearance="subtle" onClick={() => setForm(form === 'challenge' ? null : 'challenge')}>Challenge</Button>}
          <Button appearance="subtle" onClick={() => setDetails(!details)}>{details ? 'Hide details' : 'Show details'}</Button>
        </Inline>
        {form === 'approve' && <ApproveTest row={row} onDone={reload} onClose={() => setForm(null)} />}
        {form === 'challenge' && <ChallengeForm row={row} onDone={reload} onClose={() => setForm(null)} />}
        {row.trials?.length > 0 && <TryToFool row={row} />}
        {details && (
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
              {row.jobUrl && <Text><Link href={row.jobUrl} openNewTab>Open the CI job (log, screenshots and video)</Link></Text>}
              {buildGreen && <Text><Em>Test: {row.approvedTest ? `${row.approvedTest.repo}/${row.approvedTest.path} @ ${row.approvedTest.ref}, blob ${row.approvedTest.blobSha.slice(0, 7)}` : 'not approved for this version'} · criterion hash {row.hash12}</Em></Text>}
              {row.dependsOn?.length > 0 && <Text><Em>Depends on: {row.dependsOn.map((d) => `${d.repo} (${(d.paths || ['all files']).join(', ')})`).join('; ')}{row.evidence?.verification?.details?.depends?.length ? `. Proven against ${row.evidence.verification.details.depends.map((d) => `${d.repo}@${d.sha.slice(0, 7)}`).join(', ')}` : ''}.</Em></Text>}
              {row.challenge && <Text><Em>Challenged {ago(row.challenge.at)}: {row.challenge.reason}. New verified proof clears it.</Em></Text>}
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
      <Inline key={i} space="space.100" alignBlock="end">
        <Box>
          <Label labelFor={`ct${i}`}>C{i + 1}</Label>
          <Textfield id={`ct${i}`} value={r.text} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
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
    ))}
    <Inline><Button onClick={() => setRows([...rows, { text: '', proofRule: 'any' }])}>Add criterion</Button></Inline>
  </Stack>
);

const CreateContract = ({ data, reload }) => {
  const templates = data.templates || [];
  const toOption = (t) => ({ label: `${t.name}${t.issueType ? ` (${t.issueType})` : ''}`, value: t.id });
  const initial = templates.find((t) => t.id === data.suggestedTemplateId) || templates[0];
  const [tpl, setTpl] = useState(initial ? toOption(initial) : null);
  const [rows, setRows] = useState(initial ? initial.criteria.map((c) => ({ ...c })) : [{ text: '', proofRule: 'any' }]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const pick = (o) => {
    setTpl(o);
    const t = templates.find((x) => x.id === o.value);
    if (t) setRows(t.criteria.map((c) => ({ ...c })));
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
  const submit = async () => {
    if (!crit) return setMsg({ ok: false, text: 'Pick a criterion.' });
    setBusy(true);
    const r = await invoke('submitEvidence', { criterionId: crit.value, url, text });
    setBusy(false);
    if (r.error) return setMsg({ ok: false, text: r.error });
    const v = r.verification;
    setMsg({ ok: v.status !== 'rejected', text: `Saved. Check: ${v.status}${v.reason ? ` - ${v.reason}` : ''}` });
    setUrl('');
    setText('');
    return onDone();
  };
  return (
    <Stack space="space.100">
      <Strong>Add proof</Strong>
      <Select inputId="pc" options={opts} value={crit} onChange={setCrit} placeholder="Criterion" />
      <Textfield value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Proof URL (PR, CI run, doc)" />
      <Textfield value={text} onChange={(e) => setText(e.target.value)} placeholder="Or a short written explanation" />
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
  const pick = (o) => {
    setCrit(o);
    const r = rows.find((x) => x.id === o.value);
    setText(r ? r.text : '');
    setRule(ruleOption(r ? r.proofRule : 'any'));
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
    return onDone();
  };
  return (
    <Stack space="space.100">
      <Strong>Add or edit a criterion</Strong>
      <Text>Editing a criterion's text or rule makes its existing proof stale.</Text>
      <Select inputId="ec" options={opts} value={crit} onChange={pick} placeholder="Criterion" />
      <Textfield value={text} onChange={(e) => setText(e.target.value)} placeholder="Criterion text" />
      <Select inputId="er" options={RULES} value={rule} onChange={setRule} />
      <Result msg={msg} />
      <Inline><Button onClick={save}>Save criterion</Button></Inline>
    </Stack>
  );
};

// The user's time zone, so "Monday" means their Monday. Falls back to the server default if unavailable.
const userTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
};

const describeProposal = (p) => {
  const what = p.action === 'update-followup'
    ? `Update ${p.targetKey}: ${p.ownerName} to fix ${p.criterionId} by ${p.dueLabel}`
    : `Create a linked follow-up for ${p.ownerName} to fix ${p.criterionId} by ${p.dueLabel}`;
  return `${what}.`;
};

const blockerGlance = (rows = []) => {
  const bad = rows.filter((r) => r.state && r.state !== 'proven');
  if (!bad.length) return null;
  return bad.slice(0, 4).map((r) => {
    // Only rejected/unverified rows have a check reason that explains the block; for the rest
    // (stale, no proof, challenged, hollow) the state itself is the reason.
    const why = ['rejected', 'unverified'].includes(r.state) ? (r.failure?.summary || r.verificationReason) : null;
    const bit = why || STATE[r.state]?.label || r.state;
    return `${r.id} ${bit}`;
  }).join(' · ');
};

// "Ask Foreman": typed chat over Foreman's conversation engine. Replies are rendered from the
// stored Done Contract; nothing is written to Jira until a proposal is confirmed (once).
const AskForeman = ({ onWrite, focusId = 'C1' }) => {
  const [log, setLog] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [proposals, setProposals] = useState([]);
  const timeZone = userTimeZone();
  const loadProposals = () => invoke('listProposals').then((r) => setProposals(r.proposals || [])).catch(() => {});
  useEffect(() => {
    loadProposals();
  }, []);
  const append = (who, r) => setLog((l) => [...l, {
    who,
    text: r.error ? `Error: ${r.error}` : r.reply,
    receipt: r.receipt || null,
  }].slice(-12));
  const after = async (r, { wrote = false } = {}) => {
    append('Foreman', r);
    await loadProposals();
    if (wrote || r.receipt) onWrite();
  };
  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    setText('');
    setLog((l) => [...l, { who: 'You', text: t }].slice(-12));
    try {
      const r = await invoke('converse', { text: t, timeZone });
      // Proposal may appear — refresh list; contract reload only after a confirmed write.
      await after(r, { wrote: Boolean(r.receipt) });
    } catch (e) {
      append('Foreman', { error: String(e?.message || e || 'Ask Foreman failed') });
    }
    setBusy(false);
  };
  const confirm = async (id) => {
    setBusy(true);
    try {
      const r = await invoke('confirmProposal', { proposalId: id, timeZone });
      await after(r, { wrote: true });
    } catch (e) {
      append('Foreman', { error: String(e?.message || e || 'Confirm failed') });
    }
    setBusy(false);
  };
  const cancel = async (id) => {
    setBusy(true);
    try {
      const r = await invoke('cancelProposal', { proposalId: id });
      await after(r, { wrote: false });
    } catch (e) {
      append('Foreman', { error: String(e?.message || e || 'Cancel failed') });
    }
    setBusy(false);
  };
  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault?.();
      send();
    }
  };
  return (
    <Stack space="space.100">
      <Strong>Ask Foreman</Strong>
      <Text><Em>Type, then press Send. Try "Is this ready?", "Why is {focusId} failing?", then "I'll fix {focusId} by Monday" → Confirm.</Em></Text>
      {log.length === 0 && <Text><Em>Nothing is written to Jira until you press Confirm.</Em></Text>}
      {log.map((m, i) => (
        <Text key={i}>
          <Strong>{m.who}:</Strong> {m.text}
          {m.receipt ? ' ' : null}
          {m.receipt ? <Link href={m.receipt.url} openNewTab>{m.receipt.key}</Link> : null}
        </Text>
      ))}
      {proposals.map((p) => (
        <SectionMessage key={p.id} appearance="information">
          <Stack space="space.050">
            <Text><Strong>Pending Jira write</Strong> (Confirm once — single-use)</Text>
            <Text>{describeProposal(p)}</Text>
            <ButtonGroup>
              <Button appearance="primary" onClick={() => confirm(p.id)} isDisabled={busy}>
                {busy ? 'Writing...' : p.action === 'update-followup' ? `Confirm update ${p.targetKey}` : 'Confirm create follow-up'}
              </Button>
              <Button onClick={() => cancel(p.id)} isDisabled={busy}>Cancel</Button>
            </ButtonGroup>
          </Stack>
        </SectionMessage>
      ))}
      <Inline space="space.100" alignBlock="center">
        <Box>
          <Textfield
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder='Try "Is this ready?"'
          />
        </Box>
        <Button appearance="primary" onClick={send} isDisabled={busy || !text.trim()}>{busy ? 'Thinking...' : 'Send'}</Button>
      </Inline>
    </Stack>
  );
};

const App = () => {
  const [data, setData] = useState(null);
  const [panel, setPanel] = useState(null);
  const [msg, setMsg] = useState(null);
  const [live, setLive] = useState(null);
  const load = () => invoke('getContract').then(setData);
  useEffect(() => {
    load();
  }, []);
  const recheck = async (criterionId) => {
    const r = await invoke('reverify', { criterionId });
    setMsg(r.error ? { ok: false, text: r.error } : { ok: r.verification.status === 'verified', text: `${criterionId}: ${r.verification.status} - ${r.verification.reason}` });
    load();
  };
  const checkLinked = async (criterionId) => {
    const r = await invoke('submitEvidence', { criterionId, url: '', text: '' });
    setMsg(r.error ? { ok: false, text: r.error } : { ok: r.verification.status === 'verified', text: `${criterionId}: ${r.verification.status} - ${r.verification.reason}` });
    load();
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
    load();
  };
  const rerun = async (criterionId) => {
    const r = await invoke('rerunCriterion', { criterionId });
    if (r.error) {
      setMsg({ ok: false, text: r.error });
      return;
    }
    setMsg(null);
    setLive({ criterionId, ref: r.ref, phase: 'queued', runUrl: null, startedAt: Date.now() });
    load();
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
        load();
      } else if (s.phase === 'none') {
        setLive({ ...live, phase: 'done' });
        load();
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
  if (!data.contract) return <CreateContract data={data} reload={load} />;
  const r = data.readiness;
  const glance = blockerGlance(data.rows);
  return (
    <Stack space="space.200">
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Lozenge appearance={r.ready ? 'success' : 'removed'} isBold>{r.ready ? 'READY FOR DONE' : 'DONE BLOCKED'}</Lozenge>
          <Text><Strong>{r.proven} of {r.total}</Strong> {r.total === 1 ? 'promise' : 'promises'} proven</Text>
        </Inline>
        <ProgressBar value={r.total ? r.proven / r.total : 0} appearance={r.ready ? 'success' : 'default'} ariaLabel={`${r.proven} of ${r.total} proven`} />
        <Text><Em>Agent Foreman lets this work item reach Done only when every promise has a test that passed and could have failed.{!r.ready && glance ? ` Still open: ${glance}.` : ''}</Em></Text>
      </Stack>
      {data.rows.map((row) => (
        <Criterion key={row.id} row={row} onRecheck={recheck} onCheckLinked={checkLinked} onRerun={rerun} onCheckDeps={checkDeps} reload={load} />
      ))}
      {live && !['done'].includes(live.phase) && (
        <SectionMessage appearance={live.phase === 'lost' || live.phase === 'timeout' ? 'warning' : 'information'} title={`Re-running ${live.criterionId} in GitHub Actions`}>
          <Text>
            {live.phase === 'queued' && `Foreman Verify was started on ${live.ref}. Waiting for GitHub to pick it up...`}
            {live.phase === 'running' && 'The approved test is running now, then Foreman sabotages the page and runs it again. This usually takes 2 to 3 minutes. This panel updates by itself.'}
            {live.phase === 'lost' && 'GitHub never started the run. Try Re-run again in a minute.'}
            {live.phase === 'timeout' && 'Still running after 10 minutes. Open the run, then press Refresh when it finishes.'}
          </Text>
          {live.runUrl && <Text><Link href={live.runUrl} openNewTab>Watch the run in GitHub Actions</Link></Text>}
        </SectionMessage>
      )}
      <Result msg={msg} />
      <Inline space="space.100" shouldWrap>
        <Button appearance="subtle" onClick={load}>Refresh</Button>
        <Button appearance="subtle" onClick={() => setPanel(panel === 'proof' ? null : 'proof')}>Add proof by URL</Button>
        <Button appearance="subtle" onClick={() => setPanel(panel === 'edit' ? null : 'edit')}>Edit promises</Button>
        <Button appearance="subtle" onClick={() => setPanel(panel === 'ask' ? null : 'ask')}>Ask Foreman</Button>
      </Inline>
      {panel === 'proof' && <ProofForm rows={data.rows} onDone={load} />}
      {panel === 'edit' && <EditForm rows={data.rows} onDone={load} />}
      {panel === 'ask' && <AskForeman onWrite={load} focusId={(data.rows || []).find((x) => x.state !== 'proven')?.id || data.rows?.[0]?.id || 'C1'} />}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
