const scope = ['operator.admin'];
export default {
  id:'contributions',
  activate(host) {
    const page={id:'overview',label:'Contributions',requiredScopes:scope,mount};
    const disposePage=host.ui.registerPage(page);
    const disposeNav=host.ui.registerNavigation({
      id:'contributions',label:'Contributions',page:{id:page.id},icon:'barChart',requiredScopes:scope
    });
    const disposePanel=host.ui.registerPanel({
      id:'contributions',label:'Contributions',icon:'barChart',requiredScopes:scope,
      mount(container,context) {
        return mount(container,context,context.props?.sessionKey ?? '');
      }
    });
    return ()=>{disposePanel();disposeNav();disposePage();};
  }
};

export function mount(container,{host,signal},panelSession=null) {
  const root=document.createElement('section');
  root.className='contributions-page';
  let evidence=[], active='', model=false, busy=false;
  const el=(tag,text,parent=root)=>{
    const n=document.createElement(tag);
    if(text) n.textContent=text;
    parent.append(n);
    return n;
  };
  const field=(title,tag,parent)=>{
    const l=el('label',title,parent);
    return el(tag,null,l);
  };
  const request=(name,params={})=>host.request('contributions.'+name,params);
  el('h1','Contributions');
  el('p','What happened, who did it, and what the record supports.');
  const select=field('Session','select',root);
  select.parentElement.hidden=panelSession!==null;
  const status=el('p'); status.setAttribute('role','status');
  const main=el('section'); main.hidden=true;
  el('h2','Ask this session',main);
  const note=el('p',null,main);
  const question=field('Question (optional)','textarea',main);
  question.placeholder='What did people and agents contribute?'; question.maxLength=500; question.rows=2;
  const summaries=el('section',null,main);
  const receipts=el('details',null,main);
  el('summary','Git and pull request',receipts);
  const repo=field('GitHub owner/repo','input',receipts);
  const number=field('PR number','input',receipts); number.inputMode='numeric';
  const sources=el('section',null,main);
  function setBusy(value) {
    busy=value;
    root.querySelectorAll('button,input,textarea,select').forEach(n=>{n.disabled=value;});
    ask.disabled=value||!model;
  }
  async function run(fn,done=null) {
    if(busy||signal.aborted)return;
    setBusy(true); status.textContent='Working…';
    try { await fn(); if(!signal.aborted && (done!==null||active))status.textContent=done??''; }
    catch(e){if(!signal.aborted)status.textContent=e instanceof Error?e.message:String(e);}
    finally{if(!signal.aborted)setBusy(false);}
  }
  function button(title,fn,parent,done) {
    const b=el('button',title,parent); b.type='button';
    b.onclick=()=>void run(fn,done); return b;
  }
  function source(row,parent) {
    const d=el('details',null,parent);
    const title=row.text ?? row.subject ?? row.tool ?? (row.kind==='github-pr'?row.repository+' #'+row.number:row.kind);
    el('summary',(row.actor?.id?row.actor.id+' · ':'')+row.kind+' · '+title.slice(0,100),d);
    if(row.kind==='external') {
      const link=el('a','Open GitHub receipt',d);
      link.href=row.url; link.target='_blank'; link.rel='noopener noreferrer';
    }
    el('pre',JSON.stringify(row,null,2),d);
  }
  async function refresh() {
    const info=await request('overview',panelSession===null?{}:{session:panelSession});
    if(signal.aborted)return;
    model=info.modelReview;
    note.textContent=model?'Uses captured evidence and the Gateway’s configured model. Findings are not credit scores.':'Model summaries are off. Captured evidence is still available below.';
    const wanted=select.value;
    select.replaceChildren();
    for(const key of info.sessions)el('option',key,select).value=key;
    if(info.sessions.includes(wanted))select.value=wanted;
    if(active!==select.value){summaries.replaceChildren();repo.value='';number.value='';}
    active=select.value; main.hidden=!active;
    if(!active){status.textContent=panelSession===null?'No sessions are opted in.':'This session is not opted in.';return;}
    const result=await request('inspect',{session:active});
    if(signal.aborted)return;
    evidence=result.evidence;
    sources.replaceChildren();
    el('h2','Captured evidence · '+evidence.length,sources);
    for(const row of evidence)source(row,sources);
  }
  const ask=button('Summarize evidence',async()=>{
    const result=await request('summarize',{session:active,question:question.value});
    if(signal.aborted)return;
    summaries.replaceChildren();
    el('h3','Model findings',summaries);
    el('p','Evidence considered: '+result.coverage.included+' of '+result.coverage.total+'.',summaries);
    if(!result.findings.length)el('p','No supported findings for this question.',summaries);
    const byId=new Map(evidence.map(e=>[e.id,e]));
    for(const finding of result.findings){
      const card=el('article',null,summaries);
      el('p',finding.text,card);
      for(const id of finding.evidenceIds) {
        if(byId.has(id)) source(byId.get(id),card);
        else el('p','Source not loaded. Refresh captured evidence.',card);
      }
    }
  },main);
  main.insertBefore(ask,summaries);
  button('Sync Git commits',async()=>{await request('sync',{session:active});await refresh();},receipts,'Git evidence synced.');
  button('Reconcile PR',async()=>{await request('reconcile',{session:active,repo:repo.value.trim(),number:number.value.trim()});await refresh();},receipts,'PR evidence updated.');
  button('Refresh evidence',refresh,main);
  select.onchange=()=>void run(refresh,undefined);
  container.append(root);
  void run(refresh);
  return {dispose:()=>root.remove()};
}
