export type Lang = 'hi'|'kn'|'en'|'gu'|'ta'|'ml'
export type Role = 'worker'|'employer'
export type Values = Record<string,string|number>
export interface Line {id:string;speaker:Role;source_language:Lang;target_language:Lang;original_text:string;translated_text:string}
export interface Agreement {id:string;revision:number;fields:Values;summary:Record<Lang,string>;localized:Record<string,Record<Lang,string>>;confirmed:Record<Role,boolean>;consent:Record<Role,boolean>;workplace_category:string;created_at:string;mode:'demo'|'live';worker_language:Lang;employer_language:Lang}
export interface Draft extends Agreement {messages:Line[];missing:string[];issues:Record<string,string>;samples:{speaker:Role;text:string}[];eligible:boolean;question:Partial<Record<Lang,string>>;sources:Record<string,string>;saved:boolean}
export const names={hi:'Hindi',kn:'Kannada',en:'English',gu:'Gujarati',ta:'Tamil',ml:'Malayalam'}
export const labels:Record<string,string>={daily_wage:'Daily wage',start_time:'Start time',end_time:'End time',payment_frequency:'Payment schedule',currency:'Currency',worker_name:'Worker name',employer_name:'Employer name',workplace:'Workplace',job_role:'Job role',payment_date:'Payment date',overtime_rate:'Hourly overtime rate',weekly_holiday:'Weekly holiday',assigned_tasks:'Assigned tasks',additional_conditions:'Additional conditions'}
export function format(f:Values,k:string){return f[k]===undefined?'Unspecified':k==='daily_wage'&&f.currency==='INR'?'₹'+f[k]:String(f[k])}
export function credential(){
  let key=localStorage.getItem('bolibridge.session')
  if(!key){key=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');localStorage.setItem('bolibridge.session',key)}
  return key
}
export async function api<T>(path:string,method='GET',data?:unknown):Promise<T>{
  const base=(import.meta.env.VITE_API_URL||'').replace(/\/$/,'')
  let response:Response
  try{response=await fetch(base+'/api'+path,{method,headers:{Authorization:'Bearer '+credential(),...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(45000)})}
  catch{throw new Error('Could not reach the service. Check your connection and retry.')}
  const body=await response.json().catch(()=>({detail:'Unexpected server response. Please retry.'}))
  if(!response.ok)throw new Error(body.detail||'Request failed. Please retry.')
  return body
}
export async function audio(path:string,data:unknown):Promise<Blob>{
  const base=(import.meta.env.VITE_API_URL||'').replace(/\/$/,'')
  const response=await fetch(base+'/api'+path,{method:'POST',headers:{Authorization:'Bearer '+credential(),'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(50000)})
  if(!response.ok){const body=await response.json().catch(()=>({detail:'Speech service unavailable.'}));throw new Error(body.detail||'Speech service unavailable.')}
  return response.blob()
}
