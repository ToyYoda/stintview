import {defineConfig} from 'vite';
export default defineConfig({
  publicDir:'../../site/assets/brand',
  plugins:[{
    name:'planner-headers',
    generateBundle(){
      this.emitFile({type:'asset',fileName:'_headers',
        source:"/*\n  Content-Security-Policy: default-src 'self'; frame-ancestors 'none'; base-uri 'none'\n  Referrer-Policy: no-referrer\n"});
    }
  }]
});
