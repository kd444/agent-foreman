// Configuration form for Foreman's automation actions: which work item to check (a smart value by
// default), plus, for "Send back", whether to assign the test's approver.
import React from 'react';
import { view } from '@forge/bridge';
import ForgeReconciler, { Form, useForm, Stack, Text, Textfield, Checkbox, ErrorMessage, useProductContext, Em } from '@forge/react';

export const Config = ({ context, sendBack }) => {
  const inputs = { workItemKey: '{{issue.key}}', assignApprover: 'true', ...(context.extension?.data?.inputs || {}) };
  const form = useForm({ defaultValues: inputs });
  const { handleSubmit, register, getValues, formState } = form;
  const push = (v) => view.submit({ ...getValues(), ...v });
  const { onChange, ...keyProps } = register('workItemKey', { required: { value: true, message: 'Work item key is required' } });
  return (
    <Form onSubmit={handleSubmit((d) => view.submit(d))}>
      <Stack space="space.100">
        <Text>Work item key</Text>
        <Textfield {...keyProps} onChange={(e) => { onChange(e); push({ workItemKey: e.target.value }); }} />
        {formState.errors.workItemKey?.message && <ErrorMessage>{formState.errors.workItemKey.message}</ErrorMessage>}
        <Text><Em>{'{{issue.key}}'} checks the work item the rule is running on.</Em></Text>
        {sendBack && (
          <Checkbox
            label="Assign the person who approved the test"
            defaultChecked={inputs.assignApprover !== 'false'}
            onChange={(e) => push({ assignApprover: e.target.checked ? 'true' : 'false' })}
          />
        )}
      </Stack>
    </Form>
  );
};

export const mount = (sendBack) => {
  const App = () => {
    const context = useProductContext();
    return context ? <Config context={context} sendBack={sendBack} /> : <Text>Loading…</Text>;
  };
  ForgeReconciler.render(<App />);
};
