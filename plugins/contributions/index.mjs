import { externalEvidence } from './external-evidence.mjs';
import { reconcilePullRequest } from './github.mjs';
import { summarizeEvidence } from './summary.mjs';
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
    for (const b of config.bindings ?? []) {
      if (bindings.has(b.sessionKey)) throw Error('Duplicate contribution session binding.');
      bindings.set(b.sessionKey,b);
    }
    async function withLedger(fn) {
      const ledger = openLedger(config.database);
      try { return await fn(ledger); } finally { ledger.close(); }
    }
    function binding(session) {
      if (!bindings.has(session)) throw Error('Session is not opted in.');
      return bindings.get(session);
    }
    async function capture(session,rows) {
      if (!config.database || !bindings.has(session) || !rows.length) return;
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
      if (!config.database || !bindings.has(session)) return;
      const item = messageEvidence(event,ctx);
      if (item) await capture(session,[item]);
    }));
    api.on('after_tool_call',(event,ctx)=>observe(async ()=>{
      const session = ctx.sessionKey;
      if (!config.database || !bindings.has(session) || !ctx.runId || !event.toolCallId) return;
      await capture(session,[{id:'tool:'+JSON.stringify([ctx.runId,event.toolCallId]),kind:'tool',
        runId:ctx.runId,actor:{kind:'agent',id:ctx.agentId ?? 'unknown'},tool:event.toolName,
        status:event.error ? 'error' : 'returned'}]);
    }));
    api.on('agent_end',(event,ctx)=>observe(async ()=>{
      if (!config.database || !bindings.has(ctx.sessionKey) || !event.success) return;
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
    const operations = {
      overview: async ({session})=>{
        const sessions=session===undefined?[...bindings.keys()]:bindings.has(session)?[session]:[];
        return {sessions,modelReview:config.allowModelReview===true};
      },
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
        if (action!=='overview') {
          if (typeof input.session!=='string') throw Error('Select an opted-in session.');
          binding(input.session);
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
      root.command('inspect <session>').description('Show captured evidence')
        .action(async session=>{binding(session); print(await operations.inspect({session}));});
    },{descriptors:[{name,description,hasSubcommands:true}]});
  }
});
