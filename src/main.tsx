import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

console.log('[app] main.tsx bootstrap start')

// Global error hooks to surface early failures (including storage access issues)
if (typeof window !== 'undefined') {
  window.addEventListener('error', (evt) => {
    console.error('[global-error]', evt.message, evt.error)
  })
  window.addEventListener('unhandledrejection', (evt) => {
    console.error('[unhandled-rejection]', evt.reason)
  })
}

// Ensure global is defined for libraries expecting Node-style globals (e.g., sockjs-client)
if (typeof globalThis !== 'undefined' && (globalThis as any).global === undefined) {
  (globalThis as any).global = globalThis
}

// Provide a safe in-memory storage fallback when localStorage/sessionStorage are blocked
const ensureStorage = () => {
  if (typeof window === 'undefined') return

  const createMemoryStorage = () => {
    const store: Record<string, string> = {}
    return {
      getItem: (key: string) => (key in store ? store[key] : null),
      setItem: (key: string, value: string) => {
        store[key] = String(value)
      },
      removeItem: (key: string) => {
        delete store[key]
      },
      clear: () => {
        Object.keys(store).forEach((k) => delete store[k])
      },
      key: (index: number) => Object.keys(store)[index] ?? null,
      get length() {
        return Object.keys(store).length
      },
    }
  }

  try {
    const testKey = '__storage_test__'
    console.log('[storage-check] probing storage availability')
    window.localStorage.setItem(testKey, '1')
    window.localStorage.removeItem(testKey)
    window.sessionStorage.setItem(testKey, '1')
    window.sessionStorage.removeItem(testKey)
    console.log('[storage-check] storage OK')
  } catch (err) {
    const memoryLocal = createMemoryStorage()
    const memorySession = createMemoryStorage()
    Object.defineProperty(window, 'localStorage', { value: memoryLocal, configurable: true })
    Object.defineProperty(window, 'sessionStorage', { value: memorySession, configurable: true })
    console.error('[storage-check] storage blocked, using in-memory fallback', err)
  }
}

ensureStorage()

const renderApp = async () => {
  const { default: App } = await import('./App')
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

renderApp()
