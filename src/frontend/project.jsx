// "Agent Foreman" project tab: where a lead sees, for the whole project, which Done items are really
// proven, which proofs can't fail (HOLLOW), which failed, and which went stale. Worst first.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, DynamicTable, EmptyState, Heading, Image, Inline, Link, Lozenge, ProgressTracker, SectionMessage, Stack, Strong, Text, Em,
} from '@forge/react';
import { invoke as bridgeInvoke, view } from '@forge/bridge';
import { withRetry } from './retry.js';
import { STATE, ago, headline, nextStep } from './verdict.js';
import { caughtLine } from '../caught.js';

const invoke = withRetry(bridgeInvoke);

// Two colours only: red for what blocks trust, green for proven, grey for the rest.
// Tiles at zero are hidden, except the two a lead always wants to see.
const TILES = [
  { key: 'doneNotProven', label: 'Done, but not proven', note: 'Marked Done without a proof that could fail', bad: true, always: true },
  { key: 'proven', label: 'Proven', note: 'A test that could fail, and didn’t', good: true, always: true },
  { key: 'hollow', label: 'Hollow', note: 'The test passes even when the promise is broken', bad: true },
  { key: 'rejected', label: 'Rejected', note: 'The test failed on the code', bad: true },
  { key: 'awaitingMerge', label: 'Awaiting merge', note: 'Proven on a branch, not yet on main' },
  { key: 'stale', label: 'Stale', note: 'The code, the promise or the test changed since the last verdict' },
  { key: 'missing', label: 'No proof yet', note: 'Waiting for a test or a run' },
];

const tileBg = (t, n) => (!n ? 'color.background.neutral' : t.bad ? 'color.background.danger' : t.good ? 'color.background.success' : 'color.background.neutral');

const Tile = ({ t, n }) => (
  <Box padding="space.200" backgroundColor={tileBg(t, n)} xcss={{ borderRadius: 'border.radius.200', width: '152px' }}>
    <Stack space="space.050">
      <Heading size="xlarge">{String(n)}</Heading>
      <Text><Strong>{t.label}</Strong></Text>
      <Text><Em>{t.note}</Em></Text>
    </Stack>
  </Box>
);

// The Guided tour, as a tracker: checked stops are done, the first open one is current.
const Tour = ({ passport, site }) => {
  if (!passport?.ready) return null;
  const req = passport.stops.filter((s) => !s.optional);
  const current = req.find((s) => !s.stamp);
  return (
    <Box padding="space.200" backgroundColor="color.background.neutral.subtle" xcss={{ borderRadius: 'border.radius.200' }}>
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Heading size="small">Guided tour</Heading>
          <Lozenge appearance={passport.stamped === passport.total ? 'success' : 'inprogress'}>{`${passport.stamped} of ${passport.total} checked`}</Lozenge>
        </Inline>
        <ProgressTracker items={req.map((s) => ({ id: s.id, label: s.title, percentageComplete: s.stamp ? 100 : 0, status: s.stamp ? 'visited' : s === current ? 'current' : 'unvisited' }))} />
        {current ? (
          <Stack space="space.050">
            <Text><Strong>Next: {current.title}.</Strong> {current.try[0]}</Text>
            <Text><Em>You should see: {current.see}</Em></Text>
            {current.url && <Text><Link href={current.url}>Open {current.ticket}</Link></Text>}
          </Stack>
        ) : (
          <Text>Every claim checked. Each one also lists how to verify it without trusting Foreman: Jira settings → Marketplace apps → Agent Foreman → Guided tour.</Text>
        )}
        {passport.stops.find((s) => s.id === 'fool') && (
          <Text>Want to play the cheating agent? <Link href={`${site}/browse/${passport.stops.find((s) => s.id === 'fool').ticket}`}>Try to fool Foreman</Link> on the SAVE20 item.</Text>
        )}
      </Stack>
    </Box>
  );
};

