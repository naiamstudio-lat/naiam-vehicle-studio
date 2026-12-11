/** Development only: page errors go to the dev server's terminal (see vite.config.ts). */
const send = (kind: string, message: string, stack?: string, where?: string): void => {
  import.meta.hot?.send('vehicle-generator:error', { kind, message, stack, where })
}

if (import.meta.env.DEV) {
  addEventListener('error', (e) => {
    send('error', e.message, (e.error as Error | undefined)?.stack, e.filename ? `${e.filename.replace(location.origin, '')}:${e.lineno}` : undefined)
  })
  addEventListener('unhandledrejection', (e) => {
    const reason = e.reason as Error | string
    send('rejection', reason instanceof Error ? reason.message : String(reason), reason instanceof Error ? reason.stack : undefined)
  })
}
