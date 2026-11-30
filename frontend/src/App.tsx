import {useEffect,useState} from 'react'
import {Link,NavLink,Route,Routes,useNavigate,useLocation,useParams,Navigate} from 'react-router-dom'
import {AudioLines,FileText,ListChecks,VolumeX,Languages,MessageCircle} from 'lucide-react'
import {api,type Draft,type Lang} from './data'
import {useVoice,type Voice} from './voice'
import Home from './Home'
import {Workflow} from './Workflow'
import {Records} from './Records'
import './workspace.css'

function SessionScreen({review,voice}:{review:boolean;voice:Voice}){
  const {id}=useParams(),[draft,setDraft]=useState<Draft|null>(null),[error,setError]=useState('')
  const nav=useNavigate()
  useEffect(()=>{let active=true;api<Draft>('/conversations/'+id).then(d=>{if(active)setDraft(d)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[id,review])
  if(error)return <section className="sheet panel"><p role="alert">{error}</p><Link to="/">Return to setup</Link></section>
  if(!draft)return <p role="status">Loading conversation…</p>
  if(draft.saved)return <Navigate to="/agreements" replace/>
  async function end(){if(!window.confirm('Discard this temporary conversation and return to setup?'))return;try{await api('/conversations/'+id,'DELETE');sessionStorage.removeItem('bolibridge.draft');nav('/')}catch(e){setError((e as Error).message)}}
  return <Workflow key={draft.id} draft={draft} review={review} update={setDraft} onEnd={()=>void end()} onSaved={()=>{sessionStorage.removeItem('bolibridge.draft');nav('/agreements')}} onReview={()=>nav('/review/'+id)} onResume={()=>nav('/conversation/'+id)} voice={voice}/>
}

export default function App(){
  const [live,setLive]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const voice=useVoice(),nav=useNavigate(),location=useLocation()
  useEffect(()=>{api<{live:boolean}>('/config').then(c=>setLive(c.live)).catch(e=>setError(e.message));window.speechSynthesis?.getVoices()},[])
  const stop=voice.stop
  useEffect(()=>{stop()},[location.pathname]) // audio belongs to the current screen
  async function start(worker:Lang,employer:Lang,category:string,demo:boolean){
    setError('');setBusy(true)
    try{const d=await api<Draft>('/conversations','POST',{worker_language:worker,employer_language:employer,workplace_category:category,mode:demo?'demo':'live'});sessionStorage.setItem('bolibridge.draft',d.id);nav('/conversation/'+d.id)}catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  const active=sessionStorage.getItem('bolibridge.draft')
  return <><a href="#main" className="skip">Skip to content</a><header className="top"><div className="bar"><Link className="brand" to="/"><img alt="" src="/bolibridge-mark.svg"/><span>BoliBridge <b>AI</b></span></Link><nav aria-label="Workspace"><NavLink to="/" end><AudioLines size={18}/> Workspace</NavLink><NavLink to="/agreements"><FileText size={17}/> Agreements</NavLink><NavLink to="/tasks"><ListChecks size={18}/> Tasks</NavLink></nav><span className="interface"><Languages size={17}/> English</span></div></header>
  <main id="main" className="wrap">{error&&<p role="alert" className="alert">{error} <button onClick={()=>window.location.reload()}>Retry</button></p>}{voice.notice&&<p className="notice" role="status">{voice.notice}</p>}{voice.status==='Speaking'&&<button className="audio-stop btn secondary" onClick={voice.stop}><VolumeX size={16}/> Stop playback</button>}
  {location.pathname==='/'&&active&&<Link className="resume" to={'/conversation/'+active}><MessageCircle size={16}/> Resume current conversation</Link>}
  <Routes><Route path="/" element={<Home live={live} busy={busy} onStart={start} onListen={()=>voice.speak('Choose the worker and employer languages and workplace, then start a conversation. Take turns using the microphones. Review and confirm the terms together.','en')}/>}/><Route path="/conversation/:id" element={<SessionScreen review={false} voice={voice}/>}/><Route path="/review/:id" element={<SessionScreen review voice={voice}/>}/><Route path="/agreements" element={<Records tasksPage={false} voice={voice}/>}/><Route path="/tasks" element={<Records tasksPage voice={voice}/>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes></main><footer className="foot"><span>BoliBridge AI</span><span>Different languages. Shared livelihoods.</span></footer></>
}
