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

export function groupFindings(findings, evidence) {
  const byId = new Map(evidence.map(row=>[row.id,row]));
  const groups = new Map();
  const seen = new Set();
  const unassigned=[];
  for (const finding of findings) {
    const signature=JSON.stringify([finding.text.trim().toLowerCase(),[...new Set(finding.evidenceIds)].sort()]);
    if (seen.has(signature)) continue;
    seen.add(signature);
    const row=byId.get(finding.humanEvidenceId), a=row?.actor;
    if (!finding.evidenceIds.includes(finding.humanEvidenceId) || row?.kind!=='message' || a?.kind!=='human' || !a.id) {unassigned.push(finding);continue;}
    const key = JSON.stringify([a.channel ?? null,a.account ?? null,a.id]);
    const group = groups.get(key) ?? {label:a.id,findings:[]};
    group.findings.push(finding);
    groups.set(key,group);
  }
  const credited=[...groups.values()].sort((a,b)=>b.findings.length-a.findings.length || a.label.localeCompare(b.label));
  return {credited,unassigned};
}

export function contributionShare(findings, evidence) {
  const {credited,unassigned}=groupFindings(findings,evidence);
  const entries=credited.map(({label,findings})=>({label,count:findings.length}));
  const total=entries.reduce((sum,{count})=>sum+count,0);
  // Largest remainder: the displayed integer percentages sum to exactly 100.
  const shares = entries.map(e=>({...e,percent:Math.floor(e.count*100/total), remainder:e.count*100%total}));
  let remaining = 100-shares.reduce((sum,e)=>sum+e.percent,0);
  for (const share of [...shares].sort((a,b)=>b.remainder-a.remainder)) {
    if (!remaining) break;
    share.percent++;
    remaining--;
  }
  return {total,unassigned:unassigned.length,shares:shares.map(({label,count,percent})=>({label,count,percent}))};
}

export function sessionChatPath(session, pathname) {
  const match=/^agent:([a-z0-9_-]+):(.+)$/.exec(session);
  const base=/^(.*)\/plugin\/?$/.exec(pathname) ?? /^(.*?)\/chat(?:\/.*)?$/.exec(pathname);
  if (!match || !base) return null;
  const [,agent,rest]=match;
  const parts=rest.split(':');
  if (parts.some(p=>!p || p==='.' || p==='..') || parts[0]==='catalog') return null;
  const suffix=rest==='main' ? '' : '/' + (parts.length===1 ? '~key/' : '') + parts.map(encodeURIComponent).join('/');
  return base[1]+'/chat/'+agent+suffix;
}

export function citationTarget(row, session, pathname) {
  if (!row) return null;
  if (row.kind==='github-pr' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(row.repository) &&
      !row.repository.split('/').some(p=>p==='.' || p==='..') && Number.isSafeInteger(row.number) && row.number>0)
    return {href:'https://github.com/'+row.repository+'/pull/'+row.number,label:'Open GitHub pull request'};
  if (!['message','tool','commit'].includes(row.kind)) return null;
  const href=sessionChatPath(row.session ?? session,pathname);
  return href ? {href,label:'Open session transcript (not an exact source jump)'} : null;
}

