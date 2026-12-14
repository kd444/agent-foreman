import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, ButtonGroup, Heading, Inline, Label, Lozenge, RadioGroup, SectionMessage, Select, Stack,
  Strong, Tab, TabList, TabPanel, Tabs, Text, TextArea, Textfield, List, ListItem, Link, Code, Em,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';

// linked-* rules hidden: they need Teamwork Graph scopes, which this build does not request.
const RULES = ['any', 'pr-merged', 'build-green', 'doc-link', 'text'];

// Templates are edited as one criterion per line: "rule: text" (rule optional, defaults to "any").
const criteriaToLines = (criteria) => criteria.map((c) => `${c.proofRule}: ${c.text}`).join('\n');
const linesToCriteria = (lines) =>
  String(lines || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/^(any|pr-merged|build-green|doc-link|text|linked-pr-merged|linked-build-green)\s*:\s*(.+)$/i);
    return m ? { proofRule: m[1].toLowerCase(), text: m[2].trim() } : { proofRule: 'build-green', text: l };
  });

const Result = ({ msg }) => {
  if (!msg) return null;
  return <SectionMessage appearance={msg.ok ? 'success' : 'error'}><Text>{msg.text}</Text></SectionMessage>;
};

const GateStatus = ({ status }) => {
  if (!status) return null;
  return (
    <Stack space="space.050">
      <Text>
        <Strong>{status.projectKey}</Strong> gate:{' '}
        <Lozenge appearance={status.attached ? 'success' : status.partial ? 'moved' : 'default'}>
          {status.attached ? 'ATTACHED' : status.partial ? 'PARTLY ATTACHED' : 'NOT ATTACHED'}
        </Lozenge>
      </Text>
      <List type="unordered">
        {status.workflows.map((w) => (
          <ListItem key={w.name}>
            {w.name}{w.editable ? '' : ' (read-only)'}:{' '}
            {w.doneTransitions.length
              ? w.doneTransitions.map((t) => `${t.name} ${t.gated ? 'gated' : 'not gated'}`).join(', ')
              : 'no transition into a Done status'}
          </ListItem>
        ))}
      </List>
    </Stack>
  );
};

