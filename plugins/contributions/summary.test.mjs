import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeEvidence} from './summary.mjs';

test('question retrieval keeps older relevant sources and maps model refs to evidence IDs',async ()=>{
  const evidence=Array.from({length:100},(_,i)=>({id:'id'+i,kind:'message',text:i===1?'Hydraulic pressure test':'Regular notes'}));
  const answer=await summarizeEvidence(evidence,'Who discussed hydraulic pressure?',async input=>{
    const {sources}=JSON.parse(input.messages[0].content);
    assert.equal(sources.length,60);
    const selected=sources.find(x=>x.text==='Hydraulic pressure test');
    return {text:JSON.stringify([{text:'A pressure test was discussed.',refs:[selected.ref]}])};
  });
  assert.deepEqual(answer,{coverage:{included:60,total:100},findings:[{text:'A pressure test was discussed.',evidenceIds:['id1']}]});
});

test('reject invented citations and skip inference when evidence is empty',async ()=>{
  await assert.rejects(summarizeEvidence([{id:'a',kind:'message',text:'a'}],undefined,async()=>({text:'[{"text":"claim","refs":[2]}]'})),/Invalid evidence references/);
  assert.deepEqual(await summarizeEvidence([],undefined,()=>assert.fail()),{coverage:{included:0,total:0},findings:[]});
});
