import test from 'node:test';
import assert from 'node:assert/strict';
import {citationTarget,contributionShare,groupFindings,sessionChatPath} from './dist/control-ui/index.js';

test('the pie counts distinct credited findings rather than tool calls or message volume',()=>{
  const maya={kind:'human',channel:'webchat',id:'maya'};
  const lee={kind:'human',channel:'webchat',id:'lee'};
  const agent={kind:'agent',id:'main'};
  const rows=[{id:'a',kind:'message',actor:maya},{id:'b',kind:'tool',actor:agent},
    {id:'c',kind:'tool',actor:agent},{id:'d',kind:'message',actor:lee}];
  const delegated={text:'Maya requested the fix.',evidenceIds:['a','b','c'],humanEvidenceId:'a'};
  const findings=[delegated,{...delegated,evidenceIds:['b','c','a']},
    {text:'Maya supplied a reproduction.',evidenceIds:['a'],humanEvidenceId:'a'},
    {text:'Lee reviewed the plan.',evidenceIds:['d'],humanEvidenceId:'d'},
    {text:'Unprompted cleanup.',evidenceIds:['c']},
    {text:'No related human source.',evidenceIds:['b'],humanEvidenceId:'d'}];
  assert.deepEqual(contributionShare(findings,rows),{total:3,unassigned:2,shares:[
    {label:'maya',count:2,percent:67},{label:'lee',count:1,percent:33}
  ]});
  assert.deepEqual(contributionShare([findings[4]],rows),{total:0,unassigned:1,shares:[]});
});
test('session links retain the Control UI base path and encode session-key segments',()=>{
  assert.equal(sessionChatPath('agent:main:discord:team/1','/ops/plugin'),'/ops/chat/main/discord/team%2F1');
  assert.equal(sessionChatPath('agent:main:main','/ops/chat/x'),'/ops/chat/main');
  assert.equal(sessionChatPath('agent:main:../escape','/plugin'),'/chat/main/~key/..%2Fescape');
  assert.equal(sessionChatPath('agent:main:..','/plugin'),null);
});

test('inline citations use known session and PR destinations',()=>{
  assert.equal(citationTarget({kind:'message'},'agent:main:task','/ops/plugin').href,'/ops/chat/main/~key/task');
  assert.equal(citationTarget({kind:'message',session:'agent:main:peer'},'agent:main:task','/ops/plugin').href,'/ops/chat/main/~key/peer');
  assert.equal(citationTarget({kind:'github-pr',repository:'demo/project',number:12},'','').href,'https://github.com/demo/project/pull/12');
  assert.equal(citationTarget({kind:'github-pr',repository:'../project',number:12},'',''),null);
  assert.equal(citationTarget({kind:'external',url:'https://untrusted.invalid'},'',''),null);
});

test('grouped findings preserve citation parts and keep unassigned findings separate',()=>{
  const rows=[{id:'m1',kind:'message',actor:{kind:'human',id:'Maya'}},
    {id:'m2',kind:'message',actor:{kind:'human',id:'Maya'}},
    {id:'l1',kind:'message',actor:{kind:'human',id:'Lee'}}];
  const first={text:'Edge cases',evidenceIds:['m1'],humanEvidenceId:'m1',parts:[{text:'Edge cases',evidenceId:'m1'}]};
  const second={text:'Error format',evidenceIds:['m2'],humanEvidenceId:'m2'};
  const third={text:'Fixture',evidenceIds:['l1'],humanEvidenceId:'l1'};
  const unknown={text:'Unassigned item',evidenceIds:['m1']};
  assert.deepEqual(groupFindings([first,third,second,unknown],rows),{
    credited:[{label:'Maya',findings:[first,second]},{label:'Lee',findings:[third]}],unassigned:[unknown]
  });
});
