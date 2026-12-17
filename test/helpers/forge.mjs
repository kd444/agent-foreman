import { registerHooks } from 'node:module';
// Runs the app's real source with in-memory Forge storage and a fake GitHub, so the write path
// (contract.js) can be tested end to end. Not live Jira, not live GitHub.
export const APP = new URL('../../src/', import.meta.url).href;
const stubs = {
 '@forge/kvs': `const m = globalThis.__kv;
  const q=(pre)=>({where:(_k,w)=>q(w),limit:()=>q(pre),cursor:()=>q(pre),getMany:async()=>({results:[...m].filter(([k])=>k.startsWith(pre)).map(([key,value])=>({key,value:structuredClone(value)}))})});
  export const kvs={get:async k=>structuredClone(m.get(k)),set:async(k,v)=>{m.set(k,structuredClone(v))},delete:async k=>{m.delete(k)},getSecret:async()=>globalThis.__token||null,setSecret:async()=>{},deleteSecret:async()=>{},query:()=>q('')};
  export const WhereConditions={beginsWith:p=>p};`,
 '@forge/api': `const call=as=>({requestJira:async(path,o={})=>{const r=globalThis.__jira(String(path),o);return {status:r.status,ok:r.status<300,json:async()=>r.body,text:async()=>JSON.stringify(r.body)}}});
  export const route=(s,...v)=>s.reduce((a,x,i)=>a+x+(v[i]??''),'');export const assumeTrustedRoute=x=>x;export const getAppContext=()=>({});
  export const fetch=(...a)=>globalThis.__fetch(...a);
  export default {asApp:()=>call('app'),asUser:()=>call('user')};`,
 '@forge/resolver': `export default class R{constructor(){this.m={}}define(k,f){this.m[k]=f}getDefinitions(){return this.m}}`,
};
globalThis.__kv=new Map(); globalThis.__token=null;
globalThis.__jira=(p)=>({status:200,body:{permissions:{EDIT_ISSUES:{havePermission:true}},fields:{status:{statusCategory:{key:'indeterminate'}}}}});
globalThis.__fetch=async()=>{throw new Error('offline')};
registerHooks({resolve:(s,c,n)=>stubs[s]?{url:'data:text/javascript,'+encodeURIComponent(stubs[s]),shortCircuit:true}:n(s,c)});
export const C=await import(APP+'contract.js'); export const V=await import(APP+'verdicts.js');
export const {criterionHash}=await import(APP+'verify/hash.js');
export const steps=o=>Object.entries(o).map(([name,conclusion])=>({name,conclusion}));
export const REPO='acme/shop', HEAD='d'.repeat(40), BLOB='b'.repeat(40);
export const h12=t=>criterionHash(t).slice(0,12);
export const spec=t=>Buffer.from(`// foreman-criterion-hash: ${criterionHash(t)}\n// foreman-criterion-text: ${t}\n`).toString('base64');
// GitHub double: texts -> one run 7 whose jobs pass and catch the attack
export const gh=(texts,{status='behind',behind=3,branch='main',over={},delay=0}={})=>{
  const R={'':{default_branch:'main'},
   '/actions/runs/7':{name:'Foreman Verify',path:'.github/workflows/foreman-verify.yml',status:'completed',conclusion:'success',head_sha:HEAD,head_branch:branch},
   '/actions/runs/7/jobs?per_page=100':{jobs:texts.map((t,i)=>({id:70+i,name:`verify C${i+1} criterion:${h12(t)}`,conclusion:'success',html_url:'https://x/j',steps:steps({'Run criterion test':'success','Counter-take: sabotaged page':'success','Integrity check':'success'})}))},
   [`/compare/main...${HEAD}`]:{ahead_by:0,behind_by:behind,status,files:[]},
   ...Object.fromEntries(texts.map((t,i)=>[`/contents/tests/foreman/C${i+1}.spec.ts?ref=${HEAD}`,{sha:BLOB,content:spec(t)}])),...over};
  const log=[];
  const f=async(url)=>{const p=String(url).replace('https://api.github.com/repos/'+REPO,'');log.push(p);if(delay)await new Promise(r=>setTimeout(r,delay));
   const v=R[p];const s=v===undefined?404:typeof v==='number'?v:200;return{status:s,ok:s===200,json:async()=>v,text:async()=>typeof v==='string'?v:JSON.stringify(v??'')}};
  f.R=R;f.log=log;return f};
export const URL7=`https://github.com/${REPO}/actions/runs/7`;
export const mk=(key,texts,rule='build-green')=>{const c=V.buildContract(key,texts.map(t=>({text:t,proofRule:rule})),{accountId:'lead'});
 if(rule==='build-green')c.criteria.forEach((k,i)=>k.approvedTest={repo:REPO,path:`tests/foreman/C${i+1}.spec.ts`,ref:'main',blobSha:BLOB,criterionVersion:1,approvedBy:'sana',at:'2026-12-01T00:00:00Z'});
 globalThis.__kv.set('contract:'+key,structuredClone(c));return c};
export const reset=()=>{globalThis.__kv.clear()};
