import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, openSync, closeSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const oid = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const parse = row => JSON.parse(row.body);
const clip = (s, n = 1800) => typeof s === 'string' ? s.slice(0, n) : '';

export function openLedger(path) {
  if (!path || !isAbsolute(path)) throw Error('Configure an absolute database path in a private directory.');
  mkdirSync(dirname(path), {recursive:true,mode:0o700});
  closeSync(openSync(path, 'a', 0o600));
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS evidence (
      session TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(session,id));`);
  const put = db.prepare('INSERT OR IGNORE INTO evidence VALUES (?,?,?)');
  return {
    close: () => db.close(),
    put: (session, id, body) => put.run(session,id,JSON.stringify({id,...body})),
    updatePullRequest(session, row) {
      if (row.kind !== 'github-pr' || !row.id.startsWith('github-pr:')) throw Error('Expected PR evidence.');
      db.prepare('INSERT INTO evidence VALUES (?,?,?) ON CONFLICT(session,id) DO UPDATE SET body=excluded.body')
        .run(session,row.id,JSON.stringify(row));
    },
    sessions: () => db.prepare('SELECT DISTINCT session FROM evidence ORDER BY session').all().map(r=>r.session),
    evidence: session => db.prepare('SELECT body FROM evidence WHERE session=? ORDER BY rowid').all(session).map(parse),

  };
}

export function messageEvidence(event,ctx) {
  const id = ctx.messageId ?? event.messageId;
  if (!id || !clip(event.content).trim()) return null;
  const sender = ctx.senderId ?? event.senderId;
  const channel = ctx.channelId ?? event.channelId;
  const account = ctx.accountId ?? event.accountId ?? null;
  return {
    id:'message:'+JSON.stringify([channel,account,ctx.conversationId ?? null,id]),
    kind:'message',
    actor:sender && channel ? {kind:'human',channel,account,id:sender} : null,
    text:clip(event.content)
  };
}

export async function commits(binding) {
  if (!isAbsolute(binding.repository) || !oid.test(binding.base) ||
      !/^openclaw\/[a-z0-9][a-z0-9-]*$/.test(binding.branch)) throw Error('Invalid worktree binding.');
  const git = async (...args) => (await exec('git',['--no-replace-objects','-C',binding.repository,...args],
    {timeout:5000,maxBuffer:1024*1024})).stdout.trim();
  const tip = await git('show-ref','--hash','--verify','refs/heads/'+binding.branch);
  if (!oid.test(tip)) throw Error('Invalid branch tip.');
  await git('merge-base','--is-ancestor',binding.base,tip);
  // Do not attribute imported merge ancestry to the task. Keep the actual merge commit.
  const hashes = (await git('rev-list','--first-parent','--max-count=201',binding.base+'..'+tip)).split('\n').filter(Boolean);
  if (hashes.length>200) throw Error('More than 200 commits; choose a narrower session baseline.');
  const evidence = [];
  for (const sha of hashes.reverse()) {
    const [author,email,subject] = (await git('show','-s','--format=%an%x00%ae%x00%s',sha)).split('\0');
    const files = (await git('diff-tree','--no-commit-id','--name-status','-r','--first-parent','--diff-merges=first-parent',sha)).split('\n').filter(Boolean).slice(0,60);
    evidence.push({id:'commit:'+sha,kind:'commit',sha,branch:binding.branch,author,email,subject:clip(subject,500),files});
  }
  return evidence;
}
