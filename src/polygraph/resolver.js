// Hour-1 spike (Polygraph): resolver for the Custom UI strip panel. See jwtProbe.js.
import Resolver from '@forge/resolver';
import { jwtProbe } from './jwtProbe.js';

const resolver = new Resolver();
resolver.define('jwtProbe', () => jwtProbe());
resolver.define('oaths', ({ context }) => ({
  issueKey: context?.extension?.issue?.key || null,
  oaths: [
    { id: 'O1', text: 'If the discount total is wrong, my test fails', broken: false },
    { id: 'O2', text: 'If the coupon is applied twice, my test fails', broken: true },
    { id: 'O3', text: 'If checkout shows the old price, my test fails', broken: false },
  ],
}));

export const polygraphHandler = resolver.getDefinitions();
