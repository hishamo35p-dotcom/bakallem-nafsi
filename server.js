const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const secret = process.env.EDGE_SECRET || '';
const port = Number(process.env.PORT || 3000);
const clients = new Map(), rooms = new Map(), bans = new Map(), limits = new Map();
function cleanName(value){return typeof value==='string'?value.normalize('NFC').trim().replace(/\s+/gu,' '):'';}
function validName(name){return name.length>=1&&name.length<=24&&/^[\p{L}\p{M}\p{N} _.-]+$/u.test(name);}
const random = () => crypto.randomBytes(24).toString('hex');
const now = () => Date.now();
function eq(a,b){ const x=Buffer.from(a||''),y=Buffer.from(b||''); return x.length===y.length && crypto.timingSafeEqual(x,y); }
function allowed(req){return secret ? eq(req.headers['x-edge-secret'],secret) && ['SA','KW','AE','BH','OM','QA'].includes(req.headers['x-verified-country']) : ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);}
function ip(req){return secret ? String(req.headers['x-verified-ip']||'unknown') : req.socket.remoteAddress;}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
function event(room, data){room.seq++;room.messages.push({...data,id:room.seq});if(room.messages.length>80)room.messages.shift();}
function leave(c){const room=rooms.get(c.room);c.room=null;c.waiting=false;c.typingUntil=0;if(!room)return;room.members=room.members.filter(x=>x!==c.id); if(room.members.length){event(room,{kind:'system',text:'غادر أحد المشاركين الغرفة.'});}else{rooms.delete(room.id);}}
function match(){const waiting=[...clients.values()].filter(c=>c.waiting && !c.room && now()-c.seen<20000);while(waiting.length>=4){const group=waiting.splice(0,4);const room={id:random(),members:group.map(c=>c.id),seats:group.map(c=>c.id),messages:[],seq:0,reports:new Map()};rooms.set(room.id,room);for(const c of group){c.room=room.id;c.waiting=false;}event(room,{kind:'system',text:'اكتمل العدد! ابدأوا السالفة 👋'});}}
function cleanup(){for(const c of clients.values())if(now()-c.seen>25000){leave(c);clients.delete(c.id);}for(const [k,v] of bans)if(v<now())bans.delete(k);for(const [k,v] of limits)if(now()-v.start>60000)limits.delete(k);match();}
setInterval(cleanup,5000).unref();
function snapshot(c){const room=rooms.get(c.room);return {online:clients.size,waiting:[...clients.values()].filter(x=>x.waiting).length,status:room?'chat':c.waiting?'waiting':'home',room:room?.id||null,members:room?room.members.map(id=>({seat:room.seats.indexOf(id),me:id===c.id,name:clients.get(id)?.name||'CEO',typing:id!==c.id&&(clients.get(id)?.typingUntil||0)>now()})):[],messages:room?room.messages.map(m=>({id:m.id,kind:m.kind,text:m.text,name:m.name,seat:room.seats.indexOf(m.sender),me:m.sender===c.id})):[]};}
async function body(req){let s='';for await(const b of req){s+=b;if(s.length>8192)throw Error('too large');}return JSON.parse(s||'{}');}
function rate(key,max){let l=limits.get(key);if(!l||now()-l.start>60000){l={start:now(),n:0};limits.set(key,l);}return ++l.n<=max;}
const files={'/':['index.html','text/html; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8'],'/app.js':['app.js','application/javascript; charset=utf-8']};
const server=http.createServer(async(req,res)=>{res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
 const url=new URL(req.url,'http://localhost');const p=url.pathname;
 if(!allowed(req)){res.writeHead(403,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end('<html lang="ar" dir="rtl"><meta charset="utf-8"><title>بكلم نفسي</title><h1>بكلم نفسي متاح داخل دول الخليج فقط</h1></html>');}
 if(req.method==='GET'&&files[p]){const [f,type]=files[p];res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});return res.end(fs.readFileSync(path.join(__dirname,'public',f)));}
 if(!p.startsWith('/api/'))return json(res,404,{error:'غير موجود'});
 const address=ip(req);if((bans.get(address)||0)>now())return json(res,403,{error:'الدخول موقوف مؤقتًا بسبب البلاغات.'});
 if(!rate('ip:'+address,900))return json(res,429,{error:'حاول لاحقًا.'});
 if(req.method==='POST'&&req.headers.origin){let origin;try{origin=new URL(req.headers.origin).host;}catch{return json(res,403,{error:'طلب غير مسموح'});}if(origin!==req.headers.host && !(secret&&origin===req.headers['x-public-host']))return json(res,403,{error:'طلب غير مسموح'});}
 try{
 if(p==='/api/session'&&req.method==='POST'){if(!rate('new:'+address,40))return json(res,429,{error:'حاول لاحقًا'});if(clients.size>=2000)return json(res,503,{error:'الخدمة مشغولة'});const id=random();const c={id,ip:address,seen:now(),room:null,waiting:false,typingUntil:0,lastMessage:0,name:''};clients.set(id,c);return json(res,200,{token:id,...snapshot(c)});}
 const c=clients.get((req.headers.authorization||'').replace(/^Bearer /,''));if(!c||c.ip!==address)return json(res,401,{error:'انتهت الجلسة'});c.seen=now();
 if(p==='/api/state'&&req.method==='GET')return json(res,200,snapshot(c));
 if(req.method!=='POST')return json(res,405,{error:'طريقة غير مسموحة'});
 const data=await body(req);
 if(p==='/api/join'){if(data.adult!==true)return json(res,400,{error:'يجب تأكيد العمر والموافقة على القواعد'});if(!c.room&&!c.waiting){const name=cleanName(data.name);if(!validName(name))return json(res,400,{error:'اختر اسمًا من ١ إلى ٢٤ حرفًا أو رقمًا'});c.name=name;c.waiting=true;}match();}
 else if(p==='/api/leave'){leave(c);}
 else if(p==='/api/skip'){if(!c.name||(!c.room&&!c.waiting))return json(res,400,{error:'ابدأ السالفة أولًا'});if(!rate('skip:'+c.id,12))return json(res,429,{error:'انتظر قليلًا قبل التخطي'});leave(c);c.waiting=true;match();}
 else if(p==='/api/typing'){if(c.room)c.typingUntil=now()+2500;}
 else if(p==='/api/message'){const room=rooms.get(c.room);if(!room)return json(res,409,{error:'لا توجد غرفة'});if(data.room!==room.id)return json(res,409,{error:'تغيرت الغرفة'});const text=typeof data.text==='string'?data.text.trim():'';if(!text||text.length>500)return json(res,400,{error:'الرسالة من ١ إلى ٥٠٠ حرف'});if(now()-c.lastMessage<700||!rate('msg:'+c.id,35))return json(res,429,{error:'تمهل قليلًا'});c.lastMessage=now();c.typingUntil=0;event(room,{kind:'message',sender:c.id,name:c.name,text});}
 else if(p==='/api/report'){const room=rooms.get(c.room);const target=room?.seats[data.seat];if(!room||data.room!==room.id||!target||target===c.id||!room.members.includes(target))return json(res,400,{error:'المشارك غير موجود'});let reporters=room.reports.get(target);if(!reporters){reporters=new Set();room.reports.set(target,reporters);}reporters.add(c.id);if(reporters.size>=2){const bad=clients.get(target);if(bad){if(bad.ip!==c.ip||secret)bans.set(bad.ip,now()+15*60000);leave(bad);clients.delete(target);}}return json(res,200,{...snapshot(c),notice:'تم استلام البلاغ.'});}
 else return json(res,404,{error:'غير موجود'});
 return json(res,200,snapshot(c));
 }catch{return json(res,400,{error:'طلب غير صالح'});}
});
server.listen(port,secret?'0.0.0.0':'127.0.0.1',()=>console.log(`BAKALLEM NAFSI: http://localhost:${port} (${secret?'GCC edge mode':'local demo only'})`));
