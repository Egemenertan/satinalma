/**
 * Supabase auth kilidi ve auth istek zaman aşımı.
 *
 * auth-js, oturum okuma/yenileme işlemlerini `navigator.locks` ile sekmeler
 * arası kilitler ve kilidi SÜRESİZ bekler (`acquireTimeout = -1`). Aynı
 * origin'de başka bir sekme kilidi tutarken donarsa (arka plandaki sekme
 * Chrome tarafından dondurulur, uyku moduna geçen bilgisayar, cevap vermeyen
 * yenileme isteği) yeni açılan her sekmede `getSession()` hiç dönmez ve
 * uygulama yükleme ekranında kalır.
 *
 * Bu kilit sekmeler arası kilidi en çok `CROSS_TAB_WAIT_MS` bekler; alamazsa
 * yalnız bu sekme içinde sıraya girerek devam eder. Böylece en kötü durumda
 * birkaç saniye gecikme olur, sonsuz bekleme olmaz.
 */

const CROSS_TAB_WAIT_MS = 5_000
/** Kilit bir kez takıldıysa bu süre boyunca tekrar uzun beklenmez. */
const DEGRADED_WINDOW_MS = 30_000
export const AUTH_REQUEST_TIMEOUT_MS = 15_000

class AuthLockAcquireTimeoutError extends Error {
  readonly isAcquireTimeout = true

  constructor(name: string) {
    super(`Auth kilidi alınamadı: ${name}`)
    this.name = 'AuthLockAcquireTimeoutError'
  }
}

let fallbackChain: Promise<unknown> = Promise.resolve()
let degradedUntil = 0

/** Sekmeler arası kilit alınamadığında bu sekme içindeki işlemleri sıraya koyar. */
function runInTab<R>(fn: () => Promise<R>): Promise<R> {
  const run = fallbackChain.then(fn, fn)
  fallbackChain = run.then(
    () => undefined,
    () => undefined
  )
  return run
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: string }).name === 'AbortError'
  )
}

export async function resilientAuthLock<R>(
  name: string,
  acquireTimeout: number,
  fn: () => Promise<R>
): Promise<R> {
  const locks =
    typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function'
      ? navigator.locks
      : null

  // Eski Safari vb.: LockManager yok.
  if (!locks) return runInTab(fn)

  if (acquireTimeout === 0) {
    return locks.request(name, { mode: 'exclusive', ifAvailable: true }, async (lock) => {
      if (!lock) throw new AuthLockAcquireTimeoutError(name)
      return fn()
    }) as Promise<R>
  }

  // Kilit az önce takıldıysa: boşsa al, değilse beklemeden sekme içinde devam et.
  if (acquireTimeout < 0 && Date.now() < degradedUntil) {
    let ran = false
    const result = (await locks.request(name, { mode: 'exclusive', ifAvailable: true }, async (lock) => {
      if (!lock) return undefined
      ran = true
      degradedUntil = 0
      return fn()
    })) as R
    return ran ? result : runInTab(fn)
  }

  const waitMs = acquireTimeout > 0 ? acquireTimeout : CROSS_TAB_WAIT_MS
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), waitMs)
  let acquired = false

  try {
    return (await locks.request(
      name,
      { mode: 'exclusive', signal: controller.signal },
      async () => {
        acquired = true
        clearTimeout(timer)
        return fn()
      }
    )) as R
  } catch (error) {
    if (acquired || !isAbortError(error)) throw error
    if (acquireTimeout > 0) throw new AuthLockAcquireTimeoutError(name)

    degradedUntil = Date.now() + DEGRADED_WINDOW_MS

    console.warn(
      `[auth] "${name}" kilidi ${waitMs} ms içinde alınamadı (başka sekme takılı olabilir); kilitsiz devam ediliyor.`
    )
    return runInTab(fn)
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Auth isteklerine (token yenileme, kullanıcı okuma) zaman aşımı ekler.
 * Cevapsız bir yenileme isteği kilidi tutarak tüm uygulamayı kilitlemesin.
 * Veri / storage istekleri etkilenmez.
 */
export function createTimeoutFetch(timeoutMs = AUTH_REQUEST_TIMEOUT_MS): typeof fetch {
  return (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!url.includes('/auth/v1/') || init?.signal) {
      return fetch(input, init)
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    return fetch(input, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer))
  }
}
