import { defineConfig, type Plugin } from 'vite'

// `aws amplifygen3 local run` and every deploy set these two. Both are safe to
// ship: the key only lets a visitor ask, and the database rules decide.
const backendUrl = process.env.AMPLIFY_BACKEND_URL ?? ''
const backendKey = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? ''

const pages: Record<string, string> = { '/example': '/example.html', '/example-code': '/example-code.html', '/r': '/r.html' }

/** The same short links as the `routes` in amplify.jsonc, for local use. */
function shortLinks(): Plugin {
  const rewrite = (request: { url?: string }, _response: unknown, next: () => void) => {
    const [path = '', query] = (request.url ?? '').split('?')
    const page = pages[path]
    if (page) request.url = query ? `${page}?${query}` : page
    next()
  }
  return {
    name: 'short-links',
    configureServer: (server) => void server.middlewares.use(rewrite),
    configurePreviewServer: (server) => void server.middlewares.use(rewrite),
  }
}

/**
 * Pasted text is only ever shown as text. This is the second lock: even if some
 * of it did reach the page as code, the browser would refuse to run or send it.
 *
 * Only the first page may also ask GitHub and GitLab, for the pull request behind a link.
 */
function contentPolicy(): Plugin {
  const allow = (more: string) => [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "font-src 'self'",
    "img-src 'self'",
    ["connect-src 'self'", backendUrl && new URL(backendUrl).origin, more].filter(Boolean).join(' '),
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')
  return {
    name: 'content-policy',
    apply: 'build',
    transformIndexHtml: (_, { path }) => [{
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: allow(path === '/index.html' ? 'https://api.github.com https://gitlab.com' : '') },
      injectTo: 'head-prepend',
    }],
  }
}

export default defineConfig({
  appType: 'mpa',
  define: {
    'import.meta.env.AMPLIFY_BACKEND_URL': JSON.stringify(backendUrl),
    'import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY': JSON.stringify(backendKey),
  },
  plugins: [shortLinks(), contentPolicy()],
  // The browser tests look for the finished build here. Without this, some computers only answer at ::1.
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  build: {
    target: 'es2022',
    rolldownOptions: { input: ['index.html', 'example.html', 'example-code.html', 'r.html'] },
  },
})
