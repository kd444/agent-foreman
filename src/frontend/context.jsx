// Compact Done Contract summary for the issue sidebar (jira:issueContext).
// Always visible on the issue, unlike the issue panel; shows each criterion's verdict and
// points to the full panel for proof, approvals and Ask Foreman.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Text, Strong, Lozenge, Stack, Inline, Spinner, Em } from '@forge/react';
import { invoke as bridgeInvoke, events } from '@forge/bridge';
import { whenChanged } from './changed.js';
import { withRetry } from './retry.js';
import { pageStoodStill } from '../promiseCheck.js';

const invoke = withRetry(bridgeInvoke);

const STATE = {
  proven: { label: 'PROVEN', appearance: 'success' },
  hollow: { label: 'HOLLOW', appearance: 'removed' },
  rejected: { label: 'REJECTED', appearance: 'removed' },
  challenged: { label: 'CHALLENGED', appearance: 'moved' },
  missing: { label: 'NO PROOF', appearance: 'default' },
  stale: { label: 'STALE', appearance: 'moved' },
  unverified: { label: 'UNVERIFIED', appearance: 'default' },
  'awaiting-merge': { label: 'AWAITING-MERGE', appearance: 'default' },
  inconclusive: { label: 'INCONCLUSIVE', appearance: 'default' },
};

const App = () => {
  const [data, setData] = useState(null);
  useEffect(() => {
    invoke('getContract').then(setData).catch((e) => setData({ error: String(e?.message || e) }));
    // A failed reload keeps what is already on screen.
    return whenChanged(events, () => invoke('getContract').then(setData).catch(() => {}));
  }, []);
  if (!data) return <Spinner />;
  if (data.error) return <Text>{data.error}</Text>;
  if (!data.contract) return <Text>No Done Contract on this work item yet. Open “View app actions” → Done Contract to add one.</Text>;
  const r = data.readiness;
  return (
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={r.ready ? 'success' : 'removed'}>{r.ready ? 'READY FOR DONE' : 'DONE BLOCKED'}</Lozenge>
        <Text>{r.total ? `${r.proven} of ${r.total} proven` : 'Replaced by newer work'}</Text>
      </Inline>
      {(data.rows || []).map((row) => {
        const st = STATE[row.state] || STATE.unverified;
        const why = row.state === 'hollow'
          ? (pageStoodStill(row.evidence?.verification?.details) ? "The page didn't follow the API's answer when Foreman changed it." : 'Test still passed when Foreman sabotaged it.')
          : row.failure?.summary || (['rejected', 'unverified'].includes(row.state) ? row.verificationReason : null);
        return (
          <Stack key={row.id} space="space.050">
            <Inline space="space.075" alignBlock="center">
              <Lozenge appearance={st.appearance}>{st.label}</Lozenge>
              <Strong>{row.id}</Strong>
            </Inline>
            <Text>{row.text}</Text>
            {why && <Text><Em>{why}</Em></Text>}
          </Stack>
        );
      })}
      <Text><Em>Full details, proof and Ask Foreman: View app actions → Done Contract.</Em></Text>
    </Stack>
  );
};

ForgeReconciler.render(<App />);
