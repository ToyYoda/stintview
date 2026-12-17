// Public, read-only demonstration. The pilot has no access to the OAuth routes.
export { TeamObject } from '../src/team-object';

type Preview = {
  ASSETS: { fetch(request:Request):Promise<Response> };
  DB: { prepare(sql:string): {first():Promise<unknown>} };
};

export default {
  async fetch(request:Request, env:Preview):Promise<Response> {
    const url = new URL(request.url);
    if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405});
    if (url.pathname === '/api/v1/health') {
      await env.DB.prepare('SELECT teamId FROM teams LIMIT 1').first();
      return Response.json({ok:true,mode:'demo'}, {headers:{'cache-control':'no-store'}});
    }
    if (!['/', '/handbuch.pdf'].includes(url.pathname)) return new Response(null,{status:404});
    const result = await env.ASSETS.fetch(request);
    const response = new Response(result.body,result);
    response.headers.set('Referrer-Policy','no-referrer');
    response.headers.set('X-Content-Type-Options','nosniff');
    response.headers.set('Content-Security-Policy',
      "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    return response;
  },
};
