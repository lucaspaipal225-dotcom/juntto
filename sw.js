// recebe o toque do carteiro mesmo com o Juntto fechado
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>e.waitUntil((async()=>{
 const abas=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 if(abas.some(c=>c.visibilityState==='visible'&&!c.url.includes('painel')))return;
 await self.registration.showNotification('Juntto',{body:'Você tem mensagem nova',icon:'icone-192.png',tag:'mensagem',renotify:true,vibrate:[200,100,200]});
})()));
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{
 const abas=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 const c=abas.find(c=>c.url.startsWith(self.registration.scope)&&!c.url.includes('painel'));
 return c?c.focus():self.clients.openWindow(self.registration.scope);
})())});
