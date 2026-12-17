import {useEffect,useRef,useState} from 'react'
import {Mic,Volume2,Square,MessageCircle,Check,FileText,Send,Play,Languages} from 'lucide-react'
import {api,format,labels,names,type Draft,type Role} from './data'
import type {Voice} from './voice'

function pendingWage(draft:Draft){
  if(draft.fields.daily_wage!=null)return
  const money=/₹|रुपये|रुपए|रुपया|ರೂಪಾಯಿ|rupees?/iu
  // Some providers omit both the field and the uncertainty flag for tentative offers.
  const workOffer=/(?:ಕೆಲಸಕ್ಕೆ|काम के लिए|for (?:the |this )?(?:work|job))\s*(?:₹\s*)?\d|ದಿನಗೂಲಿ|मज़दूरी|मजदूरी|daily wage/iu
  const turn=[...draft.messages].reverse().find(m=>m.speaker==='employer' && money.test(m.original_text) &&
    (workOffer.test(m.original_text) || Boolean(draft.issues.daily_wage)))
  if(!turn)return
  const amounts=[...turn.original_text.matchAll(/(?:₹\s*(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s*(?:रुपये|रुपए|रुपया|ರೂಪಾಯಿ|rupees?))/giu)]
  if(amounts.length!==1)return
  const amount='₹'+(amounts[0][1]||amounts[0][2])
  return {amount,turn,en:`Is ${amount} the daily wage or the amount for the whole job?`,hi:`आपने ${amount} का ज़िक्र किया था। क्या यह एक दिन की मज़दूरी है या पूरे काम की रकम? कृपया तय रकम बताइए।`,
    kn:`ನೀವು ${amount} ಬಗ್ಗೆ ಹೇಳಿದಿರಿ. ಇದು ಒಂದು ದಿನದ ಕೂಲಿಯೇ ಅಥವಾ ಇಡೀ ಕೆಲಸದ ಮೊತ್ತವೇ? ದಯವಿಟ್ಟು ನಿಗದಿಯಾದ ಮೊತ್ತವನ್ನು ತಿಳಿಸಿ.`}
}

function paymentDay(d:Draft){
  if(d.fields.payment_frequency || d.issues.payment_date)return
  if(d.fields.payment_date)return String(d.fields.payment_date)
  const latest=d.messages.filter(m=>m.speaker==='employer').at(-1)
  if(latest && /^ಸಂಬಳವನ್ನು\s+(?:ವಾರಾಂತ್ಯದಲ್ಲಿ[,،]?\s*ಅಂದರೆ\s+)?ಶನಿವಾರ(?:ದಂದು)?\s+ನೀಡಲಾಗುವುದು[.।!]?$/u.test(latest.original_text.trim()))return 'Saturday'
}

function clarification(d:Draft){
  const day=paymentDay(d)
  if(day && d.missing[0]==='payment_frequency' && !Object.keys(d.issues).some(k=>k!=='payment_frequency')){
    const saturday=['Saturday','ಶನಿವಾರ','शनिवार'].includes(day)
    return {...d.question,en:`Payment is due on ${day}. Is this a one-time or recurring payment?`,hi:`भुगतान ${saturday?'शनिवार':d.localized.payment_date?.hi||day} को होगा। क्या यह सिर्फ़ इस बार है या नियमित रूप से? कितनी बार भुगतान होगा?`,
            kn:`${saturday?'ಶನಿವಾರ':d.localized.payment_date?.kn||day} ಪಾವತಿ ಮಾಡಲಾಗುತ್ತದೆ. ಇದು ಈ ಬಾರಿ ಮಾತ್ರವೇ ಅಥವಾ ನಿಯಮಿತ ಪಾವತಿಯೇ? ಎಷ್ಟು ಬಾರಿ ಪಾವತಿ ಮಾಡುತ್ತೀರಿ?`}
  }
  return {...d.question,...pendingWage(d)}
}

export function Workflow({draft:d,update,review,onReview,onResume,onSaved,onEnd,voice}:{draft:Draft;update:(v:Draft)=>void;review:boolean;onReview:()=>void;onResume:()=>void;onSaved:()=>void;onEnd:()=>void;voice:Voice}){
  const [role,setRole]=useState<Role>('worker'),[input,setInput]=useState(''),[working,setWorking]=useState(''),[error,setError]=useState('')
  const [field,setField]=useState('daily_wage'),[value,setValue]=useState('')
  const [consent,setConsent]=useState<Record<Role,boolean>>({...d.consent})
  const lang=(r:Role)=>r==='worker'?d.worker_language:d.employer_language
  const pending=pendingWage(d)
  const day=paymentDay(d)
  const showEmployerPrompt=review||Boolean(d.fields.worker_name)
  const nextField=d.missing[0]
  const prompt=!review&&!d.fields.worker_name ? {gu:'તમારું નામ શું છે?',ta:'உங்கள் பெயர் என்ன?',ml:'നിങ്ങളുടെ പേര് എന്താണ്?',en:'What is your name?',hi:'आपका नाम क्या है?',kn:'ನಿಮ್ಮ ಹೆಸರೇನು?'} : clarification(d)
  function confirmMentionedRate(){
    if(!pending)return
    void run('Processing',async()=>{
      let current=d
      const fields=[['currency','INR'],['daily_wage',pending.amount.slice(1).replaceAll(',','')]]
      for(const [field,value] of fields){
        if(current.fields[field]===value&&!current.issues[field])continue
        current=await api<Draft>('/conversations/'+d.id+'/terms','PATCH',{speaker:role,field,value,revision:current.revision})
        update(current)
        setConsent({...current.consent})
      }
    })
  }
  const path='/conversations/'+d.id
  const busy=Boolean(working),blocked=Boolean(d.missing.length||Object.keys(d.issues).length)
  const listenerLanguage=showEmployerPrompt?d.employer_language:d.worker_language
  const spoken=prompt[listenerLanguage]
  const lastPrompt=useRef('')
  useEffect(()=>{
    if(review||!spoken){lastPrompt.current='';return}
    if(busy||voice.status!=='Ready'||lastPrompt.current===spoken)return
    // Defer until mount settles, and let a translated turn finish playing first.
    const timer=setTimeout(()=>{
      lastPrompt.current=spoken
      void voice.speak(spoken,listenerLanguage)
    },100)
    return ()=>clearTimeout(timer)
  },[review,spoken,busy,voice,listenerLanguage])
  const replayPrompt=<button type="button" className="btn secondary" onClick={()=>spoken&&voice.speak(spoken,listenerLanguage)}>
    <Volume2 size={16}/> Listen in {names[listenerLanguage]}
  </button>
  const responses={gu:'શું આ માહિતી સાચી છે?',ta:'இந்தத் தகவல் சரியா?',ml:'ഈ വിവരം ശരിയാണോ?',en:'Is this information correct?',hi:'क्या यह जानकारी सही है?',kn:'ಈ ಮಾಹಿತಿ ಸರಿಯಾಗಿದೆಯೇ?'}
  async function run(state:string,fn:()=>Promise<void>){
    if(busy)return
    setError('');setWorking(state)
    try{await fn()}catch(e){setError((e as Error).message)}finally{setWorking('')}
  }
  function send(speaker:Role,text:string){
    if(!text.trim())return
    voice.stop()
    void run('Translating',async()=>{
      const next=await api<Draft>(path+'/messages','POST',{speaker,text,revision:d.revision})
      update(next);setInput('')
      const last=next.messages[next.messages.length-1]
      void voice.speak(last.translated_text,last.target_language)
    })
  }
  function correct(term=field, entry=value){
    void run('Processing',async()=>{
      const next=await api<Draft>(path+'/terms','PATCH',{speaker:role,field:term,value:entry,revision:d.revision})
      setConsent({...next.consent});update(next);if(term===field)setValue('')
    })
  }
  function confirm(r:Role,response:string){
    void run('Processing',async()=>{const next=await api<Draft>(path+'/confirm','POST',{speaker:r,response,consent:consent[r],revision:d.revision});update(next)})
  }
  const sample=d.samples[Math.min(d.messages.length,d.samples.length)]
  function record(r:Role){setRole(r);voice.listen(lang(r),setInput)}
  const editor = role!=='employer' ? (review&&<button className="btn secondary" onClick={()=>setRole('employer')}>Switch to employer to correct terms</button>) : (<details className="editbox" open={Object.keys(d.issues).length>0||undefined}><summary>Add or edit an employment detail</summary>
      <form onSubmit={e=>{e.preventDefault();correct()}}><label>Employment detail<select value={field} onChange={e=>{setField(e.target.value);setValue('')}}>{Object.entries(labels).map(([k,l])=><option key={k} value={k}>{l}</option>)}</select></label><label>Correct value<input value={value} onChange={e=>setValue(e.target.value)} required maxLength={1500} placeholder={field.endsWith('_time')?'HH:MM':format(d.fields,field)}/></label><button className="btn primary" disabled={busy||!value.trim()}>Apply correction</button></form></details>)
  function terms(all:boolean){return <dl className="terms">{(all?Object.keys(labels):['worker_name',...Object.keys(labels).filter(k=>k!=='worker_name'&&(['daily_wage','start_time','end_time','payment_frequency'].includes(k)||d.fields[k]!==undefined))]).map(k=><div key={k}><dt>{labels[k]}</dt><dd className={d.fields[k]===undefined?'muted':''}>{k==='daily_wage'&&pending ? pending.amount+' mentioned · daily rate unconfirmed' : k==='payment_frequency'&&day ? day+' · frequency unconfirmed' : format(d.fields,k)}</dd></div>)}</dl>}
  return <div className="workspace">
    <div className="pagehead"><div><span className="eyebrow">{d.mode==='demo'?'Sample conversation':'Live AI'} · {d.workplace_category}</span><h1>{review?'Review and confirm':'Conversation'}</h1><p><Languages size={17}/> {names[d.worker_language]} ↔ {names[d.employer_language]}</p></div><button className="btn secondary" disabled={busy} onClick={onEnd}>End conversation</button></div>
    <div aria-live="polite" className="statusline"><i/>{working||voice.status} · Revision {d.revision}</div>
    {error&&<p role="alert" className="alert">{error}</p>}
    <div className="workgrid"><section className="panel sheet">
    {review?<><div className="sectionhead"><FileText/><h2>Employment summary</h2></div>{terms(true)}
      <h3>Review in your language</h3>
      {Array.from(new Set([d.worker_language,d.employer_language])).map(l=><details className="editbox" key={l}>
        <summary>{names[l]} summary</summary>
        <p lang={l} style={{whiteSpace:'pre-line'}}>{d.summary[l]}</p>
      </details>)}
      <div className="actions">{([d.worker_language,d.employer_language]).map(l=><button key={l} className="btn secondary" onClick={()=>voice.speak(d.summary[l]+'. '+responses[l],l)}><Volume2 size={17}/> Listen in {names[l]}</button>)}</div>
      {Object.keys(d.sources||{}).length>0&&<details className="editbox"><summary>Where did these terms come from?</summary>
        {Object.entries(d.sources).filter(([key])=>d.fields[key]!==undefined).map(([key,source])=>{
          const line=d.messages.find(m=>m.id===source)
          return <section key={key}><h4>{labels[key]||key} · {format(d.fields,key)}</h4>
            {line?<><strong>{line.speaker} · {names[line.source_language]}</strong><p lang={line.source_language}>{line.original_text}</p><p lang={line.target_language}>{line.translated_text}</p></>
              :<p>{source==='participant correction'?'Edited during review':'Source transcript unavailable'}</p>}
          </section>
        })}
      </details>}
      {editor}<button className="btn secondary" onClick={onResume}>Return to conversation</button>
    </>:<><div className="sectionhead"><MessageCircle/><h2>Conversation transcript</h2><span>{d.messages.length} turns</span></div>
      <div className="transcript">{d.messages.length===0&&<p className="empty">The worker or employer can speak first. Each translation will appear here.</p>}
      {d.messages.map(m=><article key={m.id} className={'bubble '+m.speaker}><strong>{m.speaker} · {names[m.source_language]}</strong><p lang={m.source_language}>{m.original_text}</p><div><small>{names[m.target_language]} translation</small><p lang={m.target_language}>{m.translated_text}</p><button className="icon-button" aria-label={'Replay '+names[m.target_language]+' translation'} onClick={()=>voice.speak(m.translated_text,m.target_language)}><Volume2 size={17}/></button></div></article>)}</div>
      <div className="mics">{(['worker','employer'] as Role[]).map(r=><button key={r} disabled={busy} className={'mic '+r} onClick={()=>voice.status==='Listening'&&role===r?voice.finish():record(r)}>{voice.status==='Listening'&&role===r?<Square/>:<Mic/>}<strong>{voice.status==='Listening'&&role===r?'Stop recording':r+' mic'}</strong><small>{names[lang(r)]}</small></button>)}</div>
      <form className="compose" onSubmit={e=>{e.preventDefault();send(role,input)}}><label>Editable transcript<select value={role} onChange={e=>{voice.stop();setRole(e.target.value as Role)}}><option value="worker">Worker</option><option value="employer">Employer</option></select></label>
      <textarea maxLength={2000} value={input} onChange={e=>setInput(e.target.value)} placeholder="Speak, type, or dictate with Wispr Flow…"/><button className="btn primary" disabled={busy||!input.trim()||voice.status==='Listening'}><Send size={16}/> Translate turn</button></form>
      {sample&&<div className="sample"><strong>Sample line · {sample.speaker}</strong><p lang={lang(sample.speaker)}>{sample.text}</p><button className="btn secondary" disabled={busy} onClick={()=>{setRole(sample.speaker);send(sample.speaker,sample.text)}}><Play size={15}/> Use sample line</button></div>}
    </>}
    </section><aside className="panel sheet">
    {review?<><h2>Mutual confirmation</h2><p>{Number(d.confirmed.worker)+Number(d.confirmed.employer)} of 2 confirmed · Revision {d.revision}</p>
    {(['worker','employer'] as Role[]).map(r=><div className="confirmcard" key={r}><h3>{r} {d.confirmed[r]&&<Check size={18}/>}</h3><p lang={lang(r)}>{responses[lang(r)]}</p><label className="check"><input type="checkbox" checked={consent[r]} onChange={async e=>{const checked=e.target.checked;setConsent({...consent,[r]:checked});if(d.confirmed[r])await run('Processing',async()=>update(await api<Draft>(path+'/confirm','POST',{speaker:r,response:'yes',consent:checked,revision:d.revision})))}} disabled={busy}/> I consent to storing this conversation and summary.</label>
    <div className="actions"><button className="btn primary" disabled={busy||blocked} onClick={()=>voice.listen(lang(r),s=>confirm(r,s))}><Mic size={16}/> Voice confirmation</button><button className="btn secondary" disabled={busy||blocked} onClick={()=>confirm(r,'yes')}>Confirm</button><button className="btn secondary" disabled={busy} onClick={()=>confirm(r,'no')}>Request change</button></div></div>)}
    <button className="btn primary wide" disabled={!d.eligible||busy||!consent.worker||!consent.employer} onClick={()=>void run('Saving',async()=>{await api('/agreements','POST',{conversation_id:d.id,revision:d.revision});onSaved()})}>Save agreement</button>
    </>:<><div className="sectionhead"><FileText/><h2>Employment details</h2></div>{!d.fields.worker_name&&<form className="editbox" onSubmit={e=>{
      e.preventDefault()
      const name=String(new FormData(e.currentTarget).get('worker_name')||'').trim()
      if(name)correct('worker_name',name)
    }}>
      <label lang={d.employer_language}>{prompt[d.employer_language]}
        <input name="worker_name" required pattern=".*\S.*" maxLength={150} disabled={busy}/>
      </label>
      <button className="btn primary" disabled={busy}>Save worker name</button>{replayPrompt}
    </form>}<details className="facts" open><summary>Extracted terms</summary>{terms(false)}</details>{editor}<button className="btn primary wide" disabled={busy} onClick={onReview}>Review and confirm</button></>}
    {showEmployerPrompt&&(d.missing.length>0||Object.keys(d.issues).length>0)&&<div className="clarify"><strong>Suggested question for the employer</strong>{Object.entries(d.issues).filter(([k])=>!(pending&&k==='daily_wage')).map(([k,v])=><p key={k}>{labels[k]||'Review'} · {v}</p>)}<p lang={d.worker_language}>{prompt[d.worker_language]}</p>{replayPrompt}{!review&&<button className="btn secondary" disabled={busy} onClick={()=>record('employer')}><Mic size={16}/> Employer reply</button>}</div>}
    {role==='employer'&&showEmployerPrompt&&day&&nextField==='payment_frequency'&&<div className="actions">{[day+' only','Every '+day].filter((v,i)=>i===0||/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)$/i.test(day)).map(schedule=><button className="btn secondary" key={schedule} disabled={busy} onClick={()=>void run('Processing',async()=>{
      const next=await api<Draft>(path+'/terms','PATCH',{speaker:role,field:'payment_frequency',value:schedule,revision:d.revision})
      update(next);setConsent({...next.consent})
    })}>Confirm {schedule}</button>)}</div>}
    {role==='employer'&&showEmployerPrompt&&pending&&nextField==='daily_wage'&&<button className="btn secondary" disabled={busy} onClick={confirmMentionedRate}>Confirm {pending.amount} per day</button>}
    </aside></div></div>
}
