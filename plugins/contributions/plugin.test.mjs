import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openLedger } from './ledger.mjs';

test('entry scopes summary to opted-in session and validates citations',async t=>{
  const resolver=registerHooks({resolve(specifier,context,next){
    return specifier==='openclaw/plugin-sdk/plugin-entry'
      ? {url:'data:text/javascript,export const definePluginEntry = x => x',shortCircuit:true}
      : next(specifier,context);
  }});
  let entry;
  try { ({default:entry}=await import('./index.mjs')); } finally { resolver.deregister(); }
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
    pluginConfig:{database,allowModelReview:true,bindings:[{sessionKey:'task'}]},
    registerGatewayMethod:(key,run,opts)=>{
      assert.equal(opts.scope,'operator.admin'); methods[key]=run;
    },
    on:(key,fn)=>{handlers[key]=fn;},
    registerCli:fn=>fn({program}),
    logger:{warn:()=>assert.fail('Unexpected capture error')},
    runtime:{llm:{async complete(request){
      modelCalls++;
      const [row]=JSON.parse(request.messages[0].content).sources;
      assert.equal(row.actor.id,'alice');
      return {text:JSON.stringify([{text:'Alice proposed a new layout.',refs:[row.ref]}])};
    }}}
  });
  const msg={messageId:'m1',channelId:'test',senderId:'alice',content:'Propose a new layout'};
  await handlers.message_received(msg,{sessionKey:'unapproved'});
  await handlers.message_received(msg,{sessionKey:'task'});
  await handlers.message_received(msg,{sessionKey:'task'});
  const call=(action,params)=>methods['contributions.'+action]({params});
  assert.deepEqual((await call('overview')).sessions,['task']);
  assert.deepEqual((await call('overview',{session:'unapproved'})).sessions,[]);
  await assert.rejects(call('summarize',{session:'unapproved'}),/not opted in/);
  assert.equal(modelCalls,0);
  const result=await call('summarize',{session:'task',question:'Who proposed the design?'});
  assert.equal(result.findings[0].text,'Alice proposed a new layout.');
  assert.equal(result.coverage.total,1);
  assert.equal(modelCalls,1);
  assert.equal(methods['contributions.decide'],undefined);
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
