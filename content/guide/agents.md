# Use with AI agents

Let Claude Code, Codex or Gemini CLI get an API key, read a price and use it in code, from start to finish.

## What the API does for an agent

An agent cannot see that an oracle is stale or manipulated. It receives a number and acts on it. Price Guard turns that case into an error the agent must handle.

| Without it | With it |
|---|---|
| The agent reads one source and trusts it | It gets a price that several oracles agree on |
| A stale or wrong price looks normal | It gets `DIVERGENCE` or `NOT_ENOUGH_FRESH_SOURCES`, and no price |
| The agent may guess or use another source | Exit code 3 and the instruction to stop |

Typical uses: check EUR/USD before a conversion, a rebalance or a liquidation; stop a trading loop while oracles disagree; report amounts in euros only when the rate is safe.

## Set it up once

In the project where your agent works:

```bash
npm install @longtokit/stellar @longtokit/stellar-cli
npx price-guard skill
```

The second command writes the same instructions to `.claude/skills` for Claude Code and `.agents/skills` for Codex and Gemini CLI. You can read them at [/skill.md](/skill.md). Restart the agent afterwards.

No program yet? `npx price-guard example` creates `bot.mjs` and shows the command that starts it.

Already have a key? Put `LPG_STELLAR_KEY=...` in the project's `.env` file and skip the setup step. The [API keys page](/account) has ready templates for `.env`, the task and a first program.

For a local server, first run `npx price-guard setup --url http://localhost:3000`. The address is remembered.

## Run the whole loop

Give any of the three agents this task:

```text
Use the stellar-price-guard skill. Set up an API key named "my-agent"
and read EURUSD_LIVE. Then write bot.mjs: it reads the price once, prints
it, and exits with an error when the price is refused. Run it, and report
the price, my plan and the calls used. Do not buy anything.
```

The agent then goes through these steps:

| Step | Command | Result |
|---|---|---|
| 1. Wallet, login and key | `npx price-guard setup` | A testnet wallet and a Free API key in `.price-guard/` |
| 2. Read | `npx price-guard price EURUSD_LIVE` | Exit code 0 and a price, or 3 and a refusal |
| 3. Explain a refusal | `npx price-guard check EURUSD_LIVE` | Which oracle is stale or far off |
| 4. Use in code | `node --env-file=.price-guard/key.env bot.mjs` | The program gets the key without printing it |
| 5. Report | `npx price-guard status` | Plan, expiry and usage |

For more than one read, tell the agent to start from the [code templates](examples.md). It can read them as plain text at [/examples.md](/examples.md).

Each `price` and `check` answer includes `quota.remaining`. Once 80% of the month's calls are used, it also has a `notice` that the agent passes on to you, so that a task does not stop by surprise.

## Permissions for each agent

In a normal session the agent asks before it runs a command. For a run without questions, allow only what the loop needs.

### Claude Code

```bash
claude -p "<the task>" --allowedTools "Skill" "Write" \
  "Bash(npx price-guard setup *)" "Bash(npx price-guard price *)" \
  "Bash(npx price-guard check *)" "Bash(npx price-guard status)" \
  "Bash(node --env-file=.price-guard/key.env bot.mjs)"
```

### Codex

Commands have no network access by default. Allow it in `~/.codex/config.toml`, for every Codex session:

```toml
[sandbox_workspace_write]
network_access = true
```

```bash
codex exec --sandbox workspace-write --skip-git-repo-check "<the task>"
```

### Gemini CLI

Without a policy, a run with `-p` cannot use the shell. Save this as `price-guard-policy.toml`:

```toml
[[rule]]
toolName = ["activate_skill", "write_file"]
decision = "allow"
priority = 100

[[rule]]
toolName = "run_shell_command"
commandPrefix = [
  "npx price-guard setup",
  "npx price-guard price",
  "npx price-guard check",
  "npx price-guard status",
  "node --env-file=.price-guard/key.env bot.mjs",
]
decision = "allow"
priority = 100
```

```bash
gemini --policy price-guard-policy.toml -p "<the task>"
```

## When to buy a plan

Paying gives more capacity. It does **not** give a better price or fewer refusals: every plan reads the same contract.

| Plan | Calls per month | Steady use | Buy it when |
|---|---:|---|---|
| Free | 5,000 | One every 9 minutes | You are trying it, or the agent checks before single actions |
| Developer, 29 | 200,000 | One every 13 seconds | One bot runs all day, or you want an alert when the price stops being safe |
| Team, 199 | 2,000,000 | About one a second | Several agents need their own keys and up to 10 webhooks |
| Enterprise, 999 | 20,000,000 | About 8 a second | A fleet of agents, 50 keys and a year of incident history |

Prices are for 30 days in the payment token. On testnet that is test XLM, which has no value.

## Let an agent buy

```bash
npx price-guard fund                                    # free test XLM
npx price-guard buy --plan developer --max 29           # shows the quote, pays nothing
npx price-guard buy --plan developer --max 29 --yes     # pays
```

The instructions tell the agent to show you the quote and wait for a yes. The tool adds its own limits:

- It never pays more than `--max`, and refuses to sign anything except the subscription you asked for, on the known contract.
- Running the command again does not pay twice: an active plan needs `--extend`, and an unconfirmed payment blocks the next one.
- The wallet belongs to the agent and holds only what you send to it.

The permissions above leave `buy` out, so Claude Code and Gemini CLI cannot pay in a run without questions. Codex has no such list in that setup: do not fund the wallet if it must not buy.

To approve one purchase in advance for Claude Code, add exactly that command: `"Bash(npx price-guard buy --plan developer --max 29 --yes)"`.

A treasury can also pay for the agent. Take `account` from `npx price-guard status` and use **Pay for another account** on the [API keys page](/account).

## If something fails

| Code | What to do |
|---|---|
| `NETWORK` | Give the sandbox network access, or check the URL |
| The API keys page shows 0 calls | The agent uses a key of its own wallet. Compare `key.prefix` in the answer of `price` with the keys on the page. To count on your account, put a key from the page in `.env` |
| `Cannot find module ... bot.mjs` | The program does not exist yet: `npx price-guard example` creates it |
| `KEY_LIMIT` | `npx price-guard status`, then `revoke` a key that is not in use |
| `RATE_LIMITED`, `QUOTA_EXCEEDED` | Wait, or choose a bigger plan |
| `CHECKOUT_FAILED` | `npx price-guard fund` |
| `PAYMENT_PENDING` | Do not pay again. Run the same command in a few minutes |

Testnet only: the service is not audited. Never give an agent a mainnet key.
