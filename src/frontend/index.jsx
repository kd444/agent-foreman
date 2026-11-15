import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Text, Strong, Lozenge, Stack, Button, Link } from '@forge/react';
import { invoke } from '@forge/bridge';

const Criterion = ({ c, ev }) => {
  const fresh = ev && ev.criterionVersion === c.version;
  const label = !ev ? 'NO PROOF' : fresh ? 'PROVEN' : 'STALE';
  const appearance = !ev ? 'removed' : fresh ? 'success' : 'moved';
  return (
    <Stack space="space.050">
      <Text>
        <Lozenge appearance={appearance}>{label}</Lozenge> <Strong>{c.id}</Strong> (v{c.version}) {c.text}
      </Text>
      {ev && (
        <Text>
          Evidence: {ev.url ? <Link href={ev.url}>{ev.url}</Link> : ev.text} by {ev.actor?.accountId || ev.actor?.via || 'unknown'} at {ev.at}
        </Text>
      )}
    </Stack>
  );
};

const App = () => {
  const [data, setData] = useState(null);
  const load = () => invoke('getContract').then(setData);
  useEffect(() => {
    load();
  }, []);
  if (!data) return <Text>Loading Done Contract...</Text>;
  if (!data.contract) return <Text>No Done Contract for {data.issueKey}.</Text>;
  const r = data.readiness;
  return (
    <Stack space="space.100">
      <Text>
        <Strong>Done Contract v{data.contract.version}</Strong>: {r.proven} of {r.total} proven{' '}
        <Lozenge appearance={r.ready ? 'success' : 'removed'}>{r.ready ? 'READY FOR DONE' : 'DONE BLOCKED'}</Lozenge>
      </Text>
      {data.contract.criteria.map((c) => (
        <Criterion key={c.id} c={c} ev={data.contract.evidence[c.id]} />
      ))}
      <Button onClick={load}>Refresh</Button>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
