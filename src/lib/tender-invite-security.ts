import 'server-only'
import crypto from 'crypto'
import type { NextRequest } from 'next/server'

export const INVITE_MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024 // 15 MB
export const INVITE_MAX_FILES = 5

const ALLOWED_EXTENSIONS = new Set([
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'csv',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'zip',
  'rar',
])

export function generateInviteToken(): string {
  return crypto.randomBytes(32).toString('base64url')
}

export function hashInviteToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex')
}

export function generateNumericPin(length = 6): string {
  const min = Math.pow(10, length - 1)
  const max = Math.pow(10, length) - 1
  return String(crypto.randomInt(min, max + 1))
}

export function hashPin(pin: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex')
  const hash = crypto
    .createHash('sha256')
    .update(`${actualSalt}:${pin.trim()}`)
    .digest('hex')
  return { salt: actualSalt, hash }
}

export function verifyPin(pin: string, salt: string | null, expectedHash: string | null): boolean {
  if (!salt || !expectedHash) return false
  const { hash } = hashPin(pin, salt)
  const a = Buffer.from(hash, 'hex')
  const b = Buffer.from(expectedHash, 'hex')
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for')
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim()
    if (first) return first.slice(0, 64)
  }
  const realIp = req.headers.get('x-real-ip')
  if (realIp) return realIp.trim().slice(0, 64)
  return 'unknown'
}

export function sanitizeUploadFilename(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 120)
}

export function validateSupplierFile(file: File): string | null {
  if (!file || typeof file.name !== 'string') {
    return 'Geçersiz dosya'
  }
  if (file.size <= 0) {
    return `${file.name} boş bir dosya`
  }
  if (file.size > INVITE_MAX_FILE_SIZE_BYTES) {
    return `${file.name} çok büyük (maksimum 15 MB)`
  }
  const ext = file.name.split('.').pop()?.toLowerCase() || ''
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return `${file.name} desteklenmeyen dosya türü (.${ext})`
  }
  return null
}

// Basit bellek içi sliding-window rate limiter (PIN brute-force & spam koruması)
type Bucket = { count: number; resetAt: number }
const rateBuckets = new Map<string, Bucket>()

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now()
  const existing = rateBuckets.get(key)

  // Bellek temizliği (basit koruma)
  if (rateBuckets.size > 5000) {
    for (const [k, v] of rateBuckets.entries()) {
      if (v.resetAt <= now) rateBuckets.delete(k)
    }
  }

  if (!existing || existing.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs })
    return { allowed: true, retryAfterSec: 0 }
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    }
  }

  existing.count += 1
  return { allowed: true, retryAfterSec: 0 }
}
