import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const shaPattern = /^[a-f0-9]{40}$/;
const mediaHeaders = ['-H','Accept: application/vnd.github+json','-H','X-GitHub-Api-Version: 2022-11-28'];

export async function readGitHub(path, paginated = false) {
  const {stdout} = await exec('gh',['api','--hostname','github.com','--method','GET',...mediaHeaders,
    ...(paginated ? ['--paginate','--slurp'] : []),path],
    {timeout:60_000,maxBuffer:24*1024*1024,env:{...process.env,GH_PROMPT_DISABLED:'1'}});
  const payload = JSON.parse(stdout);
  if (!paginated) return payload;
  if (!Array.isArray(payload) || payload.some(page=>!Array.isArray(page))) throw Error('Invalid GitHub pagination response.');
  return payload.flat();
}

function signature(commit) {
  const v = commit?.commit?.verification;
  return {source:'github',status:typeof v?.verified !== 'boolean' ? 'unknown'
    : v.verified ? 'verified' : v.reason === 'unsigned' ? 'unsigned' : 'not-verified',
    reason:typeof v?.reason === 'string' ? v.reason : null,
    verifiedAt:typeof v?.verified_at === 'string' ? v.verified_at : null};
}

export async function reconcilePullRequest(repo, number, evidence, read = readGitHub) {
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/.test(repo) ||
      ['.','..'].includes(repo.split('/')[1]) ||
      !/^[1-9][0-9]*$/.test(String(number)) || !Number.isSafeInteger(Number(number)))
    throw Error('Expected a GitHub OWNER/REPO and a positive PR number.');
  const root = 'repos/'+repo, path = root+'/pulls/'+number;
  const pr = await read(path);
  if (pr?.number !== Number(number) || pr.base?.repo?.full_name?.toLowerCase() !== repo.toLowerCase() ||
      !['open','closed'].includes(pr.state) || typeof pr.merged !== 'boolean')
    throw Error('Response does not identify the requested GitHub PR.');
  const rows = await read(path+'/commits?per_page=100',true);
  if (!Array.isArray(rows) || rows.some(c=>!shaPattern.test(c?.sha ?? ''))) throw Error('Invalid GitHub PR commit data.');
  const remote = new Map(rows.map(c=>[c.sha,c]));
  // GitHub caps the PR commits endpoint at 250. Don't assert absence from a partial list.
  const complete = Number.isSafeInteger(pr.commits) && remote.size === pr.commits;
  const matched = [], notMatched = [];
  for (const item of evidence) {
    if (item.kind !== 'commit' || !shaPattern.test(item.sha)) continue;
    if (remote.has(item.sha)) matched.push({sha:item.sha,evidenceId:item.id,signature:signature(remote.get(item.sha))});
    else notMatched.push({sha:item.sha,evidenceId:item.id,status:complete?'not-in-pr':'unknown'});
  }
  let landed = null;
  // An open PR's merge_commit_sha can be a synthetic test merge; never report it as landed.
  if (pr.merged) {
    if (!shaPattern.test(pr.merge_commit_sha ?? '')) throw Error('Merged PR lacks a valid result SHA.');
    const commit = remote.get(pr.merge_commit_sha) ?? await read(root+'/commits/'+pr.merge_commit_sha);
    if (commit?.sha !== pr.merge_commit_sha) throw Error('GitHub returned the wrong merge-result SHA.');
    landed = {sha:commit.sha,signature:signature(commit)};
  }
  // Recheck the PR snapshot so a push or merge during pagination cannot silently mix revisions.
  const after = await read(path);
  if (after?.head?.sha !== pr.head?.sha || after?.base?.sha !== pr.base?.sha ||
      after?.merged !== pr.merged || after?.merge_commit_sha !== pr.merge_commit_sha ||
      after?.commits !== pr.commits || after?.state !== pr.state)
    throw Error('PR changed during reconciliation; retry.');
  return {id:'github-pr:'+repo.toLowerCase()+'#'+number,kind:'github-pr',
    repository:repo.toLowerCase(),number:Number(number),url:'https://github.com/'+repo+'/pull/'+number,
    state:pr.merged?'merged':pr.state,head:pr.head?.sha ?? null,base:pr.base?.ref ?? null,
    mergedAt:pr.merged_at ?? null,commitListComplete:complete,matched,notMatched,landed,
    reconciledAt:new Date().toISOString()};
}
