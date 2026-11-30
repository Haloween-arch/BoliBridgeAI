import {useState,useRef,useEffect} from 'react'
import {audio} from './data'
type Result = {results:ArrayLike<ArrayLike<{transcript:string;confidence:number}>>}
interface Recognition {lang:string;continuous:boolean;interimResults:boolean;onresult:((e:Result)=>void)|null;onerror:((e:{error:string})=>void)|null;onend:(()=>void)|null;start:()=>void;stop:()=>void;abort:()=>void}
type Browser = Window & {SpeechRecognition?: new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition}

export function useVoice(){
  const [status,setStatus]=useState('Ready'),[notice,setNotice]=useState('')
  const rec=useRef<Recognition|null>(null), epoch=useRef(0)
  const releasePlayer=useRef<()=>void>(()=>{})
  function stop(){
    releasePlayer.current()
    epoch.current++
    if(rec.current){const r=rec.current;rec.current=null;r.abort()}
    window.speechSynthesis?.cancel()
    setStatus('Ready')
  }
  useEffect(()=>()=>{epoch.current++;releasePlayer.current();rec.current?.abort();window.speechSynthesis?.cancel()},[])
  function listen(lang:string,done:(input:string)=>void){
    stop();setNotice('')
    const browser=window as Browser, Constructor=browser.SpeechRecognition||browser.webkitSpeechRecognition
    if(!Constructor){setStatus('Error');setNotice('Speech recognition is unavailable. Type or dictate into the text box.');return}
    const r=new Constructor(), ticket=epoch.current
    rec.current=r;r.lang=lang+'-IN';r.continuous=false;r.interimResults=false
    let heard=false
    r.onresult=e=>{if(ticket!==epoch.current)return;const result=e.results[0]?.[0]
      if(!result?.transcript.trim()||(result.confidence>0&&result.confidence<0.45)){setNotice('Speech was unclear. Record again or type the words.');return}
      heard=true;setStatus('Processing');done(result.transcript.trim())
    }
    r.onerror=e=>{if(ticket!==epoch.current)return;heard=true;setStatus('Error');setNotice(e.error==='not-allowed'?'Microphone permission denied. Allow microphone access or type a transcript.':'Recording failed ('+e.error+'). Retry or type your words.')}
    r.onend=()=>{if(ticket!==epoch.current)return;rec.current=null;setStatus(s=>s==='Error'?s:'Ready');if(!heard)setNotice('No clear speech received. Retry recording or enter text.')}
    try{r.start();setStatus('Listening')}catch{rec.current=null;setStatus('Error');setNotice('Microphone unavailable. Retry or enter text.')}
  }
  async function speak(text:string,language:string,after?:()=>void):Promise<void>{
    if(text.length>1200){
      const prefix=text.slice(0,1200)
      const breaks=[...prefix.matchAll(/[।.!?\n](?:\s|$)/gu)]
      const sentence=breaks[breaks.length-1]
      const boundary=sentence ? sentence.index!+1 : prefix.lastIndexOf(' ')
      const cut=boundary>0 ? boundary : [...prefix].slice(0,-1).join('').length
      return speak(text.slice(0,cut),language,()=>{void speak(text.slice(cut).trimStart(),language,after)})
    }
    stop();setNotice('');const ticket=epoch.current
    setStatus('Speaking')
    try{
      const blob=await audio('/speak',{text,language})
      if(ticket!==epoch.current)return
      const url=URL.createObjectURL(blob),player=new Audio(url)
      releasePlayer.current=()=>{player.onended=null;player.onerror=null;player.pause();URL.revokeObjectURL(url);releasePlayer.current=()=>{}}
      player.onended=()=>{URL.revokeObjectURL(url);if(ticket===epoch.current){setStatus('Ready');after?.()}}
      player.onerror=()=>{URL.revokeObjectURL(url);if(ticket===epoch.current){setStatus('Ready');setNotice('Generated audio could not play. The transcript is available to read.')}}
      await player.play()
      return
    }catch{
      if(ticket!==epoch.current)return
      releasePlayer.current()
      // English browser speech remains a useful no-key fallback.
    }
    const synth=window.speechSynthesis
    const voice=synth?.getVoices().find(v=>v.lang.toLowerCase().split(/[-_]/)[0]===language)
    if(!voice){setStatus('Ready');setNotice('Audio unavailable. You can continue using text.');return}
    const u=new SpeechSynthesisUtterance(text);u.voice=voice;u.lang=voice.lang
    u.onend=()=>{if(ticket===epoch.current){setStatus('Ready');after?.()}}
    u.onerror=()=>{if(ticket===epoch.current){setStatus('Error');setNotice('Playback failed. The transcript is available to read.')}}
    setStatus('Speaking');synth.speak(u)
  }
  return {status,notice,stop,listen,speak,finish:()=>rec.current?.stop()}
}
export type Voice=ReturnType<typeof useVoice>
