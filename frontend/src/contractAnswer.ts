import type {Agreement, Lang} from './data'

// Each topic selects lines from the saved, localized agreement summary.
const topics: [RegExp, string, string, string][] = [
  [/wage|salary|earn|how much.*pay|pay rate|daily rate|म[ज़ज]+दूरी|वेतन|सैलरी|मजूरी|दिहाड़ी|कितने (पैसे|रुपये)|majdoori|kitn[ae] pais|ಕೂಲಿ|ಸಂಬಳ/i,'Daily wage','दैनिक मज़दूरी','ದಿನಗೂಲಿ'],
  [/paid|payday|payment|when.*pay|भुगतान|पैसे कब|कब मिले|kab mile|ಪಾವತಿ|ಹಣ ಯಾವಾಗ/i,'Payment frequency','भुगतान का क्रम','ಪಾವತಿ ಅವಧಿ'],
  [/paid|payday|payment|when.*pay|भुगतान|पैसे कब|कब मिले|kab mile|ಪಾವತಿ|ಹಣ ಯಾವಾಗ/i,'Payment date','भुगतान की तारीख','ಪಾವತಿ ದಿನಾಂಕ'],
  [/start|arriv|report|begin|shift|working hours|शुरू|आना|कितने बजे|shuru|ಕೆಲಸದ ಸಮಯ|ಆರಂಭ|ಪ್ರಾರಂಭ/i,'Start time','काम शुरू','ಕೆಲಸ ಆರಂಭ'],
  [/finish|end time|shift|work end|leave work|working hours|खत्म|ख़त्म|समाप्त|तक काम|khatam|ಮುಗಿ|ಮುಕ್ತಾಯ|ಕೆಲಸದ ಸಮಯ/i,'End time','काम समाप्त','ಕೆಲಸ ಮುಕ್ತಾಯ'],
  [/overtime|extra hours|ओवरटाइम|अतिरिक्त घंटे|ಓವರ್.?ಟೈಮ್|ಹೆಚ್ಚುವರಿ/i,'Overtime rate','ओवरटाइम दर','ಹೆಚ್ಚುವರಿ ಕೆಲಸದ ದರ'],
  [/holiday|day off|days off|weekly off|छुट्टी|अवकाश|chhutti|ರಜೆ/i,'Weekly holiday','साप्ताहिक अवकाश','ವಾರದ ರಜೆ'],
  [/workplace|location|where.*work|site address|कहाँ|कहां|kahan|ಎಲ್ಲಿ|ಸ್ಥಳ/i,'Workplace','कार्यस्थल','ಕೆಲಸದ ಸ್ಥಳ'],
  [/employer|boss|who.*hir|नियोक्ता|मालिक|malik|ಮಾಲೀಕ|ಉದ್ಯೋಗದಾತ/i,'Employer name','नियोक्ता','ಉದ್ಯೋಗದಾತ'],
  [/worker.?s? name|employee name|who is the worker|श्रमिक|मज़दूर का नाम|ಕಾರ್ಮಿಕ/i,'Worker name','श्रमिक','ಕಾರ್ಮಿಕ'],
  [/role|job title|पद|भूमिका|ಹುದ್ದೆ|ಪಾತ್ರ/i,'Job role','काम की भूमिका','ಕೆಲಸದ ಪಾತ್ರ'],
  [/duties|responsibilit|tasks?|what.*work.*do|काम बत|जिम्मेदारी|क्या काम|ಕೆಲಸಗಳ|ಜವಾಬ್ದಾರಿ/i,'Assigned tasks','सौंपे गए काम','ನಿಯೋಜಿತ ಕೆಲಸ'],
  [/conditions|special terms|शर्त|नियम|ಷರತ್ತು/i,'Additional conditions','अन्य शर्तें','ಇತರ ಷರತ್ತುಗಳು'],
  [/currency|मुद्रा|ಕರೆನ್ಸಿ/i,'Currency','मुद्रा','ಕರೆನ್ಸಿ'],
]

export function contractAnswer(record:Agreement, question:string, lang:Lang){
  const summary=record.summary[lang] || ''
  if (/summari[sz]e|summary|all terms|सारांश|सारी शर्तें|ಸಾರಾಂಶ/i.test(question)) return summary
  if(lang!=='en' && lang!=='hi' && lang!=='kn') return ''
  const column=lang==='hi'?2:lang==='kn'?3:1
  const labels=topics.filter(([pattern])=>pattern.test(question)).map(topic=>topic[column])
  const lines=summary.split('\n').filter(line=>labels.includes(line.split(':',1)[0]))
  if(lines.length && /tomorrow|कल|ನಾಳೆ/i.test(question) && labels.includes(topics[3][column])){
    lines.push({en:'Attendance tomorrow has not been confirmed.',hi:'कल की उपस्थिति की अलग पुष्टि नहीं है।',kn:'ನಾಳೆಯ ಹಾಜರಾತಿಯ ಪ್ರತ್ಯೇಕ ದೃಢೀಕರಣ ಇಲ್ಲ.'}[lang])
  }
  return lines.join('\n')
}
