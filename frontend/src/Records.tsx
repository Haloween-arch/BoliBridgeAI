import {useState,useEffect,useCallback} from 'react'
import {Volume2,Download,Trash2,Search,FileCheck2,ListChecks,Mic} from 'lucide-react'
import {api,names,format,type Agreement,type Lang} from './data'
import type {Voice} from './voice'

function download(r:Agreement){
  const doc=document.implementation.createHTMLDocument('BoliBridge AI · '+r.id)
  doc.documentElement.lang='en'
  doc.head.insertAdjacentHTML('afterbegin','<meta charset="utf-8"><style>body{font:16px/1.65 system-ui,sans-serif;max-width:54rem;margin:3rem auto;padding:0 1rem;color:#23233d}section{break-inside:avoid;white-space:pre-line}h2{color:#34345c}@media print{body{margin:0}}</style>')
  function add(tag:string,text:string,lang='en'){const el=doc.createElement(tag);el.lang=lang;el.textContent=text;doc.body.appendChild(el)}
  add('h1','BoliBridge AI · Mutually acknowledged employment summary')
  add('p',r.id+' · '+new Date(r.created_at).toLocaleString()+' · Revision '+r.revision+' · '+r.mode+' mode')
  add('p','Worker and employer confirmed this revision and consented to storage. Independent legal verification has not been performed.')
  for(const lang of [r.worker_language,r.employer_language]){add('h2',names[lang]);add('section',r.summary[lang],lang)}
  const url=URL.createObjectURL(new Blob(['<!doctype html>'+doc.documentElement.outerHTML],{type:'text/html;charset=utf-8'}))
  const a=document.createElement('a');a.href=url;a.download='BoliBridge-'+r.id+'.html';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
}
interface Task {id:string;agreement_id:string;title:string;due_date:string|null;status:string}
interface Suggestion {kind:string;agreement_id:string;title:string;due_date:string|null}
interface Lists {tasks:Task[];suggestions:Suggestion[]}
export function Records({tasksPage,voice}:{tasksPage:boolean;voice:Voice}){
  const [records,setRecords]=useState<Agreement[]>([]),[lists,setLists]=useState<Lists>({tasks:[],suggestions:[]})
  const [query,setQuery]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false)
  const [question,setQuestion]=useState(''),[answer,setAnswer]=useState(''),[lang,setLang]=useState<Lang>('hi'),[selected,setSelected]=useState('')
  const refresh=useCallback(async()=>{const data=await api<Agreement[]>('/agreements');setRecords(data);if(tasksPage)setLists(await api<Lists>('/tasks'));setLoaded(true)},[tasksPage])
  useEffect(()=>{void refresh().catch(e=>setError(e.message))},[refresh])
  async function mutate(path:string,method:string,body?:unknown){setBusy(true);setError('');try{await api(path,method,body);await refresh();setAnswer('')}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
  const record=records.find(r=>r.id===selected)||records[0]
  function ask(q:string){
    const fallback=lang==='en'?'There is no confirmed information for this question.':lang==='hi'?'इस बारे में कोई पुष्ट जानकारी नहीं है।':'ಇದರ ಬಗ್ಗೆ ದೃಢಪಡಿಸಿದ ಮಾಹಿತಿ ಇಲ್ಲ.'
    let reply=fallback
    if(record){
      if(/task|काम बत|काम बता|ಕೆಲಸಗಳ/i.test(q)){
        const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
        const tasks=lists.tasks.filter(t=>t.agreement_id===record.id&&t.status==='open'&&t.due_date===today)
        if(tasks.length)reply=tasks.map(t=>t.title==='Payment due on Saturday'?(lang==='en'?'Saturday payment':lang==='hi'?'शनिवार का भुगतान':'ಶನಿವಾರದ ಪಾವತಿ'):t.title).join('. ')
      }else{
        const key=/paid|payment|कब|ಪಾವತಿ/.test(q.toLowerCase())?'payment_frequency':/wage|मजदूरी|मज़दूरी|मजदू|ಮಜೂರಿ|ದಿನಗೂಲಿ/i.test(q)?'daily_wage':/time|बजे|ಗಂಟೆ/i.test(q)?'start_time':''
        const prefixes={daily_wage:['दैनिक मज़दूरी','ದಿನಗೂಲಿ'],start_time:['काम शुरू','ಕೆಲಸ ಆರಂಭ'],payment_frequency:['भुगतान का क्रम','ಪಾವತಿ ಅವಧಿ']}
        if(key&&record.fields[key]!==undefined){
          const label=prefixes[key as keyof typeof prefixes][lang==='hi'?0:1]
          reply=lang==='en'?key.replaceAll('_',' ')+': '+format(record.fields,key):record.summary[lang].split('\n').find(s=>s.startsWith(label+':'))||fallback
          if(key==='start_time'&&/tomorrow|कल|ನಾಳೆ/i.test(q))reply+=lang==='en'?'. Attendance tomorrow has not been confirmed.':lang==='hi'?'। कल की उपस्थिति की अलग पुष्टि नहीं है।':'. ನಾಳೆಯ ಹಾಜರಾತಿಯ ಪ್ರತ್ಯೇಕ ದೃಢೀಕರಣ ಇಲ್ಲ.'
        }
      }
    }
    setAnswer(reply);voice.speak(reply,lang)
  }
  return <div className="workspace"><div className="pagehead"><div><span className="eyebrow">Your workspace</span><h1>{tasksPage?'Tasks and assistant':'Agreements'}</h1></div></div>
    {error&&<p role="alert" className="alert">{error} <button onClick={()=>void refresh().then(()=>setError('')).catch(e=>setError(e.message))}>Retry</button></p>}
    {tasksPage?<div className="workgrid"><section className="sheet panel"><h2><ListChecks/> Local tasks</h2><h3>Suggested</h3>{!lists.suggestions.length&&<p className="muted">Confirmed schedules and assigned work appear here.</p>}{lists.suggestions.map(s=><div className="taskrow" key={s.agreement_id+s.kind}><div><b>{s.title}</b><small>{s.due_date||'Date unspecified'} · {s.agreement_id.slice(0,8)}</small></div><button disabled={busy} className="btn secondary" onClick={()=>void mutate('/tasks','POST',{agreement_id:s.agreement_id,kind:s.kind})}>Add task</button></div>)}
    {['open','completed'].map(status=><div key={status}><h3>{status==='open'?'Upcoming':'Completed'}</h3>{!lists.tasks.some(t=>t.status===status)&&<p className="muted">No {status} tasks.</p>}{lists.tasks.filter(t=>t.status===status).map(t=><div key={t.id} className="taskrow"><label className="check"><input type="checkbox" checked={status==='completed'} disabled={busy} onChange={()=>void mutate('/tasks/'+t.id,'PATCH',{status:status==='open'?'completed':'open'})}/>{t.title} · {t.due_date||'No date'}</label><button className="icon-button" aria-label="Delete task" disabled={busy} onClick={()=>void mutate('/tasks/'+t.id,'DELETE')}><Trash2 size={17}/></button></div>)}</div>)}</section>
    <section className="panel sheet"><h2>Ask about your record</h2><label>Agreement<select value={record?.id||''} onChange={e=>{setSelected(e.target.value);setAnswer('')}}>{!records.length&&<option>No saved agreement</option>}{records.map(r=><option key={r.id} value={r.id}>{r.workplace_category} · {r.id.slice(0,8)}</option>)}</select></label><label>Answer language<select value={lang} onChange={e=>{setLang(e.target.value as Lang);setAnswer('')}}><option value="hi">Hindi</option><option value="kn">Kannada</option><option value="en">English</option></select></label><form onSubmit={e=>{e.preventDefault();ask(question)}}><label>Your question<textarea value={question} onChange={e=>setQuestion(e.target.value)} placeholder="मेरी मज़दूरी कब मिलेगी?"/></label><div className="actions"><button type="button" className="btn secondary" onClick={()=>voice.listen(lang,v=>{setQuestion(v);ask(v)})}><Mic size={17}/> Ask by voice</button><button className="btn primary" disabled={!question.trim()}>Ask</button></div></form>{answer&&<p className="clarify" lang={lang}>{answer}</p>}</section></div>:
    <><label className="search"><Search size={18}/><input type="search" value={query} placeholder="Search agreements" aria-label="Search agreements" onChange={e=>setQuery(e.target.value)}/></label>{loaded&&!records.length&&<div className="empty panel"><FileCheck2/><h2>No saved agreements yet</h2><p>Complete a conversation and confirm its terms to save your first record.</p></div>}
    {records.filter(r=>(r.id+JSON.stringify(r.fields)+r.workplace_category).toLowerCase().includes(query.toLowerCase())).map(r=><article className="panel sheet record" key={r.id}><span className="eyebrow">{r.mode} · Both participants confirmed</span><h2>{r.workplace_category} employment summary</h2><p>{new Date(r.created_at).toLocaleString()} · Revision {r.revision}</p><small>Agreement {r.id}</small><dl className="terms"><div><dt>Daily wage</dt><dd>{format(r.fields,'daily_wage')}</dd></div><div><dt>Hours</dt><dd>{r.fields.start_time} – {r.fields.end_time}</dd></div><div><dt>Payment</dt><dd>{r.fields.payment_frequency}</dd></div></dl><details><summary>View bilingual record</summary>{([r.worker_language,r.employer_language]).map(l=><p className="summary" lang={l} key={l}>{r.summary[l]}</p>)}</details><p className="muted">Mutually acknowledged employment summary. Independent legal verification has not been performed.</p><div className="actions">{([r.worker_language,r.employer_language]).map(l=><button key={l} className="btn secondary" onClick={()=>voice.speak(r.summary[l],l)}><Volume2 size={16}/>{names[l]}</button>)}<button className="btn primary" onClick={()=>download(r)}><Download size={16}/> Printable HTML</button><button disabled={busy} className="btn secondary" onClick={()=>{if(window.confirm('Delete this agreement, its transcript and linked tasks?'))void mutate('/agreements/'+r.id,'DELETE')}}><Trash2 size={16}/>Delete</button></div></article>)}</>}
  </div>
}
