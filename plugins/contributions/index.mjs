import { externalEvidence } from './external-evidence.mjs';
import { reconcilePullRequest } from './github.mjs';
import { summarizeEvidence } from './summary.mjs';
import { isIncognitoSessionKey } from 'openclaw/plugin-sdk/session-key-runtime';
import { definePluginEntry } from 'openclaw/plugin-sdk/plugin-entry';
import { commits, messageEvidence, openLedger } from './ledger.mjs';

const name = 'contributions';
const description = 'Inspect and review opted-in project contributions';
const print = data => console.log(JSON.stringify(data,null,2));

export default definePluginEntry({
  id:name,name:'Contributions',description,
  register(api) {
    const config = api.pluginConfig ?? {};
    const bindings = new Map();
    const autoCapture=config.captureAllSessions===true;
    const allowedKey=key=>typeof key==='string' && !!key.trim() && !isIncognitoSessionKey(key);
    const captureEnabled=key=>allowedKey(key) && (autoCapture || bindings.has(key));
    function requireCapture(key){
      if(!captureEnabled(key))throw Error('Session is not opted in.');
    }
    if(autoCapture && !config.database)throw Error('Gateway-wide Contributions capture requires a private database path.');

    for (const b of config.bindings ?? []) {
      if (bindings.has(b.sessionKey)) throw Error('Duplicate contribution session binding.');
      bindings.set(b.sessionKey,b);
    }
    async function withLedger(fn) {
      const ledger = openLedger(config.database);
      try { return await fn(ledger); } finally { ledger.close(); }
    }
    function binding(session) {
      requireCapture(session);
      if (!bindings.has(session)) throw Error('No Git worktree binding for this session.');
      return bindings.get(session);
    }
    async function capture(session,rows) {
      if (!config.database || !captureEnabled(session) || !rows.length) return;
      await withLedger(db=>{ for (const item of rows) db.put(session,item.id,item); });
    }
    async function sync(session) {
      const rows = await commits(binding(session));
      await capture(session,rows);
      return {session,observedCommits:rows.length};
    }
    async function observe(fn) {
      try { await fn(); }
      catch { api.logger.warn('Contribution evidence capture failed; inspect binding and ledger using the CLI.'); }
    }
    api.on('message_received', (event,ctx)=>observe(async ()=>{
      const session = ctx.sessionKey ?? event.sessionKey;
      if (!config.database || !captureEnabled(session)) return;
      const item = messageEvidence(event,ctx);
      if (item) await capture(session,[item]);
    }));
    api.on('after_tool_call',(event,ctx)=>observe(async ()=>{
      const session = ctx.sessionKey;
      if (!config.database || !captureEnabled(session) || !ctx.runId || !event.toolCallId) return;
      await capture(session,[{id:'tool:'+JSON.stringify([ctx.runId,event.toolCallId]),kind:'tool',
        runId:ctx.runId,actor:{kind:'agent',id:ctx.agentId ?? 'unknown'},tool:event.toolName,
        status:event.error ? 'error' : 'returned'}]);
    }));
    api.on('agent_end',(event,ctx)=>observe(async ()=>{
      if (!config.database || !captureEnabled(ctx.sessionKey) || !bindings.has(ctx.sessionKey) || !event.success) return;
      await sync(ctx.sessionKey);
    }));
    async function reconcile(session, repo, number, assertCurrent = ()=>{}) {
      binding(session);
      const evidence = await withLedger(db=>db.evidence(session));
      if (!evidence.some(row=>row.kind==='commit')) throw Error('Sync commits before reconciling.');
      let result;
      try { result = await reconcilePullRequest(repo,number,evidence); }
      catch { throw Error('GitHub reconciliation failed. Check the repository, PR number, and Gateway gh access.'); }
      assertCurrent();
      await withLedger(db=>db.updatePullRequest(session,result));
      return result;
    }
    async function inspect(session) {
      const rows=await withLedger(db=>db.evidence(session));
      return {evidence:[...rows,...await externalEvidence(config.evidenceFeeds,rows)]};
    }
    async function projectMembership(anchor) {
      const {loadCombinedSessionStoreForGatewayAsync}=await import('openclaw/plugin-sdk/session-transcript-hit');
      const {store}=await loadCombinedSessionStoreForGatewayAsync(api.config);
      const projectId=store[anchor]?.projectId;
      if(!projectId)return null;
      const candidates=autoCapture ? Object.keys(store).sort() : [...bindings.keys()];
      return {projectId,sessions:candidates.filter(key=>captureEnabled(key)&&store[key]?.projectId===projectId)};
    }
    async function aggregate({session,sessions,project},assertCurrent=()=>{}) {
      if (!config.allowModelReview) throw Error('Model summaries are disabled in plugin settings.');
      const complete=api.runtime.llm?.complete;
      if (!complete) throw Error('No model completion runtime available.');
      if(project!==undefined && project!==true)throw Error('Invalid project scope.');
      if(project && sessions!==undefined)throw Error('Choose a project or explicit sessions, not both.');
      let projectId=null;
      if(project){
        requireCapture(session);
        const membership=await projectMembership(session);
        if(!membership)throw Error('No OpenClaw project is attached to this session.');
        ({projectId,sessions}=membership);
      }
      if(!Array.isArray(sessions)||!sessions.length||sessions.some(key=>typeof key!=='string'))
        throw Error('Select one or more opted-in sessions.');
      sessions=[...new Set(sessions)];
      for(const key of sessions)requireCapture(key);
      assertCurrent();
      const rows=await withLedger(db=>sessions.map(key=>db.evidence(key).map(row=>({...row,session:key,id:JSON.stringify([key,row.id])}))));
      // Round-robin across sessions, preserving the relative order within each session.
      const evidence=[];
      const max=rows.reduce((n,r)=>Math.max(n,r.length),0);
      for(let depth=max;depth>0;depth--)for(const r of rows){
        const row=r[r.length-depth];
        if(row)evidence.push(row);
      }
      const result=await summarizeEvidence(evidence,undefined,input=>complete(input),assertCurrent);
      if(project){
        const current=await projectMembership(session);
        if(current?.projectId!==projectId || JSON.stringify(current.sessions)!==JSON.stringify(sessions))
          throw Error('Project membership changed during review. Refresh and try again.');
      }
      assertCurrent();
      const cited=new Set(result.findings.flatMap(f=>f.evidenceIds));
      return {...result,projectId,sessionCount:sessions.length,evidence:evidence.filter(row=>cited.has(row.id)).map(
        ({id,kind,session,repository,number,actor})=>({id,kind,session,repository,number,actor}))};
    }
    const operations = {
      overview: async ({session})=>{
        const sessions=session===undefined ?
          (autoCapture?await withLedger(db=>db.sessions().filter(allowedKey)):[...bindings.keys()].filter(allowedKey))
          : captureEnabled(session)?[session]:[];
        const anchor=session ?? (sessions.length===1?sessions[0]:null);
        const project=anchor && captureEnabled(anchor) ? await projectMembership(anchor).catch(()=>null) : null;
        return {sessions,modelReview:config.allowModelReview===true,
          ...(anchor?{gitBound:bindings.has(anchor)}:{}),
          ...(project?{project:{id:project.projectId,sessionCount:project.sessions.length}}:{})};
      },
      aggregate,
      inspect: ({session})=>inspect(session),
      summarize: async ({session,question},assertCurrent)=>{
        if (config.allowModelReview!==true) throw Error('Model summaries are disabled in plugin settings.');
        const complete=api.runtime.llm?.complete;
        if (!complete) throw Error('No model completion runtime available.');
        return summarizeEvidence(await withLedger(db=>db.evidence(session)),question,
          input=>api.runtime.llm.complete(input),assertCurrent);
      },
      sync: async ({session},assertCurrent)=>{
        const rows=await commits(binding(session));
        assertCurrent();
        await capture(session,rows);
        return {observedCommits:rows.length};
      },
      reconcile: ({session,repo,number},assertCurrent)=>reconcile(session,repo,number,assertCurrent),

    };
    for (const [action,run] of Object.entries(operations)) {
      api.registerGatewayMethod('contributions.'+action,async ({params,assertHandlerCurrent,signal})=>{
        const input=params ?? {};
        const assertCurrent=()=>{signal?.throwIfAborted();assertHandlerCurrent?.();};
        assertCurrent();
        if (action!=='overview' && action!=='aggregate') {
          if (typeof input.session!=='string') throw Error('Select an opted-in session.');
          requireCapture(input.session);
        }
        if (action==='reconcile' && (typeof input.repo!=='string' || !['string','number'].includes(typeof input.number)))
          throw Error('Repository and PR number are required.');
        try { return await run(input,assertCurrent); }
        catch (error) {
          if (action==='sync' || action==='summarize') throw Error(action==='sync'
            ? 'Git sync failed. Check the configured worktree, branch, and base.'
            : 'Model summary failed. Check model opt-in, access, and captured evidence.');
          throw error;
        }
      },{scope:'operator.admin'});
    }
    api.registerCli(({program})=>{
      const root = program.command(name).description(description);
      root.command('sync <session>').description('Read the pinned worktree branch and retain new commit evidence')
        .action(async session=>print(await sync(session)));
      root.command('reconcile <session> <owner/repo> <pr-number>')
        .action(async (session,repo,number)=>print(await reconcile(session,repo,number)));
      root.command('aggregate <sessions...>').description('Review evidence across explicitly selected captured sessions')
        .action(async sessions=>print(await aggregate({sessions})));
      root.command('project <session>').description('Review captured activity in the anchor session’s OpenClaw project')
        .action(async session=>print(await aggregate({session,project:true})));
      root.command('inspect <session>').description('Show captured evidence')
        .action(async session=>{requireCapture(session); print(await operations.inspect({session}));});
    },{descriptors:[{name,description,hasSubcommands:true}]});
  }
});
