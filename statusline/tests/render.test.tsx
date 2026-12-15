import { expect, test } from 'claude-code/testing'

const LINE = {
  plugin: 'statusline',
  component: 'StatusLine',
  surface: 'terminal',
  props: { text: null, isManaged: false, isWorking: false, maxRows: 5, columns: 120 },
} as const

const EXTRAS = '{"fable":68,"apiMode":false,"acct":"claude2","spend":null}'

test('the rows show the path, branch, context and limits', async ($, on) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [] } }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('process.run', (_, e) => ({
    value: {
      exitCode: 0,
      stdout: e.argv[0] === 'git' ? '# branch.head main\n# branch.ab +1 -0\n' : EXTRAS,
      stderr: '',
      isStdoutTruncated: false,
      isStderrTruncated: false,
    },
  }))
  on('env.get', () => ({ value: '/Users/a' }))

  await $.session.start({ cwd: '/Users/a/Dev/repo', surface: 'terminal', isInteractive: true })
  await $.session.measure({
    context: { window: 200000, tokens: 50000, percent: 25 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 40 }],
    changed: ['context', 'rateLimits'],
  })

  const ui = await $.ui.mount(LINE)
  expect(await ui.find({ type: 'Text', text: /~\/Dev\/repo/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /main/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /25%/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /5h/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /fbl/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /68%/ })).toBeDefined()
  // The mod replaces the settings' statusLine command, on purpose.
  expect(await ui.keepsBeneath()).toBe(false)
  await ui.unmount()
})

test('an API-key account shows spend in place of the windows', async ($, on) => {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200000 }, rateLimits: [] } }))
  on('process.run', (_, e) => ({
    value: {
      exitCode: 0,
      stdout:
        e.argv[0] === 'git'
          ? ''
          : '{"fable":null,"apiMode":true,"acct":"claude3","spend":{"today":25.98,"week":1169.7,"levels":[4,4,2,8,3,2,1]}}',
      stderr: '',
      isStdoutTruncated: false,
      isStderrTruncated: false,
    },
  }))
  on('env.get', () => ({ value: '/Users/a' }))

  await $.session.start({ cwd: '/Users/a/Dev/repo', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount(LINE)
  expect(await ui.find({ type: 'Text', text: /claude3/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /\$1170/ })).toBeDefined()
  expect(await ui.keepsBeneath()).toBe(false)
  await ui.unmount()
})
