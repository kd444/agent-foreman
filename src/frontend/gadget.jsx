// Dashboard gadget "Done, but not proven": for one project, how many items reached Done without a
// proof that could fail, and which promises Foreman broke while their tests stayed green.
import React, { useEffect, useState } from 'react';
import { invoke as bridgeInvoke, view } from '@forge/bridge';
import { withRetry } from './retry.js';
import ForgeReconciler, {
  Box, Button, Em, ErrorMessage, Form, Heading, Inline, Link, Lozenge, SectionMessage, Stack, Strong, Text, Textfield, useForm, useProductContext,
} from '@forge/react';
import { caughtLine } from '../caught.js';

const invoke = withRetry(bridgeInvoke);

const APPEARANCE = { hollow: 'removed', rejected: 'removed', proven: 'success', stale: 'moved', challenged: 'moved' };

const Edit = ({ config }) => {
  const { handleSubmit, register, formState } = useForm({ defaultValues: { projectKey: config?.projectKey || '' } });
  return (
    <Form onSubmit={handleSubmit((d) => view.submit({ projectKey: String(d.projectKey || '').trim().toUpperCase() }))}>
      <Stack space="space.100">
        <Text>Project key</Text>
        <Textfield {...register('projectKey', { required: { value: true, message: 'Project key is required' } })} />
        {formState.errors.projectKey?.message && <ErrorMessage>{formState.errors.projectKey.message}</ErrorMessage>}
        <Button type="submit" appearance="primary">Save</Button>
      </Stack>
    </Form>
  );
};

const Big = ({ n, label, bad }) => (
  <Box padding="space.150" backgroundColor={n && bad ? 'color.background.danger' : n ? 'color.background.success' : 'color.background.neutral'} xcss={{ borderRadius: 'border.radius.200', minWidth: '120px' }}>
    <Stack space="space.0">
      <Heading size="large">{String(n)}</Heading>
      <Text><Strong>{label}</Strong></Text>
    </Stack>
  </Box>
);

const View = () => {
  const [data, setData] = useState(null);
  useEffect(() => { invoke('getGadget').then(setData).catch(() => setData({ error: 'Could not load.' })); }, []);
  if (!data) return <Text>Loading…</Text>;
  if (data.needsConfig) return <Text>Choose a project in this gadget’s settings.</Text>;
  if (data.error) return <SectionMessage appearance="warning"><Text>{data.error}</Text></SectionMessage>;
  const flagged = data.items.filter((i) => i.doneNotProven || ['hollow', 'rejected', 'stale'].includes(i.state)).slice(0, 8);
  return (
    <Stack space="space.200">
      {data.caught && <Text><Strong>{caughtLine(data.caught)}</Strong></Text>}
      <Inline space="space.150" shouldWrap>
        <Big n={data.tiles.doneNotProven} label="Done, but not proven" bad />
        <Big n={data.tiles.hollow} label="Hollow: test missed the break" bad />
        <Big n={data.tiles.proven} label="Proven" />
      </Inline>
      {flagged.length ? (
        <Stack space="space.075">
          {flagged.map((i) => (
            <Inline key={i.issueKey} space="space.100" alignBlock="center">
              <Lozenge appearance={APPEARANCE[i.state] || 'default'} isBold={i.state === 'hollow'}>{String(i.state).toUpperCase()}</Lozenge>
              <Link href={`/browse/${i.issueKey}`} openNewTab={false}>{i.issueKey}</Link>
              <Text>{i.summary}</Text>
              {i.doneNotProven && <Lozenge appearance="removed">Done</Lozenge>}
            </Inline>
          ))}
        </Stack>
      ) : <Text><Em>Every Done item in {data.projectKey} has a proof that could have failed.</Em></Text>}
      {data.record?.length ? (
        <Stack space="space.075">
          <Heading size="small">Agent record</Heading>
          {data.record.slice(0, 6).map((r) => (
            <Inline key={r.agent} space="space.100" alignBlock="center" shouldWrap>
              <Text><Strong>{r.agent}</Strong></Text>
              <Text>{`${r.proofs} ${r.proofs === 1 ? 'proof' : 'proofs'} · ${r.streak || 0} proven in a row`}</Text>
              {r.testified ? <Lozenge appearance={r.contradicted ? 'removed' : 'success'} isBold={r.contradicted > 0}>{`${r.contradicted} of ${r.testified} agent claims contradicted`}</Lozenge> : <Lozenge>no claims</Lozenge>}
              {r.hollow ? <Lozenge appearance="removed">{`${r.hollow} hollow`}</Lozenge> : null}
            </Inline>
          ))}
        </Stack>
      ) : null}
      <Text><Em>Hollow: Foreman broke the promise and the test stayed green. A claim is an agent’s own sentence on what its test catches; Foreman checks it by attack.</Em></Text>
    </Stack>
  );
};

const App = () => {
  const context = useProductContext();
  if (!context) return <Text>Loading…</Text>;
  return context.extension?.entryPoint === 'edit' ? <Edit config={context.extension.gadgetConfiguration} /> : <View />;
};

ForgeReconciler.render(<App />);
