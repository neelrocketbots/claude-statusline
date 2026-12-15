import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Extras, Git, Model, Usage } from '../types'
import {
  bar,
  barWidth,
  countdown,
  grad,
  limitLabel,
  modelName,
  parseExtras,
  parseGit,
  showPath,
  spark,
  usd,
} from './format'

const NO_USAGE: Usage = { contextPercent: null, limits: [], costUsd: null, cache: null }

const cwdAtom = atom({ plugin: 'statusline', key: 'cwd' } as const, '')
const gitAtom = atom({ plugin: 'statusline', key: 'git' } as const, null as Git | null)
const modelAtom = atom({ plugin: 'statusline', key: 'model' } as const, null as Model | null)
const usageAtom = atom({ plugin: 'statusline', key: 'usage' } as const, NO_USAGE)
const nowAtom = atom({ plugin: 'statusline', key: 'now' } as const, 0)
const extrasAtom = atom({ plugin: 'statusline', key: 'extras' } as const, null as Extras | null)

const EFFORT_COLOR: Record<string, string> = { low: 'success', medium: 'warning', high: 'magenta' }

type Measured = Pick<Awaited<ReturnType<EngineInterface['session']['usage']>>, 'context' | 'rateLimits' | 'cost' | 'promptCache'>

function toUsage(m: Measured): Usage {
  return {
    contextPercent: m.context.percent ?? null,
    limits: m.rateLimits.map(l => ({
      kind: l.kind,
      percentUsed: l.percentUsed,
      resetsAt: l.resetsAt ? Date.parse(l.resetsAt) : null,
    })),
    costUsd: m.cost?.usd ?? null,
    cache: m.promptCache
      ? { isWarm: m.promptCache.isWarm, expiresAt: m.promptCache.expiresAt ?? null, ttl: m.promptCache.ttl }
      : null,
  }
}

async function refreshGit($: EngineInterface, cwd: string) {
  let git: Git | null = null
  try {
    const { exitCode, stdout } = await $.process.run(
      ['git', '--no-optional-locks', '-C', cwd, 'status', '--porcelain=v2', '--branch'],
      { timeoutMs: 5000 },
    )
    if (exitCode === 0) git = parseGit(stdout)
  } catch {
    git = null
  }
  await update($, gitAtom, () => git)
}

