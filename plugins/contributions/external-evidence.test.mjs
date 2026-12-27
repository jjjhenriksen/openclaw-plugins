import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {externalEvidence} from './external-evidence.mjs';
test('only fresh, exact reconciled PR receipts are included',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'contributions-feed-'));
 try{
 const path=join(dir,'feed.json'),head='a'.repeat(40);
 const p={id:'pr',kind:'github-pr',head,repository:'org/iron-bird',number:5,matched:[{sha:head}]};
 const f={version:1,provider:'iron-bird',head,repository:p.repository,number:p.number,fetchedAt:new Date().toISOString(),
  records:[{key:1,kind:'review',status:'APPROVED',url:'javascript:alert(1)'}]};
 await writeFile(path,JSON.stringify(f));
 const [receipt]=await externalEvidence([path],[p]);
 assert.equal(receipt.url,'https://github.com/org/iron-bird/pull/5#pullrequestreview-1');
 assert.deepEqual(await externalEvidence([path],[{...p,head:'b'.repeat(40)}]),[]);
 assert.deepEqual(await externalEvidence([path],[{...p,matched:[]}]),[]);
 assert.deepEqual(await externalEvidence([path],[p],Date.now()+90000000),[]);
 assert.deepEqual(await externalEvidence([path+'missing'],[p]),[]);
 }finally{await rm(dir,{recursive:true,force:true});}
});
