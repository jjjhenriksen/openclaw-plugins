import {open} from 'node:fs/promises';
import {constants} from 'node:fs';
import {isAbsolute} from 'node:path';

// Metadata-only v1 feed. Configured files are operator-trusted, not signed attestations.
export async function externalEvidence(paths,evidence,now=Date.now()) {
  const prRows=evidence.filter(r=>r.kind==='github-pr');
  const result=new Map();
  if(!prRows.length)return [];
  for(const path of (paths??[]).slice(0,8)){
    if(typeof path!=='string'||!isAbsolute(path))continue;
    try{
      const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
      let f;
      try{
        const stat=await file.stat();
        if(!stat.isFile()||stat.size>128*1024)continue;
        const bytes=Buffer.alloc(128*1024+1);
        const {bytesRead}=await file.read(bytes,0,bytes.length,0);
        if(bytesRead>128*1024)continue;
        f=JSON.parse(bytes.toString('utf8',0,bytesRead));
      }finally{await file.close();}
      const age=now-Date.parse(f?.fetchedAt);
      if(f?.version!==1 || !/^[a-z][a-z0-9-]{0,39}$/.test(f.provider??'') ||
         !(age>=0&&age<=86400000) || !Array.isArray(f.records)||f.records.length>150)continue;
      const pr=prRows.find(p=>p.repository===f.repository&&p.number===f.number&&p.head===f.head&&p.matched?.length>0);
      if(!pr || !/^[-a-z0-9]+\/[-a-z0-9_.]+$/.test(pr.repository) ||
         !Number.isSafeInteger(pr.number)||pr.number<1||!/^[0-9a-f]{40}$/.test(pr.head??''))continue;
      const href='https://github.com/'+pr.repository+'/pull/'+pr.number;
      for(const r of f.records){
        if(!r||!['check','review'].includes(r.kind)||!Number.isSafeInteger(r.key)||r.key<1||
           typeof r.status!=='string'||!/^[-a-z_]{1,40}$/i.test(r.status))continue;
        const id='external:'+f.provider+':'+pr.id+':'+r.kind+':'+r.key;
        result.set(id,{id,kind:'external',provider:f.provider,receipt:r.kind,status:r.status,
          subject:(r.kind==='review'?'PR review':typeof r.label==='string'?r.label.slice(0,120):'Check')+' · '+r.status,
          url:r.kind==='review'?href+'#pullrequestreview-'+r.key:href+'/checks?check_run_id='+r.key,
          head:pr.head,fetchedAt:f.fetchedAt,prEvidenceId:pr.id});
      }
    }catch{/* Missing, stale or malformed optional evidence must not break the panel. */}
  }
  return [...result.values()];
}