export function mount(container,{host,signal},panelSession=null) {
  const root=document.createElement('section');
  root.className='contributions-page';
  let evidence=[], findings=null, active='', model=false, busy=false, projectMode=false, project=null, gitBound=false;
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
  const status=el('p'); status.setAttribute('role','status');
  const main=el('section'); main.hidden=true;
  const scopeButton=el('button',null,main); scopeButton.type='button'; scopeButton.hidden=true;
  const scopeStatus=el('p',null,main); scopeStatus.className='contributions-muted'; scopeStatus.hidden=true;
  const findingsPanel=el('section',null,main);
  const findingsHeading=el('div',null,findingsPanel); findingsHeading.className='contributions-heading';
  el('h2','Model findings',findingsHeading);
  const note=el('p',null,findingsPanel); note.className='contributions-muted';
  const summaries=el('section',null,findingsPanel);
  const chart = el('section',null,main);
  main.insertBefore(chart,findingsPanel);
  const colors = ['#5997f2','#e18d48','#55bd91','#be8df0','#e56e8e','#c7af51'];
  function renderChart() {
    chart.replaceChildren();
    el('h2','Share of attributed contributions',chart);
    if(!findings){el('p',model?'The chart uses the model findings below.':'Enable model review to see attribution.',chart);return;}
    const {total,shares,unassigned}=contributionShare(findings,evidence);
    if(!total){el('p','No contributions could be attributed to a single human.',chart);}
    else el('p',total+(total===1?' attributed finding.':' attributed findings.')+
      ' Agent work counts toward the person who requested it. Percentages count findings, not effort.',chart);
    if(unassigned)el('p',unassigned+(unassigned===1?' finding was':' findings were')+' left unassigned and excluded from the percentages.',chart);
    if(!total)return;
    const layout=el('div',null,chart); layout.className='contributions-share';
    const pie=el('div',null,layout); pie.className='contributions-pie';
    pie.setAttribute('aria-hidden','true');
    let end=0;
    const stops=shares.map(({count},i)=>{
      const start=end;
      end+=count;
      return colors[i%colors.length]+' '+start/total*100+'% '+end/total*100+'%';
    });
    pie.style.background=stops.length===1?colors[0]:'conic-gradient('+stops.join(', ')+')';
    const legend=el('ul',null,layout);
    for(const [i,{label,count,percent}] of shares.entries()){
      const item=el('li',null,legend);
      const swatch=el('span',null,item); swatch.className='contributions-swatch';
      swatch.style.background=colors[i%colors.length]; swatch.setAttribute('aria-hidden','true');
      el('span',label,item);
      el('strong',percent+'% ('+count+')',item);
    }
  }
  const receipts=el('details',null,main);
  el('summary','Git and pull request',receipts);
  const repo=field('GitHub owner/repo','input',receipts);
  const number=field('PR number','input',receipts); number.inputMode='numeric';
  function setBusy(value) {
    busy=value;
    root.querySelectorAll('button,input,textarea,select').forEach(n=>{n.disabled=value;});
    regenerate.disabled=value||!model||(!projectMode && !evidence.length);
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
  async function refresh() {
    const info=await request('overview',panelSession===null?{}:{session:panelSession});
    if(signal.aborted)return;
    model=info.modelReview;
    project=info.project ?? null;
    gitBound=info.gitBound===true;
    scopeButton.hidden=!project;
    if(!project)projectMode=false;
    updateScope();
    if(!model){findings=null;summaries.replaceChildren();note.textContent='Model review is off.';}
    const next=panelSession===null
      ? (info.sessions.length===1 ? info.sessions[0] : '')
      : (info.sessions.includes(panelSession) ? panelSession : '');
    const changed=active!==next;
    if(changed){findings=null;summaries.replaceChildren();repo.value='';number.value='';}
    active=next; main.hidden=!active;
    if(!active){
      status.textContent=panelSession!==null?'Capture is not enabled for this session.':
        info.sessions.length?'Open the Contributions panel in the session you want to review.':'No captured sessions are available.';
      return;
    }
    if(projectMode){if(model && findings===null)await showFindings();else renderChart();return;}
    const result=await request('inspect',{session:active});
    if(signal.aborted)return;
    evidence=result.evidence;
    if(model && !evidence.length){findings=[];summaries.replaceChildren();note.textContent='No captured evidence yet.';}
    renderChart();
    if(model && evidence.length && (changed || findings===null))await showFindings();
  }
  async function showFindings() {
    summaries.replaceChildren();
    findings=null; renderChart();
    note.textContent='Reviewing captured evidence…';
    try {
      const result=projectMode ? await request('aggregate',{session:active,project:true}) : await request('summarize',{session:active});
      if(signal.aborted)return;
      if(projectMode){evidence=result.evidence;scopeStatus.textContent=result.projectId+' · '+result.sessionCount+' session(s) in scope';}
      findings=result.findings; renderChart();
      note.textContent='Evidence considered: '+result.coverage.included+' of '+result.coverage.total+'.';
      if(!result.findings.length)el('p','No supported findings in this evidence.',summaries);
      const byId=new Map(evidence.map(e=>[e.id,e]));
      const {credited,unassigned}=groupFindings(result.findings,evidence);
      if(unassigned.length)credited.push({label:'Unassigned',findings:unassigned});
      for(const group of credited){
        const card=el('article',null,summaries);
        el('h3',group.label+':',card);
        const list=el('ul',null,card);
        for(const finding of group.findings){
          const item=el('li',null,list);
          for(const part of finding.parts ?? [{text:finding.text}]){
            const target=finding.evidenceIds.includes(part.evidenceId)
              ? citationTarget(byId.get(part.evidenceId),active,window.location.pathname) : null;
            if(!target){item.append(document.createTextNode(part.text));continue;}
            const link=el('a',part.text,item);
            link.href=target.href; link.title=target.label; link.target='_blank'; link.rel='noopener noreferrer';
          }
        }
      }
    } catch(e) {
      if(!signal.aborted)note.textContent=e instanceof Error?e.message:String(e);
    }
  }
  function updateScope(){
    scopeButton.textContent=projectMode?'Switch to this session':'Switch to project';
    scopeStatus.hidden=!projectMode;
    scopeStatus.textContent=projectMode && project ? project.id+' · '+project.sessionCount+' session(s) in scope' : '';
    receipts.hidden=projectMode || !gitBound;
  }
  scopeButton.onclick=()=>void run(async()=>{projectMode=!projectMode;findings=null;evidence=[];summaries.replaceChildren();updateScope();renderChart();await refresh();});
  const regenerate=button('Refresh findings',async()=>{findings=null;await refresh();},findingsHeading);
  button('Sync Git commits',async()=>{await request('sync',{session:active});await refresh();},receipts,'Git evidence synced.');
  button('Reconcile PR',async()=>{await request('reconcile',{session:active,repo:repo.value.trim(),number:number.value.trim()});await refresh();},receipts,'PR evidence updated.');
  container.append(root);
  void run(refresh);
  return {dispose:()=>root.remove()};
}
