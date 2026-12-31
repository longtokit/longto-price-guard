<img src="https://stellar.longtokit.xyz/brand/logo.png" alt="Stellar Price Guard" height="44">

# @longtokit/stellar-cli

Guarded prices on Stellar testnet from the command line, made for AI agents. It creates a wallet and an API key, reads prices, and can buy a plan on-chain.

```bash
npm install @longtokit/stellar @longtokit/stellar-cli
npx price-guard skill    # instructions for Claude Code, Codex and Gemini CLI
npx price-guard setup    # wallet and Free API key
npx price-guard price    # a price (exit code 0) or a refusal (exit code 3)
npx price-guard example  # creates bot.mjs, a first program, and shows how to start it
```

Run `npx price-guard --help` for every command. Output is JSON.

## Safety

- The wallet and the API key are stored in `.price-guard/` with file mode 600. The folder ignores itself in git, and the secrets are never printed.
- `buy` shows a quote first. It pays only with `--yes`, never more than `--max`, and only to the pinned subscription contract.
- The wallet belongs to the agent and holds only what you send to it. Use testnet only: the service is not audited.

Guide: https://stellar.longtokit.xyz/document/agents
