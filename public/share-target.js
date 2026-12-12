/*
 * Törnclip: Teilen aus der Galerie (Web Share Target).
 * Wird vom generierten Service Worker per importScripts geladen.
 * Geteilte Dateien landen im Cache "toernclip-share" (Eingangskorb) und bleiben dort,
 * bis sie in der App entfernt werden oder „Neuer Tag“ gedrückt wird.
 */
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'POST') return;
  const url = new URL(req.url);
  if (!url.pathname.endsWith('/share-target')) return;
  event.respondWith(
    (async () => {
      const stamp = Date.now();
      try {
        const form = await req.formData();
        const files = form.getAll('media').filter((f) => typeof f === 'object' && 'name' in f);
        const cache = await caches.open('toernclip-share');
        let i = 0;
        for (const f of files) {
          const key = new URL(`__share/${stamp}-${String(i++).padStart(3, '0')}`, self.registration.scope).href;
          await cache.put(
            key,
            new Response(f, {
              headers: {
                'content-type': f.type || 'application/octet-stream',
                'x-file-name': encodeURIComponent(f.name || 'datei'),
                'x-last-modified': String(f.lastModified || stamp),
              },
            }),
          );
        }
        return Response.redirect(new URL(`./?share=${stamp}&n=${files.length}`, self.registration.scope).href, 303);
      } catch (err) {
        return Response.redirect(new URL('./?share=error', self.registration.scope).href, 303);
      }
    })(),
  );
});
