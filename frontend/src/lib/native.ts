// Native (Capacitor) and PWA integration. All functions are safe no-ops on the plain web.
import { isNative } from './api'

export async function initNative(navigateBack: () => boolean) {
  if (!isNative) return
  const [{ App }, { StatusBar, Style }, { Keyboard }] = await Promise.all([
    import('@capacitor/app'), import('@capacitor/status-bar'), import('@capacitor/keyboard'),
  ])
  try {
    const dark = document.documentElement.classList.contains('dark')
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light })
    await StatusBar.setBackgroundColor({ color: dark ? '#0a0f1e' : '#f4f6fb' })
  } catch { /* iOS / unsupported */ }
  try { await Keyboard.setAccessoryBarVisible({ isVisible: false }) } catch { /* Android */ }
  // Android hardware back button: go back in the app, exit from the home screen
  try { await App.addListener('backButton', () => { if (!navigateBack()) App.exitApp() }) } catch { /* plugin unavailable */ }
}

export async function updateStatusBar(dark: boolean) {
  if (!isNative) return
  const { StatusBar, Style } = await import('@capacitor/status-bar')
  try {
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light })
    await StatusBar.setBackgroundColor({ color: dark ? '#0a0f1e' : '#f4f6fb' })
  } catch { /* ignore */ }
}

/** Show a system notification: native local notification in the app, Web Notification in browsers. */
export async function showSystemNotification(id: number, title: string, body: string) {
  if (isNative) {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    try {
      const perm = await LocalNotifications.checkPermissions()
      if (perm.display !== 'granted') return
      await LocalNotifications.schedule({ notifications: [{ id: id % 2147483647, title, body }] })
    } catch { /* ignore */ }
    return
  }
  if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, icon: '/icons/icon-192.png' })
}

export async function notificationPermission(): Promise<'granted' | 'denied' | 'default' | 'unsupported'> {
  if (isNative) {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    try { const p = await LocalNotifications.checkPermissions(); return p.display === 'granted' ? 'granted' : p.display === 'denied' ? 'denied' : 'default' } catch { return 'unsupported' }
  }
  return 'Notification' in window ? Notification.permission : 'unsupported'
}

export async function requestNotificationPermission() {
  if (isNative) {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    try { await LocalNotifications.requestPermissions() } catch { /* ignore */ }
    return
  }
  if ('Notification' in window) await Notification.requestPermission()
}

// ---- PWA install prompt ----
let deferred: any = null
const listeners = new Set<() => void>()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; listeners.forEach((l) => l()) })
  window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((l) => l()) })
}
export const pwa = {
  get canInstall() { return !!deferred },
  get isStandalone() { return isNative || matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true },
  get isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent) },
  async install() { if (!deferred) return false; deferred.prompt(); const r = await deferred.userChoice; deferred = null; listeners.forEach((l) => l()); return r.outcome === 'accepted' },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } },
}

export function registerServiceWorker() {
  if (isNative || !('serviceWorker' in navigator) || import.meta.env.DEV) return
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* ignore */ }) })
}
