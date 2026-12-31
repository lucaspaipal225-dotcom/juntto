// recebe o toque do carteiro mesmo com o Juntto fechado
const CARTEIRO='https://juntto-aviso.lucas-paipal-225.workers.dev';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>e.waitUntil((async()=>{
 const abas=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 if(abas.some(c=>c.visibilityState==='visible'&&!c.url.includes('painel')))return;
 let ligacao=false;
 try{const i=await self.registration.pushManager.getSubscription();
  ligacao=(await (await fetch(CARTEIRO+'/tipo',{method:'POST',body:JSON.stringify({endpoint:i.endpoint})})).json()).ligacao===true}catch(x){}
 await self.registration.showNotification('Juntto',ligacao
  ?{body:'📞 Estão te ligando. Toque para atender.',icon:'icone-192.png',tag:'ligacao',renotify:true,requireInteraction:true,vibrate:[800,400,800,400,800,400,800]}
  :{body:'Você tem mensagem nova',icon:'icone-192.png',tag:'mensagem',renotify:true,vibrate:[200,100,200]});
})()));
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{
 const abas=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 const c=abas.find(c=>c.url.startsWith(self.registration.scope)&&!c.url.includes('painel'));
 return c?c.focus():self.clients.openWindow(self.registration.scope);
})())});
