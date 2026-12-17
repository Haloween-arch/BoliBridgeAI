import { useState } from 'react'
import { ArrowLeftRight, AudioLines, BriefcaseBusiness, Building2, ChevronDown, Languages, Mic, Play, ShieldCheck, Volume2 } from 'lucide-react'
import './style.css'

import type {Lang as Language} from './data'
type HomeProps = {
  live: boolean
  busy: boolean
  onListen: () => void
  onStart: (worker: Language, employer: Language, category: string, demo: boolean) => void
}

const languages = {
  gu: { name:'Gujarati', native:'ગુજરાતી', initial:'ગ' },
  ta: { name:'Tamil', native:'தமிழ்', initial:'த' },
  ml: { name:'Malayalam', native:'മലയാളം', initial:'മ' },
  en: { name: 'English', native: 'English', initial: 'A' },
  hi: { name: 'Hindi', native: 'हिन्दी', initial: 'अ' },
  kn: { name: 'Kannada', native: 'ಕನ್ನಡ', initial: 'ಕ' },
}
const workplaces = ['Construction', 'Manufacturing', 'Logistics', 'Agriculture', 'Domestic work', 'General workplace']

function LanguageField({ role, value, onChange }: { role: 'Worker' | 'Employer', value: Language, onChange: (next: Language) => void }) {
  return (
    <label className={'bb-language bb-' + role.toLowerCase()}>
      <span className="bb-field-label">{role} language</span>
      <span className="bb-input-shell">
        <span className="bb-glyph" aria-hidden="true">{languages[value].initial}</span>
        <select value={value} onChange={event => onChange(event.target.value as Language)} className="bb-picker">
          {Object.entries(languages).map(([id, language]) => <option key={id} value={id}>{language.name}{id==='en'?'':' · '+language.native}</option>)}
        </select>
        <ChevronDown aria-hidden="true" size={17} />
      </span>
    </label>
  )
}

export default function Home({ live, busy, onStart, onListen }: HomeProps) {
  const [worker, setWorker] = useState<Language>('hi')
  const [employer, setEmployer] = useState<Language>('kn')
  const [category, setCategory] = useState('Construction')
  const swap = () => { setWorker(employer); setEmployer(worker) }
  return (
    <div className="bb-home">
      <section className="bb-hero" aria-labelledby="bb-headline">
        <div className="bb-hero-copy">
          <span className="bb-hero-kicker"><AudioLines size={19} aria-hidden="true"/> Voice-first workplace communication</span>
          <h1 id="bb-headline">Different languages.<br/><em>Shared livelihoods.</em></h1>
          <p>Speak in your own language. Understand each other’s terms and save a work agreement you both confirm.</p>
          <button className="bb-demo" type="button" disabled={busy} onClick={() => onStart(worker, employer, category, true)}><Play size={15} fill="currentColor" aria-hidden="true"/> Try demo</button>
        </div>
        <div className="bb-hero-art">
          <img src="/workplace.webp" width="1080" height="720" alt="An engineer and a construction worker talking at a building site." fetchPriority="high"/>
          <div className="bb-language-pair"><Languages size={16} aria-hidden="true"/><span lang={worker}>{languages[worker].native}</span><ArrowLeftRight size={13} aria-hidden="true"/><span lang={employer}>{languages[employer].native}</span></div>
        </div>
      </section>
      <section className="bb-setup" aria-labelledby="bb-setup-heading">
        <div className="bb-heading-row">
          <div><h2 id="bb-setup-heading">Set up your conversation</h2><p>Choose each person’s language and the type of workplace.</p></div>
          <button type="button" className="bb-listen" onClick={onListen}><Volume2 size={18} aria-hidden="true"/> Listen to instructions</button>
        </div>
        <form onSubmit={event => { event.preventDefault(); onStart(worker, employer, category, !live) }} className="bb-form">
          <div className="bb-fields">
            <LanguageField role="Worker" value={worker} onChange={next => { if (next === employer) swap(); else setWorker(next) }}/>
            <button className="bb-swap" type="button" aria-label="Swap worker and employer languages" onClick={swap}><ArrowLeftRight size={16} aria-hidden="true"/></button>
            <LanguageField role="Employer" value={employer} onChange={next => { if (next === worker) swap(); else setEmployer(next) }}/>
            <label className="bb-workplace"><span className="bb-field-label">Workplace category</span><span className="bb-input-shell"><span className="bb-glyph"><Building2 aria-hidden="true" size={21}/></span><select className="bb-picker" value={category} onChange={event => setCategory(event.target.value)}>{workplaces.map(place => <option key={place}>{place}</option>)}</select><ChevronDown aria-hidden="true" size={17}/></span></label>
          </div>
          <div className="bb-form-footer">
            <div className={'bb-mode ' + (live ? 'bb-live' : '')}>
              {live ? <BriefcaseBusiness size={20} aria-hidden="true"/> : <AudioLines size={20} aria-hidden="true"/>}
              <div><strong>{live ? 'Live AI mode' : 'Demo mode'}</strong><span>{live ? 'Gemini processes the conversation for translation.' : 'Explore a sample conversation. Live translation requires configured credentials.'}</span></div>
            </div>
            <button type="submit" className="bb-start" disabled={busy}><Mic size={18} aria-hidden="true"/>{busy ? 'Starting…' : 'Start conversation'}</button>
          </div>
        </form>
        <p className="bb-privacy"><ShieldCheck size={16} aria-hidden="true"/> A record is saved only when both people confirm and consent.</p>
      </section>
    </div>
  )
}
