import { CheckCircle2, Laptop, Loader2, Server, Wifi } from 'lucide-react'
import { useState } from 'react'
import { Logo } from '../components/Layout'
import { Button, Field, Input } from '../components/ui'
import { normalizeServer, probeServer, server } from '../lib/api'

/** First screen of the mobile app: tell it where your LIFE OS server is. */
export default function ServerSetup({ onDone }: { onDone: () => void }) {
  const [url, setUrl] = useState(server.url || '')
  const [state, setState] = useState<'idle' | 'checking' | 'ok' | 'error'>('idle')
  const [error, setError] = useState('')

  const connect = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!url.trim()) return
    setState('checking')
    const r = await probeServer(url)
    if (r.ok) {
      server.set(url)
      setState('ok')
      setTimeout(onDone, 500)
    } else {
      setState('error')
      setError(r.error ?? 'Could not connect.')
    }
  }

  return (
    <div className="flex min-h-full items-center justify-center p-6" style={{ paddingTop: 'max(1.5rem, env(safe-area-inset-top))' }}>
      <form onSubmit={connect} className="w-full max-w-sm">
        <Logo />
        <h1 className="mt-8 font-display text-2xl font-semibold">Connect to your LIFE OS</h1>
        <p className="mt-1 text-sm text-muted">Enter the address of your LIFE OS server. Your data stays on your server; this app is a window into it.</p>
        <Field label="Server address" className="mt-6">
          <div className="relative">
            <Server className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <Input value={url} onChange={(e) => { setUrl(e.target.value); setState('idle') }} placeholder="192.168.0.105:8000 or lifeos.example.com"
              className="h-11 pl-8" autoCapitalize="off" autoCorrect="off" inputMode="url" autoFocus />
          </div>
        </Field>
        {url && <div className="mt-1.5 text-[11px] text-faint">Will connect to {normalizeServer(url)}</div>}
        {state === 'error' && <div className="mt-3 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</div>}
        <Button variant="primary" type="submit" className="mt-4 h-11 w-full" disabled={!url.trim() || state === 'checking'}>
          {state === 'checking' ? <><Loader2 className="h-4 w-4 animate-spin" />Checking…</> : state === 'ok' ? <><CheckCircle2 className="h-4 w-4" />Connected</> : 'Connect'}
        </Button>
        <div className="mt-8 space-y-3 text-sm">
          <div className="flex gap-3 rounded-xl border border-line/60 bg-surface/60 p-3">
            <Laptop className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <div><b>LIFE OS on your PC:</b> <span className="text-muted">start it with <code>LIFE-OS.bat</code>, then copy the phone address it shows (or scan the QR in Settings → Connect your phone). Phone and PC must be on the same Wi-Fi.</span></div>
          </div>
          <div className="flex gap-3 rounded-xl border border-line/60 bg-surface/60 p-3">
            <Wifi className="mt-0.5 h-4 w-4 shrink-0 text-violet" />
            <div><b>LIFE OS online:</b> <span className="text-muted">enter your site address, e.g. <code>lifeos-xxxx.onrender.com</code>. Works anywhere.</span></div>
          </div>
        </div>
      </form>
    </div>
  )
}
