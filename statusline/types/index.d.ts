export type Git = { branch: string; isDirty: boolean; ahead: number; behind: number }
export type Model = { id: string; effort: string | null }
export type Limit = { kind: string; percentUsed: number; resetsAt: number | null }
export type Usage = {
  contextPercent: number | null
  limits: Limit[]
  costUsd: number | null
  cache: { isWarm: boolean; expiresAt: number | null; ttl: string } | null
}

export type Extras = {
  /** The model-scoped weekly window, 0 to 100; null when the endpoint gave none. */
  fable: number | null
  apiMode: boolean
  acct: string
  spend: { today: number; week: number; levels: number[] } | null
}

declare module 'claude-code' {
  interface PluginState {
    statusline: {
      cwd: string
      git: Git | null
      model: Model | null
      usage: Usage
      now: number
      extras: Extras | null
    }
  }
}
