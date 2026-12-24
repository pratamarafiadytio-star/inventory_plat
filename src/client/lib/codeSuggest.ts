export function normalizeCodeKey(code: string): string {
  return (code || '').trim().toUpperCase()
}

export function suggestNextCode(
  existingCodes: string[],
  rawInput: string,
  defaultPrefix: string,
  minPad = 3,
): string {
  const taken = new Set(existingCodes.map(normalizeCodeKey).filter(Boolean))
  const cleanInput = normalizeCodeKey(rawInput)

  let prefix = normalizeCodeKey(defaultPrefix)
  let padWidth = minPad
  let startFrom = 1

  if (cleanInput) {
    const match = cleanInput.match(/^(.*?)(\d+)$/)
    if (match) {
      if (!taken.has(cleanInput)) {
        return cleanInput
      }
      prefix = match[1] || prefix
      padWidth = Math.max(match[2].length, minPad)
      startFrom = Number(match[2]) + 1
    } else {
      prefix = cleanInput.endsWith('-') ? cleanInput : `${cleanInput}-`
      padWidth = minPad
      startFrom = 1
    }
  }

  let maxMatchingNum = 0
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const matcher = new RegExp(`^${escaped}(\\d+)$`)
  for (const code of taken) {
    const m = code.match(matcher)
    if (m) {
      const n = Number(m[1])
      if (Number.isFinite(n) && n > maxMatchingNum) {
        maxMatchingNum = n
      }
      if (m[1].length > padWidth) {
        padWidth = m[1].length
      }
    }
  }

  let candidateNum = Math.max(startFrom, maxMatchingNum + 1)
  if (!Number.isFinite(candidateNum) || candidateNum < 1) candidateNum = 1

  let candidate = `${prefix}${String(candidateNum).padStart(padWidth, '0')}`
  let guard = 0
  while (taken.has(candidate) && guard < 10000) {
    candidateNum += 1
    candidate = `${prefix}${String(candidateNum).padStart(padWidth, '0')}`
    guard += 1
  }
  return candidate
}
