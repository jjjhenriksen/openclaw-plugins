import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openLedger } from './ledger.mjs';

test('entry scopes summary to opted-in session and validates citations',async t=>{
  const store={task:{projectId:'project-a'},peer:{projectId:'project-a'},
    outside:{projectId:'project-b'},unapproved:{projectId:'project-a'}};
  const mockedStore='data:text/javascript,'+encodeURIComponent(
    'export async function loadCombinedSessionStoreForGatewayAsync(){return {store:'+JSON.stringify(store)+'}}');
  const resolver=registerHooks({resolve(specifier,context,next){
    if(specifier==='openclaw/plugin-sdk/session-key-runtime')return {url:'data:text/javascript,export const isIncognitoSessionKey = key => key.includes("incognito")',shortCircuit:true};
    if(specifier==='openclaw/plugin-sdk/session-transcript-hit')return {url:mockedStore,shortCircuit:true};
    return specifier==='openclaw/plugin-sdk/plugin-entry'
      ? {url:'data:text/javascript,export const definePluginEntry = x => x',shortCircuit:true}
      : next(specifier,context);
  }});
  let entry;
  t.after(()=>resolver.deregister());
  ({default:entry}=await import('./index.mjs'));
  const dir=mkdtempSync(join(tmpdir(),'contributions-plugin-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const database=join(dir,'ledger.sqlite'), handlers={}, commands={}, methods={};
  const program={command(spec){
    const c={description:()=>c,option:()=>c,command:program.command,
      action(fn){commands[spec]=fn;return c;}};
    return c;
  }};
  let modelCalls=0;
  entry.register({
    pluginConfig:{database,allowModelReview:true,bindings:['task','peer','outside'].map(sessionKey=>({sessionKey}))},
    registerGatewayMethod:(key,run,opts)=>{
      assert.equal(opts.scope,'operator.admin'); methods[key]=run;
    },
    on:(key,fn)=>{handlers[key]=fn;},
    registerCli:fn=>fn({program}),
    logger:{warn:()=>assert.fail('Unexpected capture error')},
    runtime:{llm:{async complete(request){
      modelCalls++;
      const sources=JSON.parse(request.messages[0].content).sources;
      if(sources.some(row=>row.session)){
        return {text:JSON.stringify(sources.map(row=>({text:row.text,refs:[row.ref],humanRef:row.ref})))};
      }
      const [row]=sources;
      assert.equal(row.actor.id,'alice');
      return {text:JSON.stringify([{text:'Alice proposed a new layout.',refs:[row.ref]}])};
    }}}
  });
  const msg={messageId:'m1',channelId:'test',senderId:'alice',content:'Propose a new layout'};
  await handlers.message_received(msg,{sessionKey:'unapproved'});
  await handlers.message_received(msg,{sessionKey:'task'});
  await handlers.message_received(msg,{sessionKey:'task'});
  const call=(action,params)=>methods['contributions.'+action]({params});
  assert.deepEqual((await call('overview')).sessions,['task','peer','outside']);
  assert.deepEqual((await call('overview',{session:'unapproved'})).sessions,[]);
  await assert.rejects(call('summarize',{session:'unapproved'}),/not opted in/);
  assert.equal(modelCalls,0);
  const result=await call('summarize',{session:'task',question:'Who proposed the design?'});
  assert.equal(result.findings[0].text,'Alice proposed a new layout.');
  assert.equal(result.coverage.total,1);
  assert.equal(modelCalls,1);
  for(const key of ['peer','outside','unapproved']){
    await handlers.message_received({...msg,messageId:key,content:'Source from '+key},{sessionKey:key});
  }
  assert.deepEqual((await call('overview',{session:'task'})).project,{id:'project-a',sessionCount:2});
  const project=await call('aggregate',{session:'task',project:true});
  assert.equal(project.projectId,'project-a');
  assert.equal(project.sessionCount,2);
  assert.equal(project.coverage.total,2);
  assert.deepEqual(project.evidence.map(row=>row.session),['task','peer']);
  assert.ok(project.findings[1].humanEvidenceId===project.evidence[1].id);
  const rollup=await call('aggregate',{sessions:['task','outside','task']});
  assert.deepEqual(rollup.evidence.map(row=>row.session),['task','outside']);
  await assert.rejects(call('aggregate',{sessions:['task','unapproved']}),/not opted in/);
  await assert.rejects(call('aggregate',{session:'task',project:true,sessions:['outside']}),/not both/);

  assert.equal(methods['contributions.decide'],undefined);
  const autoHandlers={}, autoMethods={}, autoDb=join(dir,'auto.sqlite');
  entry.register({
    pluginConfig:{database:autoDb,captureAllSessions:true},
    registerGatewayMethod:(key,run)=>{autoMethods[key]=run;},
    on:(key,fn)=>{autoHandlers[key]=fn;}, registerCli:()=>{},
    logger:{warn:()=>assert.fail('Unexpected auto capture error')},
  });
  const auto=(action,params)=>autoMethods['contributions.'+action]({params});
  await autoHandlers.message_received({...msg,messageId:'auto'},{sessionKey:'peer'});
  await autoHandlers.after_tool_call({toolCallId:'tool-1',toolName:'test'},{sessionKey:'peer',runId:'run-1'});
  await autoHandlers.message_received({...msg,messageId:'private'},{sessionKey:'agent:main:incognito:123'});
  assert.equal((await auto('inspect',{session:'peer'})).evidence.length,2);
  assert.deepEqual((await auto('overview')).sessions,['peer']);
  assert.equal((await auto('overview',{session:'peer'})).gitBound,false);
  assert.equal((await auto('overview',{session:'peer'})).project.sessionCount,3);
  await assert.rejects(auto('inspect',{session:'agent:main:incognito:123'}),/not opted in/);
  await assert.rejects(auto('aggregate',{sessions:['peer']}),/disabled/);
  const db=openLedger(database);
  try {
    assert.equal(db.evidence('unapproved').length,0);
    assert.equal(db.evidence('task').length,1);
  } finally {db.close();}
});

test('native Control UI page and navigation are registered with admin scope',async ()=>{
  const {default:ui,mount}=await import('./dist/control-ui/index.js');
  const calls=[];
  const dispose=ui.activate({ui:{
    registerPanel(panel){ calls.push(panel);return ()=>calls.push('panel disposed'); },
    registerPage(page){ calls.push(page);return ()=>calls.push('page disposed'); },
    registerNavigation(nav){ calls.push(nav);return ()=>calls.push('nav disposed'); }
  }});
  assert.equal(ui.id,'contributions');
  assert.equal(calls[0].id,'overview');
  assert.equal(calls[0].mount,mount);
  assert.equal(calls[1].page.id,'overview');
  for (const c of calls) assert.deepEqual(c.requiredScopes,['operator.admin']);
  assert.equal(calls[2].id,'contributions');
  dispose();
  assert.deepEqual(calls.slice(3),['panel disposed','nav disposed','page disposed']);
});
