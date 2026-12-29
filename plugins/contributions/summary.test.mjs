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

test('credit is tied to a cited human message, not a tool or uncited prompt',async()=>{
  const human=id=>({id,kind:'message',actor:{kind:'human',id},text:id});
  const evidence=[human('maya'),{id:'tool',kind:'tool',actor:{kind:'agent',id:'worker'},tool:'test'},human('lee')];
  const mock=[
    {text:'Maya directed the tests.',refs:[1,2],humanRef:1},
    {text:'Lee proposed a follow-up.',refs:[3],humanRef:3},
    {text:'Invalid agent credit.',refs:[2],humanRef:2},
    {text:'Uncited human.',refs:[2],humanRef:1},
    {text:'Earlier tool does not support later request.',refs:[2,3],humanRef:3},
    {text:'Unassigned work.',refs:[2],humanRef:null},
  ];
  const result=await summarizeEvidence(evidence,undefined,async()=>({text:JSON.stringify(mock)}));
  assert.deepEqual(result.findings.map(r=>r.humanEvidenceId),['maya','lee',undefined,undefined,undefined,undefined]);
});

test('Markdown citations map individual phrases to validated record IDs',async()=>{
  const evidence=[{id:'edge',kind:'message',text:'Cover empty CSV rows.'},
    {id:'format',kind:'message',text:'Keep error line numbers.'}];
  const reply=text=>async()=>({text:JSON.stringify([{text,refs:[1,2]}])});
  const {findings:[finding]}=await summarizeEvidence(evidence,undefined,
    reply('Maya [specified the CSV edge cases](source:1) and [the error format](source:2).'));
  assert.equal(finding.text,'Maya specified the CSV edge cases and the error format.');
  assert.deepEqual(finding.parts,[{text:'Maya '},{text:'specified the CSV edge cases',evidenceId:'edge'},
    {text:' and '},{text:'the error format',evidenceId:'format'},{text:'.'}]);
  await assert.rejects(summarizeEvidence(evidence,undefined,reply('[fabricated](source:3)')),/Invalid inline evidence reference/);
  const offsite=await summarizeEvidence(evidence,undefined,reply('[read that](https://untrusted.invalid)'));
  assert.deepEqual(offsite.findings,[{text:'read that',evidenceIds:['edge','format']}]);
});
