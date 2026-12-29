import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import 'bootstrap/dist/css/bootstrap.min.css'
import '@fontsource/inter/400.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/space-grotesk/600.css'
import '@fontsource/space-grotesk/700.css'
import './theme.css'
import './dark.css'
import App from './AppRouter.jsx'
import { installErrorReporting } from './errorReport.js'
import { installTheme } from './ui/themeMode.js'

// Lets the POS open without internet (built app only; the dev server does not use it).
if ('serviceWorker' in navigator && import.meta.env.PROD && !window.AioDb) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}

// OB2: errors on this screen are written to the server log.
installErrorReporting()
installTheme()

// No "await" at this level: the build then cuts the screens into other files, and Bootstrap is read after our own styles.
const show = (page) => createRoot(document.getElementById('root')).render(<StrictMode>{page}</StrictMode>)

// Only the offline Android app has AioDb: there the phone itself answers the pages, without a server (src/phone).
if (window.AioDb) {
  Promise.all([import('./phone/install.js'), import('./phone/PhoneGate.jsx')]).then(([{ installPhone }, { default: PhoneGate }]) => {
    installPhone()
    show(<PhoneGate><App /></PhoneGate>)
  })
} else show(<App />)
