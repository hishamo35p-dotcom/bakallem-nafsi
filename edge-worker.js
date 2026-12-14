// Cloudflare Worker: configure ORIGIN (https://your-node-origin), EDGE_SECRET (secret).
// Bind a custom domain to this Worker. The origin rejects requests without the shared secret.
export default {async fetch(request,env){
 if(!env.EDGE_SECRET||!env.ORIGIN)return new Response('Configuration required',{status:503});
 if(!['SA','KW','AE','BH','OM','QA'].includes(request.cf?.country))return new Response('<html lang="ar" dir="rtl"><meta charset="utf-8"><h1>بكلم نفسي متاح داخل دول الخليج فقط</h1></html>',{status:403,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
 const incoming=new URL(request.url),target=new URL(env.ORIGIN);target.pathname=incoming.pathname;target.search=incoming.search;
 const headers=new Headers(request.headers);headers.delete('host');headers.set('x-edge-secret',env.EDGE_SECRET);headers.set('x-verified-country',request.cf.country);headers.set('x-verified-ip',request.headers.get('CF-Connecting-IP')||'unknown');headers.set('x-public-host',incoming.host);
 return fetch(target,{method:request.method,headers,body:['GET','HEAD'].includes(request.method)?undefined:request.body,redirect:'manual'});
}};
