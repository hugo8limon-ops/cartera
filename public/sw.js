// Las primeras versiones usaban este archivo para abrir sin conexión y podía bloquear el arranque.
// Ahora solo se retira a sí mismo de los móviles que lo tengan. No toca las inversiones guardadas.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  await caches.delete('inversiones-1');
  const pages = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  await self.registration.unregister();
  for (const p of pages) p.navigate(p.url).catch(() => {});
})()));
