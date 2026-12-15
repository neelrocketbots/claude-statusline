# claude-statusline

[![ci](https://github.com/neelrocketbots/claude-statusline/actions/workflows/ci.yml/badge.svg)](https://github.com/neelrocketbots/claude-statusline/actions/workflows/ci.yml)

A status line for [Claude Code](https://claude.com/claude-code), written as a mod: the engine draws it and pushes it the figures, in place of a `statusLine` shell command re-run on a timer.

![The status line on a subscription: path and branch, model with context and cache, three rate-limit bars](docs/images/subscription.svg)

![The status line on an API-key account: spend today, a seven-day spark and the week's total](docs/images/api-key.svg)

Both pictures show sample data.

## What it shows

1. Path or worktree name, branch, a dirty mark, commits ahead and behind.
2. Model and effort, context fill, and the prompt cache: time left while warm, `○ cold` once it expires.
3. Rate-limit windows with reset countdowns. On an API-key account, today's spend, a seven-day spark and the week's total.

## Install

```sh
claude plugin marketplace add neelrocketbots/claude-statusline
claude plugin install statusline@claude-statusline
```

While the mod is loaded it replaces the output of a `statusLine` command from your settings; the setting itself is left alone.

## Where the figures come from

The engine pushes context, limits and cache state to the mod, so nothing is polled for those. Two figures the engine does not have come from `statusline/scripts/extras.sh`, run once a minute and cached in the config directory:

- the model-scoped weekly window, from the OAuth usage endpoint at `api.anthropic.com`, using the session's own token from the macOS keychain. The token is passed to `curl` on stdin and is sent nowhere else;
- API spend, priced from the last eight days of transcripts at list rates. It is an estimate, not the bill.

## Limits

- The weekly model window and API spend need macOS, `jq` and `curl`. The rest works anywhere.
- Terminal only.
- The model and effort show after the first turn of a session.
- No pull-request number or review state.

## Development

```sh
bash scripts/check.sh
```

## License

Apache-2.0
