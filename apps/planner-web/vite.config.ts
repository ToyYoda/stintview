import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pushMessage} from './src/i18n';
import {defineConfig} from 'vite';
export default defineConfig({
  publicDir:'public',
  plugins:[{
    name:'planner-headers',
    generateBundle(_,bundle){
      const assets=Object.keys(bundle).filter(file=>file.startsWith('assets/')&&!file.endsWith('.map'));
      const worker=readFileSync(new URL('./public/sw.js',import.meta.url),'utf8')
        .replace('/*pushMessage*/{}',JSON.stringify(pushMessage))
        .replace('/*assets*/',assets.map(file=>JSON.stringify('/'+file)).join(','));
      const version=createHash('sha256').update(worker).update(String(bundle['index.html']?.type==='asset'?bundle['index.html'].source:'')).digest('hex');
      this.emitFile({type:'asset',fileName:'sw.js',source:worker.replace('/*version*/',version)});
      this.emitFile({type:'asset',fileName:'_headers',
        source:"/*\n  Content-Security-Policy: default-src 'self'; frame-ancestors 'none'; base-uri 'none'\n  Referrer-Policy: no-referrer\n"});
    }
  }]
});
