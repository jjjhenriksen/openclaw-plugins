import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcilePullRequest } from './github.mjs';
import { openLedger } from './ledger.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const a='a'.repeat(40), b='b'.repeat(40), c='c'.repeat(40);
const evidence=[a,b].map(sha=>({id:'commit:'+sha,kind:'commit',sha}));
const pr={number:7,base:{repo:{full_name:'Class/Team'},ref:'main',sha:b},
  head:{sha:a},state:'closed',merged:true,merge_commit_sha:c,commits:1};
const commit=(sha,verified,reason)=>({sha,commit:{verification:{verified,reason}}});
const readFor=(p,rows=[commit(a,false,'unsigned')])=>async (path,pages)=>{
  if(path.endsWith('/pulls/7')) return p;
  if(path.endsWith('/pulls/7/commits?per_page=100')) {assert.equal(pages,true);return rows;}
  if(path.endsWith('/commits/'+c)) return commit(c,true,'valid');
  assert.fail('Unexpected API path: '+path);
};

test('squash PR links exact recorded SHA and separate landed verification',async t=>{
  const result=await reconcilePullRequest('Class/Team',7,evidence,readFor(pr));
  assert.equal(result.id,'github-pr:class/team#7');
  assert.equal(result.state,'merged');
  assert.deepEqual(result.matched.map(x=>[x.sha,x.signature.status]),[[a,'unsigned']]);
  assert.deepEqual(result.notMatched.map(x=>[x.sha,x.status]),[[b,'not-in-pr']]);
  assert.equal(result.landed.sha,c);
  assert.equal(result.landed.signature.status,'verified');
  const dir=mkdtempSync(join(tmpdir(),'contributions-pr-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const ledger=openLedger(join(dir,'test.sqlite'));
  try {
    ledger.updatePullRequest('s',result);
    ledger.updatePullRequest('s',{...result,reconciledAt:'updated'});
    assert.equal(ledger.evidence('s').length,1);
    assert.equal(ledger.evidence('s')[0].reconciledAt,'updated');
  } finally {ledger.close();}
});

test('open PR test merge is not landed and missing SHAs are unknown with incomplete listing',async ()=>{
  const p={...pr,state:'open',merged:false,commits:251};
  const result=await reconcilePullRequest('Class/Team',7,evidence,readFor(p,[commit(a,false,'unknown_key')]));
  assert.equal(result.commitListComplete,false);
  assert.equal(result.landed,null);
  assert.equal(result.notMatched[0].status,'unknown');
  assert.equal(result.matched[0].signature.status,'not-verified');
  assert.equal(result.matched[0].signature.reason,'unknown_key');
});

test('reject invalid selectors, mismatched repo and PR changing mid-read',async ()=>{
  await assert.rejects(reconcilePullRequest('Class/Team',undefined,evidence,readFor(pr)),/positive PR/);
  await assert.rejects(reconcilePullRequest('Class/Other',7,evidence,readFor(pr)),/requested GitHub PR/);
  let calls=0;
  await assert.rejects(reconcilePullRequest('Class/Team',7,evidence,async (path,pages)=>{
    if(path.endsWith('/pulls/7') && ++calls===2) return {...pr,head:{sha:b}};
    return readFor(pr)(path,pages);
  }),/changed during/);
});
