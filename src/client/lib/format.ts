export function formatRupiah(amount: number): string {
  const n = Number.isFinite(amount) ? Math.round(amount) : 0
  return `Rp${n.toLocaleString('id-ID')}`
}

export function formatDateID(isoDate: string): string {
  if (!isoDate) return '-'
  const parts = isoDate.slice(0, 10).split('-')
  if (parts.length !== 3) return isoDate
  const year = Number(parts[0])
  const month = Number(parts[1]) - 1
  const day = Number(parts[2])
  const date = new Date(Date.UTC(year, month, day))
  if (Number.isNaN(date.getTime())) return isoDate
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date)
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
