// Settings for the Promise spec Confluence macro: which Jira work items it reads.
import React, { useEffect, useState } from 'react';
import { view } from '@forge/bridge';
import ForgeReconciler, { Button, Form, HelperMessage, Label, Stack, Textfield, useForm } from '@forge/react';

const Config = () => {
  const [keys, setKeys] = useState(null);
  useEffect(() => { view.getContext().then((c) => setKeys(c?.extension?.config?.keys || '')).catch(() => setKeys('')); }, []);
  const { handleSubmit, register } = useForm();
  if (keys === null) return null;
  return (
    <Form onSubmit={handleSubmit((d) => view.submit({ config: { keys: String(d.keys || '').trim() } }))}>
      <Stack space="space.100">
        <Label labelFor="keys">Jira work items</Label>
        <Textfield id="keys" defaultValue={keys} placeholder="FMN-70, FMN-71" {...register('keys')} />
        <HelperMessage>Up to 5 keys. Each promise shows here with the proof Foreman found. Readers see only work items they can see in Jira.</HelperMessage>
        <Button type="submit" appearance="primary">Save</Button>
      </Stack>
    </Form>
  );
};

ForgeReconciler.render(<Config />);
