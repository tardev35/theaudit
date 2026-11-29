import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// After a deploy the hashed chunks change; a tab opened before the deploy then fails to lazy-load a page (blank screen).
// Vite reports that as vite:preloadError — reload once (guarded per URL so a real outage cannot loop).
window.addEventListener('vite:preloadError', (event) => {
  const key = `reloaded:${window.location.pathname}`
  if (sessionStorage.getItem(key)) return // second failure in a row: let the error boundary show it
  event.preventDefault()
  sessionStorage.setItem(key, String(Date.now()))
  window.location.reload()
})
for (const k of Object.keys(sessionStorage)) if (k.startsWith('reloaded:') && Date.now() - Number(sessionStorage.getItem(k)) > 60000) sessionStorage.removeItem(k)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
