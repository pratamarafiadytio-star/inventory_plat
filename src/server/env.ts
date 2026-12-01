export interface Bindings {
  SUPABASE_URL: string
  SUPABASE_SERVICE_ROLE_KEY: string
  JWT_SECRET: string
  ASSETS: Fetcher
  MEDIA_BUCKET?: R2Bucket
}

export interface AuthUser {
  sub: string
  email: string
  name: string
  role: string
  exp?: number
}

export function isSupabaseConfigured(env: Bindings): boolean {
  const url = (env.SUPABASE_URL || '').trim()
  const key = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  if (!url || !key) return false
  if (url.includes('your-project-id.supabase.co')) return false
  if (key.includes('your-supabase-service-role-key')) return false
  return url.startsWith('http://') || url.startsWith('https://')
}
