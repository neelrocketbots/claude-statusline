// Pure helpers: no engine calls, so the tests read them directly.

/** "claude-fable-5-2" -> "Fable 5.2"; an alias or unknown id is shown as it is. */
export function modelName(id: string): string {
  const parts = id.replace(/\[.*\]$/, '').replace(/^claude-/, '').replace(/-\d{8}$/, '').split('-')
  const [family, ...version] = parts
  if (!family) return id
  const name = family.charAt(0).toUpperCase() + family.slice(1)

  return version.length ? `${name} ${version.join('.')}` : name
}

/** Muted sage at 0% through soft amber at 60% to soft red at 100%. */
export function grad(percent: number): string {
  const p = Math.max(0, Math.min(100, Math.round(percent)))
  const [r, g, b] =
    p <= 60
      ? [125 + (p * 80) / 60, 165 + (p * 10) / 60, 125 - (p * 30) / 60]
      : [205 + ((p - 60) * 10) / 40, 175 - ((p - 60) * 80) / 40, 95 - ((p - 60) * 10) / 40]
  const hex = (n: number) => Math.round(n).toString(16).padStart(2, '0')

  return `#${hex(r)}${hex(g)}${hex(b)}`
}

/** The filled and empty parts of a thin bar of `width` cells. */
export function bar(percent: number, width: number): { fill: string; track: string } {
  const n = Math.max(0, Math.min(width, Math.round((percent * width) / 100)))

  return { fill: '━'.repeat(n), track: '─'.repeat(width - n) }
}

/** Compact countdown: 47m / 3h / 5d, "now" once passed. */
export function countdown(ms: number): string {
  const secs = Math.floor(ms / 1000)
  if (secs <= 0) return 'now'
  if (secs < 5400) return `${Math.ceil(secs / 60)}m`
  if (secs < 172800) return `${Math.ceil(secs / 3600)}h`

  return `${Math.ceil(secs / 86400)}d`
}

export function barWidth(columns: number): number {
  return columns >= 110 ? 10 : columns >= 80 ? 7 : 5
}

/** A worktree's name, else the path with ~ for home, shortened past 30 cells. */
export function showPath(cwd: string, home: string | undefined): string {
  const worktree = /\/\.worktrees\/([^/]+)/.exec(cwd)
  if (worktree?.[1]) return worktree[1]
  const short = home && cwd.startsWith(home) ? `~${cwd.slice(home.length)}` : cwd
  if (short.length <= 30) return short

  return `.../${cwd.split('/').slice(-2).join('/')}`
}

export function limitLabel(kind: string): string {
  if (kind === 'five_hour') return '5h'
  if (kind === 'seven_day') return '7d'
  if (kind === 'spend_limit') return '$'
  if (kind.includes('fable')) return 'fbl'
  if (kind.includes('opus')) return 'op'

  return kind.slice(0, 4)
}

/** "$4.20" under ten dollars, "$42" from there. */
export function usd(value: number): string {
  return value < 10 ? `$${value.toFixed(2)}` : `$${value.toFixed(0)}`
}

/** One block per day from its level: 0 is nothing spent, 1 to 8 the height. */
export function spark(levels: readonly number[]): string {
  return levels.map(l => (l >= 1 && l <= 8 ? '▁▂▃▄▅▆▇█'.charAt(l - 1) : '_')).join('')
}

/** Reads what scripts/extras.sh prints; null for anything else. */
export function parseExtras(stdout: string): {
  fable: number | null
  apiMode: boolean
  acct: string
  spend: { today: number; week: number; levels: number[] } | null
} | null {
  try {
    const v = JSON.parse(stdout) as Record<string, unknown>
    const s = v.spend as Record<string, unknown> | null
    const spend =
      s && typeof s.today === 'number' && typeof s.week === 'number' && Array.isArray(s.levels)
        ? { today: s.today, week: s.week, levels: s.levels.map(Number) }
        : null

    return {
      fable: typeof v.fable === 'number' ? v.fable : null,
      apiMode: v.apiMode === true,
      acct: typeof v.acct === 'string' ? v.acct : '',
      spend,
    }
  } catch {
    return null
  }
}

/** Reads `git status --porcelain=v2 --branch`. */
export function parseGit(stdout: string): { branch: string; isDirty: boolean; ahead: number; behind: number } | null {
  let branch = ''
  let ahead = 0
  let behind = 0
  let isDirty = false
  for (const line of stdout.split('\n')) {
    if (line.startsWith('# branch.head ')) branch = line.slice(14).trim()
    else if (line.startsWith('# branch.ab ')) {
      const m = /\+(\d+) -(\d+)/.exec(line)
      ahead = Number(m?.[1] ?? 0)
      behind = Number(m?.[2] ?? 0)
    } else if (line && !line.startsWith('#')) isDirty = true
  }

  return branch ? { branch, isDirty, ahead, behind } : null
}
