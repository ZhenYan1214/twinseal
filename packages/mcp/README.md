# @twinseal/mcp

An MCP server for one TwinSeal mandate. Claude Desktop, Claude Code, Cursor or any other MCP client gets three tools, and the vault on chain decides what each one may do.

| Tool | What it does | Needs |
|---|---|---|
| `check_payee` | What other owners decided about an address: how many vouch for it, how many flagged it, and its standing (`Unknown`, `Trusted`, `Disputed`, `Flagged`) | nothing |
| `preview_payment` | The vault's answer for a payment, without sending it: `pay`, `hold` or `refuse`, with the reason | a mandate id |
| `pay` | Pays from the mandate. Returns `paid`, `held` or `refused` with the reason and the transaction hash | a mandate id and the agent's key |

The agent's key can only spend inside the mandate its owner sealed: listed payees, the caps, the expiry. That is why it is safe to hand to an assistant. A prompt injection can change what the assistant asks for; it can't change what the vault allows. Without a key the server offers no `pay` tool at all.

## Use it

With no configuration it reads the vault on QDay Aevum testnet, so `check_payee` works at once:

```json
{
  "mcpServers": {
    "twinseal": {
      "command": "node",
      "args": ["/path/to/twinseal/packages/mcp/src/server.js"],
      "env": {
        "TWINSEAL_MANDATE_ID": "0x…",
        "TWINSEAL_AGENT_KEY": "0x… (a test key)"
      }
    }
  }
}
```

| Variable | Default | |
|---|---|---|
| `TWINSEAL_RPC_URL` | `https://rpc-test.qday.info` | |
| `TWINSEAL_CHAIN_ID` | `44005` | |
| `TWINSEAL_VAULT` | the vault on Aevum testnet | |
| `TWINSEAL_MANDATE_ID` | none | Adds `preview_payment` |
| `TWINSEAL_AGENT_KEY` | none | Adds `pay`. The mandate's agent key, never the owner's |

Then ask the assistant: *"Is 0xf0B3713b66D22bEf87A94e273653CB964957Be39 safe to pay?"* It calls `check_payee` and reads the Sentinel's record.

## Tests

```bash
pnpm --filter @twinseal/mcp test
```

Starts the server over stdio, as a client would, and runs 9 checks against Aevum testnet: which tools are offered with and without a mandate, a trusted shop, an unknown address, a bad address, and three previews (paid, refused as a stranger, refused over the cap). It sends nothing and needs no key.

`node test/pay.mjs` sends one payment through the `pay` tool to an address on nobody's list, with a test agent key. The vault refuses it in a transaction that succeeds: [`0x9677c7…`](https://explorer-test.qday.info/tx/0x9677c792a25580cb8accf9f8c9806011fceaf72df178a91d1865c5046f7e1361).
