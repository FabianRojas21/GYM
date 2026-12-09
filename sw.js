const BUILD_ID=self.location&&self.location.href
  ? new URL(self.location.href).searchParams.get('v')||'__BUILD_ID__'
  : '__BUILD_ID__';
const CACHE='sobrecarga-'+BUILD_ID;
const ASSETS=['./','./index.html','./index.html?v=__BUILD_ID__','./styles.css?v=__BUILD_ID__','./app.js?v=__BUILD_ID__','./catalog.js?v=__BUILD_ID__','./engine.js?v=__BUILD_ID__','./backup.js?v=__BUILD_ID__','./store.js?v=__BUILD_ID__','./demo.js?v=__BUILD_ID__','./history.js?v=__BUILD_ID__','./profile.js?v=__BUILD_ID__','./settings.js?v=__BUILD_ID__','./library.js?v=__BUILD_ID__','./routine-views.js?v=__BUILD_ID__','./exercise-list.js?v=__BUILD_ID__','./csv.js?v=__BUILD_ID__','./firebase-config.js?v=__BUILD_ID__','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png','./icon-maskable-512.png'];
function cacheResponse(request,response){
  let copy;
  try{
    copy=response.clone();
  }catch(error){
    console.warn('No se pudo clonar una respuesta para la caché offline',error);
    return Promise.resolve();
  }
  return caches.open(CACHE).then(cache=>cache.put(request,copy)).catch(error=>{
    console.warn('No se pudo guardar una respuesta en la caché offline',error);
  });
}
self.addEventListener('install',event=>event.waitUntil((async()=>{const cache=await caches.open(CACHE);await Promise.all(ASSETS.map(async asset=>{try{await cache.add(new Request(asset,{cache:'reload'}));}catch(error){console.warn('Recurso offline omitido:',asset);} }));await self.skipWaiting();})()));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET') return;
  const requestUrl=new URL(event.request.url);
  if(requestUrl.origin===self.location.origin && (event.request.mode==='navigate' || ['app.js','demo.js','history.js','profile.js','settings.js','library.js','routine-views.js','exercise-list.js','csv.js','styles.css','sw.js','index.html'].some(name=>requestUrl.pathname.endsWith(name)))){
    event.respondWith(fetch(event.request).then(response=>{if(response.ok)event.waitUntil(cacheResponse(event.request,response));return response;}).catch(()=>caches.match(event.request).then(cached=>cached||caches.match('./index.html'))));
    return;
  }
  event.respondWith(caches.match(event.request).then(cached=>cached||fetch(event.request).then(response=>{if(response.ok && requestUrl.origin===self.location.origin)event.waitUntil(cacheResponse(event.request,response));return response;})));
});
self.addEventListener('message',event=>{if(event.data&&event.data.type==='SKIP_WAITING')self.skipWaiting();});