const Detail = ({ issueKey, site, onClose }) => {
  const [item, setItem] = useState(null);
  useEffect(() => { setItem(null); invoke('getItem', { issueKey }).then(setItem); }, [issueKey]);
  return (
    <Box padding="space.200" xcss={{ borderColor: 'color.border', borderStyle: 'solid', borderWidth: 'border.width', borderRadius: 'border.radius.200' }}>
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Heading size="small">{issueKey}</Heading>
          <Link href={`${site}/browse/${issueKey}`}>Open the work item</Link>
          <Button appearance="subtle" onClick={onClose}>Close</Button>
        </Inline>
        {!item && <Text>Loading the proof…</Text>}
        {item?.error && <SectionMessage appearance="error"><Text>{item.error}</Text></SectionMessage>}
        {item?.rows?.map((row) => {
          const st = STATE[row.state] || STATE.unverified;
          return (
            <Stack key={row.id} space="space.050">
              <Inline space="space.100" alignBlock="center"><Lozenge appearance={st.appearance} isBold>{st.label}</Lozenge><Text><Strong>{row.text}</Strong></Text></Inline>
              <Text>{headline(row)}</Text>
              {nextStep(row) && <Text><Em>Next: {nextStep(row)}</Em></Text>}
              {item.snap?.criterionId === row.id && (
                <Stack space="space.050">
                  <Text><Em>Proof Replay from CI run {item.snap.runId}: the real page next to the page with the promise erased.</Em></Text>
                  <Image src={item.snap.reel} alt={`${issueKey} ${row.id}: ${st.label}`} width="540px" />
                </Stack>
              )}
            </Stack>
          );
        })}
      </Stack>
    </Box>
  );
};

