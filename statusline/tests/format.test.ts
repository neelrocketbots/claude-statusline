import { expect, test } from 'claude-code/testing'

import { bar, countdown, grad, limitLabel, modelName, parseExtras, parseGit, showPath, spark, usd } from '../hooks/format'

test('a model id reads as a name', async () => {
  expect(modelName('claude-fable-5-2')).toBe('Fable 5.2')
  expect(modelName('claude-opus-5-5[1m]')).toBe('Opus 5.5')
  expect(modelName('haiku')).toBe('Haiku')
})

test('bars, colours and countdowns match the shell script', async () => {
  expect(bar(50, 10)).toEqual({ fill: '━━━━━', track: '─────' })
  expect(bar(140, 5).track).toBe('')
  expect(grad(0)).toBe('#7da57d')
  expect(grad(100)).toBe('#d75f55')
  expect(countdown(47 * 60_000)).toBe('47m')
  expect(countdown(3 * 3_600_000)).toBe('3h')
  expect(countdown(-1)).toBe('now')
  expect(limitLabel('seven_day')).toBe('7d')
})

test('the script answer, spend and spark are read', async () => {
  expect(usd(4.2)).toBe('$4.20')
  expect(usd(1169.7)).toBe('$1170')
  expect(spark([0, 1, 8])).toBe('_▁█')
  expect(parseExtras('{"fable":68,"apiMode":false,"acct":"claude2","spend":null}')).toEqual({
    fable: 68,
    apiMode: false,
    acct: 'claude2',
    spend: null,
  })
  expect(parseExtras('Rate limited')).toBe(null)
})

test('git status and paths are read', async () => {
  const out = '# branch.oid abc\n# branch.head main\n# branch.upstream origin/main\n# branch.ab +2 -1\n1 .M N... 100644 100644 100644 a b f.ts\n'
  expect(parseGit(out)).toEqual({ branch: 'main', isDirty: true, ahead: 2, behind: 1 })
  expect(parseGit('')).toBe(null)
  expect(showPath('/Users/a/Dev/repo/.worktrees/fix-x/src', '/Users/a')).toBe('fix-x')
  expect(showPath('/Users/a/Dev/repo', '/Users/a')).toBe('~/Dev/repo')
})