// The weekly model window and API spend come from a script of the mod's: it
// reads the keychain and the transcripts, and caches both for every session.
let isRefreshing = false
async function refreshExtras($: EngineInterface) {
  if (isRefreshing) return
  isRefreshing = true
  try {
    const { limits } = await read($, usageAtom)
    const hasFable = limits.some(l => /fable|opus/.test(l.kind))
    const { exitCode, stdout } = await $.process.run(
      ['bash', `${$.plugin.root}/scripts/extras.sh`, limits.length > 0 ? '1' : '0', hasFable ? '1' : '0'],
      { timeoutMs: 90_000 },
    )
    const extras = exitCode === 0 ? parseExtras(stdout) : null
    if (extras) await update($, extrasAtom, () => extras)
  } catch {
    // The last answer stays on screen.
  } finally {
    isRefreshing = false
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await update($, cwdAtom, () => e.cwd)
    await update($, nowAtom, () => Date.now())
    await update($, usageAtom, () => NO_USAGE)
    void refreshGit($, e.cwd)
    void $.session
      .usage()
      .then(u => update($, usageAtom, () => toUsage(u)), () => undefined)
      .then(() => refreshExtras($))
    // The script answers from its caches; it asks the endpoint every 5 minutes
    // and prices the transcripts every 2, whichever session gets there first.
    $.clock.every(60_000, () => refreshExtras($))
    // The countdowns (cache expiry, window resets) move without a turn.
    $.clock.every(20_000, async () => {
      await update($, nowAtom, () => Date.now())
    })

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    await update($, usageAtom, () => toUsage(e))
    await update($, nowAtom, () => Date.now())

    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) {
      const effort = e.effort === undefined ? null : String(e.effort)
      const seen = await read($, modelAtom)
      if (seen?.id !== e.model || seen.effort !== effort) {
        await update($, modelAtom, () => ({ id: e.model, effort }))
      }
    }

    return yield* next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const cwd = await $.session.cwd()
    await update($, cwdAtom, () => cwd)
    void refreshGit($, cwd)
    void refreshExtras($)

    return next(e)
  })

  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    if (e.props.isManaged || e.props.maxRows < 1) return next(e)

    const { Box, Text } = $.ui.resolve(e)
    const [cwd, git, model, usage, now, extras] = await Promise.all([
      read($, cwdAtom),
      read($, gitAtom),
      read($, modelAtom),
      read($, usageAtom),
      read($, nowAtom),
      read($, extrasAtom),
    ])
    const home = await $.env.get('HOME')
    const width = barWidth(e.props.columns)

    const gauge = (label: string, percent: number, tail?: string) => {
      const color = grad(percent)
      const { fill, track } = bar(percent, width)

      return (
        <Box>
          <Text dimColor>{label} </Text>
          <Text color={color}>{fill}</Text>
          <Text dimColor>{track}</Text>
          <Text color={color}> {Math.round(percent)}%</Text>
          {tail ? <Text dimColor> {tail}</Text> : null}
        </Box>
      )
    }

    const rows = []

    rows.push(
      <Box gap={2}>
        <Text color="cyan">{showPath(cwd, home)}</Text>
        {git ? (
          <Box>
            <Text color="magenta">⏇ {git.branch}</Text>
            {git.isDirty ? <Text color="warning">*</Text> : null}
            {git.ahead > 0 ? <Text color="success"> ↑{git.ahead}</Text> : null}
            {git.behind > 0 ? <Text color="error"> ↓{git.behind}</Text> : null}
          </Box>
        ) : null}
      </Box>,
    )

    const cache = usage.cache
    const cacheLeft = cache?.expiresAt ? cache.expiresAt - now : 0
    const isWarm = Boolean(cache?.isWarm) && cacheLeft > 0
    rows.push(
      <Box gap={3}>
        <Box>
          {model ? <Text color="blue">{modelName(model.id)}</Text> : <Text dimColor>model after the first turn</Text>}
          {model?.effort ? <Text dimColor> · </Text> : null}
          {model?.effort ? <Text color={EFFORT_COLOR[model.effort] ?? 'error'}>{model.effort}</Text> : null}
        </Box>
        {usage.contextPercent === null ? null : gauge('ctx', usage.contextPercent)}
        {cache ? (
          <Box>
            <Text dimColor>cache </Text>
            {isWarm ? (
              <Text color={cacheLeft < 60_000 ? 'warning' : 'success'}>● {countdown(cacheLeft)}</Text>
            ) : (
              <Text dimColor>○ cold</Text>
            )}
          </Box>
        ) : null}
      </Box>,
    )

    const hasFable = usage.limits.some(l => /fable|opus/.test(l.kind))
    const fable = hasFable ? null : (extras?.fable ?? null)
    if (usage.limits.length > 0 || fable !== null) {
      rows.push(
        <Box gap={3}>
          {usage.limits.map(l =>
            gauge(limitLabel(l.kind), l.percentUsed, l.resetsAt ? countdown(l.resetsAt - now) : undefined),
          )}
          {fable === null ? null : gauge('fbl', fable)}
        </Box>,
      )
    } else if (extras?.apiMode) {
      const spend = extras.spend
      rows.push(
        <Box gap={3}>
          <Box>
            <Text color="blue">API key</Text>
            <Text dimColor> · </Text>
            <Text>{extras.acct}</Text>
          </Box>
          {spend ? (
            <Box>
              <Text dimColor>today </Text>
              <Text>{usd(spend.today)} </Text>
              <Text dimColor>{spark(spend.levels.slice(0, -1))}</Text>
              <Text>{spark(spend.levels.slice(-1))}</Text>
              <Text dimColor> 7d </Text>
              <Text>{usd(spend.week)}</Text>
            </Box>
          ) : null}
        </Box>,
      )
    } else if (usage.costUsd !== null) {
      rows.push(
        <Box>
          <Text dimColor>session ≈ </Text>
          <Text>${usage.costUsd.toFixed(2)}</Text>
          <Text dimColor> est.</Text>
        </Box>,
      )
    }

    return <Box flexDirection="column">{rows.slice(0, e.props.maxRows)}</Box>
  })
}