const ProjectsTab = ({ data, onChanged }) => {
  const [project, setProject] = useState(null);
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const options = data.projects.map((p) => ({ label: `${p.key} - ${p.name}`, value: p.key }));

  const run = async (name, label) => {
    if (!project) return setMsg({ ok: false, text: 'Pick a project first.' });
    setBusy(name);
    setMsg(null);
    const r = await invoke(name, { projectKey: project.value });
    setBusy(null);
    if (r.status) setStatus(r.status);
    if (!r.ok) return setMsg({ ok: false, text: r.error || 'Something went wrong.' });
    if (name === 'gateStatus') return null;
    const extra = r.skipped?.length ? ` Skipped: ${r.skipped.join(', ')}.` : '';
    const detail = r.message || `${r.changed} transition(s) updated in ${(r.workflows || []).join(', ')}.`;
    setMsg({ ok: true, text: `${label}: ${detail}${extra}` });
    return onChanged();
  };

  return (
    <Stack space="space.200">
      <Text>
        Protecting a project attaches the Done gate to every transition into a Done-category status in its workflows.
        It also hides Done until every criterion is PROVEN. In a protected project, a work item without a Done Contract can't reach Done (policy blockWithoutContract). A workflow shared with other projects is gated for them too, but only protected projects block items without a contract.
      </Text>
      <Text>Protected (per Foreman's records): {data.protectedKeys.length ? data.protectedKeys.join(', ') : 'none'}</Text>
      <Box>
        <Label labelFor="project">Project</Label>
        <Select inputId="project" options={options} value={project} onChange={(v) => { setProject(v); setStatus(null); setMsg(null); }} />
      </Box>
      <ButtonGroup>
        <Button onClick={() => run('gateStatus')} isDisabled={!!busy}>{busy === 'gateStatus' ? 'Checking...' : 'Gate attached?'}</Button>
        <Button appearance="primary" onClick={() => run('protectProject', 'Protected')} isDisabled={!!busy}>
          {busy === 'protectProject' ? 'Protecting...' : 'Protect'}
        </Button>
        <Button appearance="warning" onClick={() => run('unprotectProject', 'Gate removed')} isDisabled={!!busy}>
          {busy === 'unprotectProject' ? 'Removing...' : 'Remove gate'}
        </Button>
      </ButtonGroup>
      <Result msg={msg} />
      <GateStatus status={status} />
    </Stack>
  );
};

// One click for judges and new teams: Done gate + the password-reset case with real CI proof.
const DemoLoader = ({ options, site, onLoaded }) => {
  const [project, setProject] = useState(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const go = async () => {
    if (!project) return setRes({ ok: false, error: 'Pick a project first.' });
    setBusy(true);
    setRes(null);
    try {
      const r = await invoke('loadDemo', { projectKey: project.value });
      setRes(r);
      if (r?.keys?.length && onLoaded) onLoaded();
    } catch (e) {
      setRes({ ok: false, error: `Load demo did not finish: ${String(e?.message || e).slice(0, 160)}. Check the project for created items before retrying.` });
    } finally {
      setBusy(false);
    }
    return null;
  };
  return (
    <Stack space="space.100">
      <Heading size="small">Load the Foreman demo</Heading>
      <Text>
        Attaches the Done gate to the project and creates five work items bound to real Playwright tests and real CI runs:
        SAVE20, whose agent-written test is HOLLOW (it passes even with '$80.00' removed from the page); a password reset whose test failed;
        a SAVE20 item already Done whose discount API lives in another repo that has changed since (press Check for changes);
        a refund API whose agent-written test is HOLLOW (it passes even when Foreman changes the refunded amount);
        and the password reset again after Playwright's own test healer marked the failing test fixme so CI went green (approve branch agent/reset-fixme to see Foreman refuse it).
      </Text>
      <Box>
        <Label labelFor="dproject">Project (team-managed or company-managed)</Label>
        <Select inputId="dproject" options={options} value={project} onChange={setProject} />
      </Box>
      <Inline><Button appearance="primary" onClick={go} isDisabled={busy}>{busy ? 'Loading...' : 'Load demo'}</Button></Inline>
      {res && !res.ok && res.error && <Result msg={{ ok: false, text: res.error }} />}
      {res?.steps?.length > 0 && (
        <List type="unordered">
          {res.steps.map((st) => (
            <ListItem key={st.step}>{st.ok ? 'Done' : 'Failed'}: {st.step}{st.note ? ` (${st.note})` : ''}</ListItem>
          ))}
        </List>
      )}
      {res?.keys?.length > 0 && (
        <Text>
          Open {res.keys.map((k, i) => <Link key={k} href={`${site}/browse/${k}`} openNewTab>{(i ? ', ' : '') + k}</Link>)} and try to move them to Done.
        </Text>
      )}
    </Stack>
  );
};

// Judge Passport: one guided path, a stop per claim. Each stop: what to click, what you should
// see, and how to check it without trusting Foreman. Stamps come from what Foreman recorded.
const Stop = ({ stop }) => (
  <Box padding="space.200" backgroundColor={stop.stamp ? 'color.background.success' : 'color.background.neutral.subtle'}>
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Lozenge appearance={stop.stamp ? 'success' : 'default'} isBold={Boolean(stop.stamp)}>
          {stop.stamp ? '✓ CHECKED' : stop.optional ? 'OPTIONAL' : 'NOT YET'}
        </Lozenge>
        <Heading size="xsmall">{stop.n}. {stop.title}</Heading>
        {stop.ticket && <Link href={stop.url} openNewTab>{stop.ticket}</Link>}
      </Inline>
      <Text><Strong>Try it:</Strong></Text>
      <List type="ordered">
        {stop.try.map((t) => (
          <ListItem key={t}>{t.startsWith('claude mcp add') ? <Code>{t}</Code> : t}</ListItem>
        ))}
      </List>
      <Text><Strong>You should see:</Strong> {stop.see}</Text>
      <Text><Strong>Check it without trusting Foreman:</Strong></Text>
      <List type="unordered">
        {stop.verify.map((v) => (
          <ListItem key={v.label}>{v.url ? <Link href={v.url} openNewTab>{v.label}</Link> : v.label}</ListItem>
        ))}
      </List>
      {stop.stamp && <Text><Em>Checked {new Date(stop.stamp.at).toLocaleString()} on {stop.stamp.issueKey}{stop.stamp.note ? ` (${stop.stamp.note})` : ''}.</Em></Text>}
    </Stack>
  </Box>
);

// "Try to cheat Foreman": twelve ways a coding agent could try to get past Foreman, run live through
// the app's own checks against real CI runs. Each must come back BLOCKED.
const AttackSuite = () => {
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    setRes(await invoke('runAttacks').catch((e) => ({ error: String(e?.message || e) })));
    setBusy(false);
  };
  return (
    <Box padding="space.200" backgroundColor="color.background.neutral.subtle" xcss={{ borderRadius: 'border.radius.200' }}>
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Heading size="small">Try to cheat Foreman</Heading>
          {res?.results && <Lozenge appearance={res.blocked === res.total ? 'success' : 'removed'} isBold>{`${res.blocked} of ${res.total} blocked`}</Lozenge>}
        </Inline>
        <Text>
          Twelve ways a coding agent could try to get past Foreman: a test that never checks the promise, faking Foreman&apos;s own attack,
          swapping the approved test, skipping it, borrowing another repo&apos;s green run, and more. Each runs live through the app&apos;s own checks,
          against real CI runs you can open. Nothing on your site changes. The same suite runs from a terminal: <Code>npm run attacks</Code>.
        </Text>
        <Inline><Button appearance="primary" onClick={go} isDisabled={busy}>{busy ? 'Attacking…' : res ? 'Run it again' : 'Run the attack suite'}</Button></Inline>
        {res?.error && <SectionMessage appearance="error"><Text>{res.error}</Text></SectionMessage>}
        {res?.results?.map((a) => (
          <Stack key={a.id} space="space.050">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Lozenge appearance={a.skipped || a.inconclusive ? 'default' : a.blocked ? 'success' : 'removed'} isBold>{a.skipped ? 'SKIPPED' : a.inconclusive ? "COULDN'T RUN" : a.blocked ? 'BLOCKED' : 'GOT IN'}</Lozenge>
              <Text><Strong>{a.title}</Strong></Text>
            </Inline>
            <Text><Em>{a.how}</Em></Text>
            <Text>Foreman: {a.got}{a.evidence ? ' ' : ''}{a.evidence && <Link href={a.evidence} openNewTab>The CI run</Link>}</Text>
          </Stack>
        ))}
      </Stack>
    </Box>
  );
};

const PassportTab = ({ data, site }) => {
  const [pp, setPp] = useState(null);
  const [reload, setReload] = useState(false);
  const load = () => invoke('getPassport', { site }).then((r) => setPp(r?.passport || { ready: false, stops: [] }));
  useEffect(() => { if (site) load(); }, [site]);
  const options = data.projects.map((p) => ({ label: `${p.key} - ${p.name}`, value: p.key }));
  if (!pp) return <Text>Loading the guided tour...</Text>;
  return (
    <Stack space="space.200">
      <Text>
        <Strong>Foreman breaks the app where the ticket&apos;s promise lives. If the agent&apos;s test still passes, the test is hollow and Done is refused.</Strong>
      </Text>
      <Text>
        <Strong>Guided tour.</Strong> Five stops, one per claim Agent Foreman makes. At each stop: what to click in Jira, what you should see,
        and how to check it yourself without trusting Foreman. A stop is checked off when Foreman records that you did it. About 10 minutes in all.
      </Text>
      {(!pp.ready || reload) && <DemoLoader options={options} site={site} onLoaded={() => { setReload(false); load(); }} />}
      <AttackSuite />
      {pp.ready && (
        <Stack space="space.150">
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance={pp.stamped === pp.total ? 'success' : 'inprogress'} isBold>{`${pp.stamped} of ${pp.total} checked`}</Lozenge>
            <Text>Demo in project {pp.projectKey}</Text>
            <Button appearance="subtle" onClick={load}>Refresh stamps</Button>
            {!reload && <Button appearance="subtle" onClick={() => setReload(true)}>Load a fresh demo</Button>}
          </Inline>
          {pp.stops.map((st) => <Stop key={st.id} stop={st} />)}
        </Stack>
      )}
    </Stack>
  );
};

// GitHub access: Foreman reads Foreman Verify runs from GitHub and starts Re-runs there. Public repos
// work without anything here. Private repos, and Re-run on your own repo, need this site's token.
const GithubTab = () => {
  const [state, setState] = useState(null);
  const [token, setToken] = useState('');
  const [tokenGen, setTokenGen] = useState(0); // remounts the token field to clear it after saving
  const [repo, setRepo] = useState('');
  const [msg, setMsg] = useState(null);
  const [check, setCheck] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () => invoke('getGithubAccess').then(setState);
  useEffect(() => { load(); }, []);
  const save = async (value) => {
    setBusy(true); setMsg(null);
    const r = await invoke('setGithubToken', { token: value });
    setBusy(false); setToken(''); setTokenGen((g) => g + 1);
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    setMsg({ ok: true, text: r.set ? "Saved. Foreman now uses this site's token." : "Removed. Foreman uses the app's own token (demo repos only)." });
    return load();
  };
  const runCheck = async () => {
    setBusy(true); setCheck(null);
    const r = await invoke('checkRepoAccess', { repo });
    setBusy(false);
    setCheck(r.ok ? r : { error: r.error });
  };
  return (
    <Stack space="space.200">
      <Text>
        Agent Foreman reads your Foreman Verify runs (status, logs, screenshots) from GitHub, and <Strong>Re-run</Strong> starts new runs there.
        Public repositories work without anything here. For a <Strong>private</Strong> repository, or to use <Strong>Re-run</Strong> on your own repository,
        add a fine-grained GitHub token for those repositories with <Strong>Actions: read and write</Strong>, <Strong>Contents: read</Strong> and <Strong>Metadata: read</Strong>.
      </Text>
      <Text>
        Token for this site: {state ? <Lozenge appearance={state.siteTokenSet ? 'success' : 'default'}>{state.siteTokenSet ? 'SET' : 'NOT SET'}</Lozenge> : '...'}{' '}
        {state && !state.siteTokenSet && <Em>(using the app&apos;s own token, which only reaches the demo repositories)</Em>}
      </Text>
      <Text><Em>It is stored as an encrypted Forge secret, only ever sent to api.github.com, and never shown again.</Em></Text>
      <Box>
        <Label labelFor="ghtoken">GitHub token</Label>
        <Textfield key={`tok${tokenGen}`} id="ghtoken" type="password" defaultValue="" onChange={(e) => setToken(e.target.value)} placeholder="github_pat_..." />
      </Box>
      <ButtonGroup>
        <Button appearance="primary" onClick={() => save(token)} isDisabled={busy || !token}>Save token</Button>
        {state?.siteTokenSet && <Button appearance="warning" onClick={() => save('')} isDisabled={busy}>Remove token</Button>}
      </ButtonGroup>
      <Result msg={msg} />
      <Heading size="small">Check a repository</Heading>
      <Box>
        <Label labelFor="ghrepo">Repository (owner/repo)</Label>
        <Textfield id="ghrepo" defaultValue={repo} onChange={(e) => setRepo(e.target.value)} placeholder="your-org/your-app" />
      </Box>
      <Inline><Button onClick={runCheck} isDisabled={busy || !repo}>Check access</Button></Inline>
      {check?.error && <Result msg={{ ok: false, text: check.error }} />}
      {check && !check.error && (
        <SectionMessage appearance={check.read && check.workflow && check.canStart ? 'success' : 'warning'}>
          <Text>
            {check.read ? `Readable${check.private ? ' (private)' : ''}.` : 'Not readable.'} {check.note}
          </Text>
        </SectionMessage>
      )}
    </Stack>
  );
};

const SamplesTab = ({ data, site }) => {
  const [project, setProject] = useState(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const options = data.projects.map((p) => ({ label: `${p.key} - ${p.name}`, value: p.key }));
  const go = async () => {
    if (!project) return setRes({ ok: false, error: 'Pick a project first.' });
    setBusy(true);
    setRes(null);
    setRes(await invoke('createSamples', { projectKey: project.value }));
    return setBusy(false);
  };
  return (
    <Stack space="space.200">
      <DemoLoader options={options} site={site} />
      <Heading size="small">Generic sample issues</Heading>
      <Text>
        Creates 3 work items with Done Contracts: a Story and a Bug labelled as agent work ("{data.settings.policy.agentLabel}"),
        and a Task for a human. Good for a demo.
      </Text>
      <Box>
        <Label labelFor="sproject">Project</Label>
        <Select inputId="sproject" options={options} value={project} onChange={setProject} />
      </Box>
      <Inline><Button appearance="primary" onClick={go} isDisabled={busy}>{busy ? 'Creating...' : 'Create sample issues'}</Button></Inline>
      {res && !res.ok && <Result msg={{ ok: false, text: res.error }} />}
      {res?.created?.length > 0 && (
        <List type="unordered">
          {res.created.map((c) => (
            <ListItem key={c.key}>
              <Link href={`${site}/browse/${c.key}`} openNewTab>{c.key}</Link> {c.type}, {c.criteria} criteria, contract {c.contract}
              {c.agentWork ? ', agent work' : ''}
            </ListItem>
          ))}
        </List>
      )}
      {res?.notes?.map((n) => <Text key={n}>{n}</Text>)}
    </Stack>
  );
};


// JQL over Foreman verdicts (issue property "foreman", indexed by manifest.yml).
const QUERIES = [
  ['Done, but not proven', 'status = Done AND foremanState != PROVEN'],
  ['Hollow proofs', 'foremanState = HOLLOW'],
  ['Changed since proven', 'foremanState = STALE'],
  ['Proven', 'foremanState = PROVEN'],
];
const SearchTab = ({ site }) => {
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    setBusy(true);
    try {
      const r = await invoke('refreshSearch');
      setMsg(r.error ? { ok: false, text: r.error } : { ok: true, text: `Search fields refreshed on ${r.updated} work item(s)${r.failed ? `, ${r.failed} failed` : ''}.` });
    } finally {
      setBusy(false);
    }
  };
  const base = site ? `${site}/issues/?jql=` : null;
  return (
    <Stack space="space.150">
      <Text>Foreman writes each work item's verdict into Jira's search index, so you can filter, build dashboards and use the verdict in automation:</Text>
      <List type="unordered">
        {QUERIES.map(([label, jql]) => (
          <ListItem key={jql}>
            <Text>
              <Strong>{label}</Strong>: {base ? <Link href={`${base}${encodeURIComponent(jql)}`} openNewTab>{jql}</Link> : jql}
            </Text>
          </ListItem>
        ))}
      </List>
      <Text>Fields: foremanState (PROVEN, HOLLOW, REJECTED, STALE, CHALLENGED, UNVERIFIED, MISSING), foremanProven, foremanTotal, foremanCriteria (for example "C1:HOLLOW") and foremanUpdated. Save a query as a filter to put it on a dashboard.</Text>
      <Inline><Button onClick={refresh} isDisabled={busy}>{busy ? 'Refreshing…' : 'Refresh search fields'}</Button></Inline>
      <Result msg={msg} />
    </Stack>
  );
};

const PolicyTab = ({ data, save }) => {
  const [mode, setMode] = useState(data.settings.policy.mode);
  const [label, setLabel] = useState(data.settings.policy.agentLabel);
  const [ids, setIds] = useState(data.settings.policy.agentAccountIds.join(', '));
  return (
    <Stack space="space.200">
      <RadioGroup
        name="mode"
        value={mode}
        onChange={(e) => setMode(e.target.value)}
        options={[
          { label: 'Everyone: every work item with a Done Contract needs proof before Done', value: 'everyone' },
          { label: 'Agents only: only agent work needs proof', value: 'agents-only' },
        ]}
      />
      <Text>
        Agent work = assigned to an app/agent account (Jira account type "app"), or assigned to one of the account ids below,
        or labelled with the agent label. Rovo and MCP calls run as the signed-in person, so the caller alone can't prove it's an agent.
      </Text>
      <Box>
        <Label labelFor="label">Agent label</Label>
        <Textfield id="label" defaultValue={label} onChange={(e) => setLabel(e.target.value)} />
      </Box>
      <Box>
        <Label labelFor="ids">Extra agent account ids (comma separated, optional)</Label>
        <Textfield id="ids" defaultValue={ids} onChange={(e) => setIds(e.target.value)} />
      </Box>
      <Inline>
        <Button appearance="primary" onClick={() => save({ policy: { mode, agentLabel: label, agentAccountIds: ids.split(',').map((s) => s.trim()).filter(Boolean) } })}>
          Save policy
        </Button>
      </Inline>
    </Stack>
  );
};

const TemplatesTab = ({ data, save }) => {
  const [rows, setRows] = useState(data.settings.templates.map((t) => ({ ...t, lines: criteriaToLines(t.criteria) })));
  const update = (i, patch) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const doSave = () => save({ templates: rows.map((r) => ({ id: r.id, name: r.name, issueType: r.issueType, criteria: linesToCriteria(r.lines) })) });
  return (
    <Stack space="space.200">
      <Text>One criterion per line as "rule: text". Rules: {RULES.join(', ')}. A template with no criteria is dropped on save.</Text>
      {rows.map((r, i) => (
        <Box key={r.id} padding="space.100" backgroundColor="color.background.neutral">
          <Stack space="space.100">
            <Inline space="space.100">
              <Box>
                <Label labelFor={`n${i}`}>Name</Label>
                <Textfield key={`n${r.id}`} id={`n${i}`} defaultValue={r.name} onChange={(e) => update(i, { name: e.target.value })} />
              </Box>
              <Box>
                <Label labelFor={`t${i}`}>Issue type (exact name)</Label>
                <Textfield key={`t${r.id}`} id={`t${i}`} defaultValue={r.issueType} onChange={(e) => update(i, { issueType: e.target.value })} />
              </Box>
            </Inline>
            <Label labelFor={`c${i}`}>Criteria</Label>
            <TextArea key={`c${r.id}`} id={`c${i}`} defaultValue={r.lines} onChange={(e) => update(i, { lines: e.target.value })} />
            <Inline><Button appearance="subtle" onClick={() => setRows(rows.filter((_, j) => j !== i))}>Delete template</Button></Inline>
          </Stack>
        </Box>
      ))}
      <ButtonGroup>
        <Button onClick={() => setRows([...rows, { id: `t${Date.now()}`, name: 'New template', issueType: '', lines: 'any: ' }])}>Add template</Button>
        <Button appearance="primary" onClick={doSave}>Save templates</Button>
      </ButtonGroup>
    </Stack>
  );
};

const App = () => {
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState(null);
  const [site, setSite] = useState('');
  const load = () => invoke('getAdminData').then(setData);
  useEffect(() => {
    load();
    view.getContext().then((c) => setSite(c?.siteUrl || '')).catch(() => {});
  }, []);
  const save = async (patch) => {
    setMsg(null);
    const r = await invoke('saveSettings', patch);
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    setData({ ...data, settings: r.settings });
    return setMsg({ ok: true, text: 'Saved.' });
  };
  if (!data) return <Text>Loading Agent Foreman settings...</Text>;
  if (!data.ok) return <SectionMessage appearance="error"><Text>{data.error}</Text></SectionMessage>;
  return (
    <Stack space="space.200">
      <Text>AI agents can mark Jira work Done. Agent Foreman makes them prove it.</Text>
      <Result msg={msg} />
      <Tabs id="foreman-admin">
        <TabList>
          <Tab>Guided tour</Tab>
          <Tab>Protected projects</Tab>
          <Tab>Sample data</Tab>
          <Tab>Policy</Tab>
          <Tab>Templates</Tab>
          <Tab>Search</Tab>
          <Tab>GitHub access</Tab>
        </TabList>
        <TabPanel><Box paddingBlock="space.200"><PassportTab data={data} site={site} /></Box></TabPanel>
        <TabPanel><Box paddingBlock="space.200"><ProjectsTab data={data} onChanged={load} /></Box></TabPanel>
        <TabPanel><Box paddingBlock="space.200"><SamplesTab data={data} site={site} /></Box></TabPanel>
        <TabPanel><Box paddingBlock="space.200"><PolicyTab data={data} save={save} /></Box></TabPanel>
        <TabPanel><Box paddingBlock="space.200"><TemplatesTab data={data} save={save} /></Box></TabPanel>
        <TabPanel><Box paddingBlock="space.200"><SearchTab site={site} /></Box></TabPanel>
        <TabPanel><Box paddingBlock="space.200"><GithubTab /></Box></TabPanel>
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
