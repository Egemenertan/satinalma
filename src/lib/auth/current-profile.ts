'use client'

import useSWR, { mutate } from 'swr'
import { createClient } from '@/lib/supabase/client'
import type { UserRole } from '@/lib/types'
import { DEFAULT_ROLE } from './domain'
import { ensureProfile } from './profile'
import { ensureFreshSession, getSessionUser, isAuthExpiredError } from './session'

export const CURRENT_PROFILE_KEY = 'current_profile'

/** Profil yüklemesi bundan uzun sürerse hata ekranı gösterilir. */
export const PROFILE_LOAD_TIMEOUT_MS = 20_000

export class ProfileLoadTimeoutError extends Error {
  constructor() {
    super('Oturum bilgileri zamanında yüklenemedi')
    this.name = 'ProfileLoadTimeoutError'
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new ProfileLoadTimeoutError()), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

export type CurrentProfile = {
  userId: string
  email: string
  fullName: string
  role: UserRole
  siteId: string | string[] | null
  department: string | null
}

function displayNameFrom(profileName: string | null | undefined, email: string): string {
  if (profileName && profileName.trim()) return profileName
  if (!email) return 'Kullanıcı'
  const fromEmail = email.split('@')[0] || 'Kullanıcı'
  return fromEmail.charAt(0).toUpperCase() + fromEmail.slice(1)
}

async function loadCurrentProfile(): Promise<CurrentProfile | null> {
  const supabase = createClient()
  const user = await getSessionUser(supabase)
  if (!user) return null

  const readProfile = () =>
    supabase
      .from('profiles')
      .select('full_name, email, role, site_id, department')
      .eq('id', user.id)
      .maybeSingle()

  let { data: profile, error } = await readProfile()

  // İstemci saati geride kalınca token tarayıcıda geçerli, sunucuda süresi
  // dolmuş görünebilir. Bir kez zorla yenileyip tekrar dene.
  if (error && isAuthExpiredError(error)) {
    const refreshed = await ensureFreshSession(supabase, { force: true })
    if (!refreshed?.user) return null
    ;({ data: profile, error } = await readProfile())
  }

  if (error) {
    if (isAuthExpiredError(error)) return null
    throw error
  }

  let role: UserRole = (profile?.role as UserRole) || DEFAULT_ROLE
  if (!profile || profile.role === 'user') {
    role = await ensureProfile(
      supabase,
      user.id,
      user.email,
      user.user_metadata?.full_name
    )
  }

  const email = profile?.email || user.email || ''

  return {
    userId: user.id,
    email,
    fullName: displayNameFrom(profile?.full_name, email),
    role,
    siteId: profile?.site_id ?? null,
    department: profile?.department ?? null,
  }
}

/**
 * Giriş yapan kullanıcının profilini getirir.
 * - null: geçerli oturum yok (girişe gidilmeli)
 * - throw: geçici hata veya zaman aşımı (yeniden denenebilir)
 * Hiçbir durumda sonsuza kadar beklemez.
 */
export function fetchCurrentProfile(): Promise<CurrentProfile | null> {
  return withTimeout(loadCurrentProfile(), PROFILE_LOAD_TIMEOUT_MS)
}

export function useCurrentProfile() {
  return useSWR(CURRENT_PROFILE_KEY, fetchCurrentProfile, {
    revalidateOnFocus: false,
    revalidateOnReconnect: true,
    dedupingInterval: 60_000,
    errorRetryCount: 2,
  })
}

export function clearCurrentProfileCache() {
  void mutate(CURRENT_PROFILE_KEY, undefined, { revalidate: false })
}
