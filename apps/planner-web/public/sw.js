// Vite injects only static build assets, never redirects, APIs or user data.
const shell=['/','/logo-light.webp','/favicon.png','/manifest.webmanifest','/icons/192.png','/icons/512.png',/*assets*/];
const version='planner-shell-/*version*/';
self.addEventListener('install',event=>event.waitUntil(caches.open(version).then(cache=>cache.addAll(shell))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith('planner-shell-')&&name!==version)await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==self.location.origin||url.search||!shell.includes(url.pathname))return;
  event.respondWith(caches.open(version).then(async cache=>(await cache.match(url.pathname))||fetch(event.request)));
});
self.addEventListener('push',event=>event.waitUntil(self.registration.showNotification('StintView',{
  body:self.navigator.language.startsWith('de')?'Neue Nachricht im Postfach':'New message in your inbox',
  icon:'/icons/192.png',tag:'inbox'
})));
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(self.clients.openWindow('/#inbox'));
});
