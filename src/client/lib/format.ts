export function formatRupiah(amount: number): string {
  const n = Number.isFinite(amount) ? Math.round(amount) : 0
  return `Rp. ${n.toLocaleString('id-ID')}`
}

export function formatDateID(isoDate: string): string {
  if (!isoDate) return '-'
  const parts = isoDate.slice(0, 10).split('-')
  if (parts.length !== 3) return isoDate
  const [y, m, d] = parts
  if (!y || !m || !d) return isoDate
  return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y.slice(-2)}`
}

export function formatDateShortID(isoDate: string): string {
  return formatDateID(isoDate)
}

export function formatDateTimeID(isoStr: string): string {
  if (!isoStr) return '-'
  const d = new Date(isoStr)
  if (Number.isNaN(d.getTime())) return isoStr
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yy = String(d.getFullYear()).slice(-2)
  const hh = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  return `${dd}/${mm}/${yy} ${hh}:${min}`
}

export function formatTimeID(isoStr: string): string {
  if (!isoStr) return '-'
  const d = new Date(isoStr)
  if (Number.isNaN(d.getTime())) return '-'
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(d)
}

export function roleLabel(role?: string | null): string {
  if (role === 'master') return 'Master (Atasan)'
  return 'Administrator'
}

export function formatQtySummary(lines: Array<{ qty: number; satuan?: string | null }>): string {
  const map = new Map<string, number>()
  for (const l of lines) {
    const q = Math.max(0, Number(l.qty) || 0)
    if (q <= 0) continue
    const u = (l.satuan || 'pcs').trim() || 'pcs'
    map.set(u, (map.get(u) ?? 0) + q)
  }
  if (map.size === 0) return '0'
  return [...map.entries()].map(([u, total]) => `${total} ${u}`).join(', ')
}

export function todayISO(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function terbilangRupiah(nilai: number): string {
  const n = Math.floor(Math.abs(nilai))
  if (n === 0) return 'Nol rupiah'

  const satuan = [
    '',
    'satu',
    'dua',
    'tiga',
    'empat',
    'lima',
    'enam',
    'tujuh',
    'delapan',
    'sembilan',
    'sepuluh',
    'sebelas',
  ]

  function convert(x: number): string {
    if (x < 12) return satuan[x]
    if (x < 20) return `${convert(x - 10)} belas`
    if (x < 100) return `${convert(Math.floor(x / 10))} puluh${x % 10 ? ' ' + convert(x % 10) : ''}`
    if (x < 200) return `seratus${x % 100 ? ' ' + convert(x % 100) : ''}`
    if (x < 1000) return `${convert(Math.floor(x / 100))} ratus${x % 100 ? ' ' + convert(x % 100) : ''}`
    if (x < 2000) return `seribu${x % 1000 ? ' ' + convert(x % 1000) : ''}`
    if (x < 1_000_000) return `${convert(Math.floor(x / 1000))} ribu${x % 1000 ? ' ' + convert(x % 1000) : ''}`
    if (x < 1_000_000_000) return `${convert(Math.floor(x / 1_000_000))} juta${x % 1_000_000 ? ' ' + convert(x % 1_000_000) : ''}`
    return `${convert(Math.floor(x / 1_000_000_000))} miliar${x % 1_000_000_000 ? ' ' + convert(x % 1_000_000_000) : ''}`
  }

  const words = convert(n).trim()
  return words.charAt(0).toUpperCase() + words.slice(1) + ' rupiah'
}
