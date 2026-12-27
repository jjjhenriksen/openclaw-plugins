import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commits, messageEvidence, openLedger } from './ledger.mjs';

test('worktree git evidence, participant attribution and scope', async t=>{
  const dir = mkdtempSync(join(tmpdir(),'contributions-'));
  const git = (...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8'}).trim();
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  git('init','-q','-b','main');
  git('config','user.name','Fixture Git Author');
  git('config','user.email','fixture@example.invalid');
  git('commit','-q','--allow-empty','-m','Base');
  const base=git('rev-parse','HEAD'), worktree=join(dir,'task');
  git('worktree','add','-q','-b','openclaw/task',worktree);
  writeFileSync(join(worktree,'component.txt'),'prototype');
  git('-C',worktree,'add','component.txt');
  git('-C',worktree,'commit','-qm','Prototype');
  git('commit','-q','--allow-empty','-m','Unrelated main commit');
  const binding={repository:worktree,branch:'openclaw/task',base};
  const [commit,...rest]=await commits(binding);
  assert.equal(rest.length,0);
  assert.equal(commit.sha,git('-C',worktree,'rev-parse','HEAD'));
  assert.deepEqual(commit.files,['A\tcomponent.txt']);
  await assert.rejects(commits({...binding,base:git('rev-parse','HEAD')}));
  const db=openLedger(join(dir,'local','test.sqlite'));
  try {
    const message=messageEvidence({content:'Use a simpler geometry',messageId:'m1',senderId:'participant-a',channelId:'fixture'},{});
    assert.equal(messageEvidence({content:'missing ID'},{}),null);
    for(const row of [message,commit,commit]) db.put('session',row.id,row);
    assert.equal(db.evidence('session').length,2);
    assert.equal(db.evidence('other').length,0);
  } finally { db.close(); }
});
