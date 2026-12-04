'use client'

import { createClient } from '@/lib/supabase/client'
import { clearCurrentProfileCache } from '@/lib/auth/current-profile'

const LOGOUT_TIMEOUT_MS = 2500

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('logout-timeout')), ms)
    promise.then(
      (value) => {
        window.clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        window.clearTimeout(timer)
        reject(error)
      }
    )
  })
}

/** Supabase oturum çerezlerini (`sb-<ref>-auth-token` ve parçaları) siler. */
function purgeAuthCookies() {
  if (typeof document === 'undefined') return
  for (const part of document.cookie.split(';')) {
    const name = part.split('=')[0]?.trim()
    if (!name || !name.startsWith('sb-') || !name.includes('-auth-token')) continue
    document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax`
  }
}

/**
 * JWT / refresh bozulunca `signOut({ scope: 'global' })` takılı kalabiliyor.
 * Önce sunucuya dener, olmazsa yereli temizler ve her durumda login'e gider.
 */
export async function signOutAndRedirect(redirectTo = '/auth/login') {
  clearCurrentProfileCache()
  const supabase = createClient()

  try {
    await withTimeout(supabase.auth.signOut({ scope: 'global' }), LOGOUT_TIMEOUT_MS)
  } catch {
    try {
      await withTimeout(supabase.auth.signOut({ scope: 'local' }), LOGOUT_TIMEOUT_MS)
    } catch {
      // Yerel temizlik de düşerse yine login'e git.
    }
  }

  purgeAuthCookies()
  window.location.assign(redirectTo)
}

/**
 * Geçerli oturum bulunamadığında (yenileme reddedildi, token bozuk) yereldeki
 * oturum çerezlerini temizleyip login'e gider. Temizlemeden gidersek login
 * sayfası çerezdeki eski oturumu görüp dashboard'a geri yolluyor ve iki sayfa
 * arasında sonsuz yükleme döngüsü oluşuyordu.
 */
export async function clearLocalSessionAndRedirect(redirectTo = '/auth/login') {
  clearCurrentProfileCache()
  try {
    await withTimeout(createClient().auth.signOut({ scope: 'local' }), LOGOUT_TIMEOUT_MS)
  } catch {
    // Kilit/ağ takılırsa signOut bitmeyebilir; çerezleri elle sil.
  }
  purgeAuthCookies()
  window.location.replace(redirectTo)
}
