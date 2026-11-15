import Resolver from '@forge/resolver';
import { loadContract, readiness } from '../contract';

const resolver = new Resolver();

resolver.define('getContract', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  const contract = issueKey ? await loadContract(issueKey) : null;
  return { issueKey, contract, readiness: readiness(contract) };
});

export const handler = resolver.getDefinitions();
