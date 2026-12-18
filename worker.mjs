import html from "./index.html";
import { handle } from "./leaderboard.mjs";
export default {
 async fetch(request,env){
  const route=new URL(request.url).pathname;
  if(route==='/api/ranking'){
   try{return await handle(request,env.DB)}catch{return Response.json({error:'unavailable'},{status:503})}
  }
  if(route!=='/' && route!=='/index.html')return new Response('Not found',{status:404});
  return new Response(request.method==='HEAD'?null:html,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-cache','referrer-policy':'no-referrer','x-content-type-options':'nosniff'}})
 }
}