const App = () => {
  const [data, setData] = useState(null);
  const [site, setSite] = useState('');
  const [passport, setPassport] = useState(null);
  const [open, setOpen] = useState(null);
  const load = () => invoke('getOverview').then(setData);
  useEffect(() => {
    load();
    view.getContext().then((c) => {
      const s = c?.siteUrl || '';
      setSite(s);
      invoke('getPassport', { site: s }).then((r) => setPassport(r?.passport || null)).catch(() => {});
    }).catch(() => {});
  }, []);
  if (!data) return <Text>Loading this project&apos;s Done Contracts…</Text>;
  if (data.error) return <SectionMessage appearance="error"><Text>{data.error}</Text></SectionMessage>;
  const t = data.tiles;
  const flagged = data.items.filter((i) => i.doneNotProven);
  return (
    <Stack space="space.300">
      <Stack space="space.100">
        <Heading size="large">Is Done really done in {data.projectKey}?</Heading>
        <Text>
          Agent Foreman lets a work item reach Done only when each criterion has a test that passed and could have failed.
          Before it trusts a passing test, it attacks the proof: it erases the promised text from the page, or changes the promised value in the API, and the test must notice.
        </Text>
        {data.caught && <Heading size="medium">{caughtLine(data.caught)}</Heading>}
      </Stack>
      {data.items.length === 0 ? (
        <EmptyState
          header="No Done Contracts in this project yet"
          description="Open any work item and create its Done Contract from the Agent Foreman panel, or load the demo: Jira settings → Marketplace apps → Agent Foreman → Guided tour → Load demo."
        />
      ) : (
        <Stack space="space.300">
          {flagged.length > 0 && (
            <SectionMessage appearance="error" title={`${flagged.length} work item${flagged.length === 1 ? ' is' : 's are'} Done without a proof that could fail`}>
              <Stack space="space.050">
                {flagged.map((i) => <Text key={i.issueKey}><Link href={`${site}/browse/${i.issueKey}`}>{i.issueKey}</Link> {i.summary} · {i.open.join(', ')}</Text>)}
              </Stack>
            </SectionMessage>
          )}
          <Inline space="space.150" shouldWrap>
            {TILES.filter((x) => x.always || t[x.key]).map((x) => <Tile key={x.key} t={x} n={t[x.key]} />)}
          </Inline>
          {open && <Detail issueKey={open} site={site} onClose={() => setOpen(null)} />}
          <Stack space="space.050">
            <Heading size="medium">{data.priorityLine}</Heading>
            <Text><Em>Ordered by rule: Done without proof and hollow tests first, then failing or stale proof, then the rest.</Em></Text>
          </Stack>
          <DynamicTable
            head={{ cells: [
              { key: 'priority', content: 'Look at' },
              { key: 'item', content: 'Work item' },
              { key: 'status', content: 'Jira status' },
              { key: 'foreman', content: 'Foreman' },
              { key: 'proven', content: 'Criteria proven' },
              { key: 'checked', content: 'Last checked' },
              { key: 'proof', content: '' },
            ] }}
            rows={data.items.map((i) => {
              const st = STATE[i.state] || STATE.unverified;
              return {
                key: i.issueKey,
                cells: [
                  { key: 'priority', content: i.priority ? <Stack space="space.050"><Lozenge appearance={i.priority.appearance} isBold={i.priority.rank === 1}>{i.priority.label}</Lozenge><Text><Em>{i.priority.why}</Em></Text></Stack> : <Text>—</Text> },
                  { key: 'item', content: <Text><Link href={`${site}/browse/${i.issueKey}`}>{i.issueKey}</Link> {i.summary}</Text> },
                  { key: 'status', content: <Text>{i.status}{i.doneNotProven ? ' ⚠' : ''}</Text> },
                  { key: 'foreman', content: <Lozenge appearance={st.appearance} isBold>{st.label}</Lozenge> },
                  { key: 'proven', content: <Text>{`${i.proven} of ${i.total}`}</Text> },
                  { key: 'checked', content: <Text>{ago(i.updated)}</Text> },
                  { key: 'proof', content: <Button appearance="subtle" onClick={() => setOpen(i.issueKey)}>Show proof</Button> },
                ],
              };
            })}
            rowsPerPage={15}
          />
          <Tour passport={passport} site={site} />
          {data.record?.length ? (
            <Stack space="space.100">
              <Heading size="small">Agent record</Heading>
              <Text>Every proof an agent sent in this project, and what Foreman found when it broke the app. <Strong>Proven in a row</Strong> counts PROVEN proofs since the agent&apos;s last HOLLOW one. It is a record for people to read, not a permission: a person still approves every test. Agent names are self-reported.</Text>
              <DynamicTable
                caption="Agents that sent proof in this project"
                head={{ cells: [
                  { key: 'agent', content: 'Agent' },
                  { key: 'proofs', content: 'Proofs sent' },
                  { key: 'hollow', content: 'Found hollow' },
                  { key: 'streak', content: 'Proven in a row' },
                  { key: 'claims', content: 'Agent claims upheld' },
                  { key: 'contra', content: 'Contradicted' },
                ] }}
                rows={data.record.map((r) => ({
                  key: r.agent,
                  cells: [
                    { key: 'agent', content: <Text><Strong>{r.agent}</Strong></Text> },
                    { key: 'proofs', content: <Text>{String(r.proofs)}</Text> },
                    { key: 'hollow', content: r.hollow ? <Lozenge appearance="removed" isBold>{String(r.hollow)}</Lozenge> : <Text>0</Text> },
                    { key: 'streak', content: <Text>{String(r.streak || 0)}</Text> },
                    { key: 'claims', content: <Text>{r.testified ? `${r.upheld} upheld of ${r.testified}` : 'none made'}</Text> },
                    { key: 'contra', content: r.contradicted ? <Lozenge appearance="removed" isBold>{String(r.contradicted)}</Lozenge> : <Text>0</Text> },
                  ],
                }))}
              />
            </Stack>
          ) : null}
          <Inline space="space.100" alignBlock="center">
            <Button appearance="subtle" onClick={load}>Refresh</Button>
            {data.hiddenDemo > 0 && <Text><Em>{data.hiddenDemo} items from earlier demo loads are hidden.</Em></Text>}
          </Inline>
        </Stack>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
