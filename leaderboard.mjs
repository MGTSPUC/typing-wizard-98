// Scores are recomputed from game events. No raw keystrokes are collected.
import {lengths,paragraphs,chargeRules,chargeLengths} from './rules.mjs';
function reply(data,status=200){
 return Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
}
function bad(){return reply({error:'invalid'},400)}
async function hash(value){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
function capacity(n){
 return n%4===0?1:Math.min(16,6+Math.floor((n-1)/2))+(n===3||n===5?1:0)
}
export function verify(events,wave){
 if(!Array.isArray(events)||events.length>4500||!Number.isInteger(wave)||wave<1||wave>300)return;
 let score=0,combo=0,green=0,energy=0,health=5,mana=0,chars=0,w=1,done=0,wards=0,letters=0;
 for(const event of events){
  if(!Array.isArray(event)||event.length<2||event.length>6||health<=0)return;
  const [num,cmd,...args]=event;
  if(num===w+1&&done===capacity(w)){w++;done=wards=letters=0}
  if(num!==w||done>=capacity(w))return;
  if(cmd==='miss'){
   if(w%4!==0)done++;
   combo=0;health--;
   if(green===10){health++;green=0}
   continue
  }
  if(w%4===0){
   const rank=Math.min(5,w/4-1);
   if(cmd==='ward'){
    const [,target,min,max]=chargeRules[rank],len=chargeLengths[args[0]];
    if(args.length!==1||!Number.isInteger(args[0])||!Number.isInteger(len)||len<min||len>max)return;
    wards++;letters+=len;chars+=len;
    if(wards===target){score+=letters*10+250*w;done++}
    continue
   }
   // Accept completed passage events from games already open before this update.
   if(wards)return;
   const size=paragraphs[rank];
   if(cmd!=='boss'||args.length!==1||!size.includes(args[0]))return;
   chars+=args[0];score+=args[0]*10+250*w;done++;continue
  }
  if(!args.length||!['type','chain','ult'].includes(cmd))return;
  const special=cmd==='ult';
  if(special){
   if(mana!==10||args.length>5)return;
   mana=0;chars+=9
  }else{
   if(cmd==='chain'){
    if(energy!==2||args.length>3)return;
    energy=0;chars+=6
   }else if(args.length!==1)return;
   mana=Math.min(10,mana+1);combo++
  }
  let first=true;
  for(const pair of args){
   if(!Array.isArray(pair)||pair.length!==2||!pair.every(Number.isInteger))return;
   const [cat,idx]=pair;
   const n=lengths[cat]?.[idx];if(!n||++done>capacity(w))return;
   if(first&&!special)chars+=n;
   first=false;
   if(cat===0)green=Math.min(10,green+1);
   if(cat===3)energy=Math.min(2,energy+1);
   score+=50+n*10+w*10+(special?0:Math.min(10,combo-1)*5)
  }
  if(green===10&&health<5){health++;green=0}
 }
 if(w!==wave||!score||(!(!health||done===capacity(w))))return;
 return {score,chars}
}
export async function handle(req,db){
 let u=new URL(req.url),now=Date.now(),expiry=now-86400000;
 if(req.method==='GET'){
  const mode=Number(u.searchParams.get('mode')||10);
  if(![7,10,14].includes(mode))return bad();
  const result=await db.prepare('SELECT name,score,wave FROM scores WHERE mode=? ORDER BY score DESC,wave DESC,updated ASC,player ASC LIMIT 20').bind(mode).all();
  return reply({rows:result.results})
 }
 if(req.method!=='POST')return reply({error:'method'},405);
 if(req.headers.get('sec-fetch-site')==='cross-site'||!req.headers.get('content-type')?.startsWith('application/json'))return reply({error:'origin'},403);
 const limit=145000;
 if(Number(req.headers.get('content-length'))>limit)return bad();
 let payload;
 try{
  const body=await req.text();if(body.length>limit)return bad();payload=JSON.parse(body)
 }catch{return bad()}
 if(typeof payload?.key!=='string'||!/^[a-f0-9]{64}$/.test(payload.key))return bad();
 const player=await hash(payload.key);
 if(payload.action==='begin'){
  const token=crypto.randomUUID();
  const [_,created]=await db.batch([
   db.prepare('DELETE FROM runs WHERE ticket IN (SELECT ticket FROM runs WHERE started<? LIMIT 100)').bind(expiry),
   db.prepare('INSERT INTO runs(ticket,player,started) SELECT ?,?,? WHERE (SELECT count(*) FROM runs WHERE player=? AND started>?)<15').bind(await hash(token),player,now,player,now-60000)
  ]);
  if(!created.meta.changes)return reply({error:'busy'},429);
  return reply({token})
 }
 const {mode,wave,events,token}=payload;
 if(payload.action!=='submit'||typeof token!=='string'||token.length!==36||![7,10,14].includes(mode)||typeof payload.name!=='string')return bad();
 const name=payload.name.trim().normalize('NFC').replace(/ +/g,' ');
 if(!/^[A-Za-z0-9ก-ฮเ-ไ๐-๙][A-Za-z0-9ก-ฺเ-๎๐-๙ _.-]{0,19}$/u.test(name))return reply({error:'name'},400);
 const ticket=await hash(token);
 const run=await db.prepare('SELECT started,checkpoint FROM runs WHERE ticket=? AND player=? AND started>?').bind(ticket,player,expiry).first();
 if(!run)return reply({error:'expired'},403);
 const proof=verify(events,wave);
 if(!proof||proof.score!==payload.score||proof.chars>Math.max(60,(now-run.started+3500)*.032))return bad();
 const value=proof.score;
 const [saved,,best,ranking]=await db.batch([
  db.prepare('INSERT INTO scores(player,mode,name,score,wave,updated) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM runs WHERE ticket=? AND player=? AND checkpoint<?) ON CONFLICT(player,mode) DO UPDATE SET name=excluded.name,score=excluded.score,wave=excluded.wave,updated=excluded.updated WHERE excluded.score>scores.score OR (excluded.score=scores.score AND excluded.wave>scores.wave)').bind(player,mode,name,value,wave,now,ticket,player,value),
  db.prepare('UPDATE runs SET checkpoint=? WHERE ticket=? AND player=? AND checkpoint<?').bind(value,ticket,player,value),
  db.prepare('SELECT name,score,wave FROM scores WHERE player=? AND mode=?').bind(player,mode),
  db.prepare('SELECT place FROM (SELECT player,row_number() OVER (ORDER BY score DESC,wave DESC,updated ASC,player ASC) AS place FROM scores WHERE mode=?) WHERE player=?').bind(mode,player)
 ]);
 if(!best.results.length)return bad();
 return reply({saved:saved.meta.changes===1,best:best.results[0],rank:ranking.results[0].place})
}
