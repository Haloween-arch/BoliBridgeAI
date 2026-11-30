import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig(({mode}) => {
  const {LOCAL_API_PORT = '8000', LOCAL_SPEECH_PORT = LOCAL_API_PORT} = loadEnv(mode, '.', 'LOCAL_')
  return {plugins:[react()],server:{proxy:{
    '/api/speak':'http://127.0.0.1:'+LOCAL_SPEECH_PORT,
    '/api':'http://127.0.0.1:'+LOCAL_API_PORT,
  }}}
})
