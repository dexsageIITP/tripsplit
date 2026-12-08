import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'

function tripsplitPwa(): Plugin {
  return {
    name: 'tripsplit-pwa',
    apply: 'build',
    generateBundle(_options, bundle) {
      const entry = Object.values(bundle).find((item) => item.type === 'chunk' && item.isEntry)
      const cssFiles = entry ? [...(entry.viteMetadata?.importedCss ?? [])] : []
      const shellFiles = [
        '/index.html',
        '/manifest.webmanifest',
        '/icons/tripsplit-192.png',
        '/icons/tripsplit-512.png',
        ...(entry ? [`/${entry.fileName}`] : []),
        ...cssFiles.map((file) => `/${file}`),
      ]
      const revision = createHash('sha256')
        .update(shellFiles.map((path) => {
          const item = bundle[path.slice(1)]
          if (!item) {
            try {
              return readFileSync(new URL(`./public${path}`, import.meta.url)).toString('base64')
            } catch {
              return path
            }
          }
          if (item.type === 'chunk') return item.code
          const source = item.source
          return typeof source === 'string' ? source : Buffer.from(source).toString('base64')
        }).join('\0'))
        .digest('hex')
        .slice(0, 12)
      const serviceWorker = `
const CACHE_PREFIX = 'tripsplit-shell-'
const CACHE_NAME = CACHE_PREFIX + '${revision}'
const APP_SHELL = ${JSON.stringify(shellFiles)}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME)
    await cache.addAll(APP_SHELL)
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request)
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME)
          await cache.put('/index.html', response.clone())
        }
        return response
      } catch {
        return await caches.match('/index.html') || await caches.match('/') || Response.error()
      }
    })())
    return
  }

  if (!url.pathname.startsWith('/assets/')) return
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME)
    const cached = await cache.match(request)
    if (cached) return cached
    const response = await fetch(request)
    if (response.ok && response.type === 'basic') await cache.put(request, response.clone())
    return response
  })())
})
`
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: serviceWorker })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tripsplitPwa()],
})
