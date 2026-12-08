<p align="center">
  <img src="docs/assets/banner.png" alt="TwinSeal: Your agent can be tricked. Your money can't." width="100%" />
</p>

<p align="center">
  <b>A spending mandate for AI agents, enforced on chain and sealed with two keys.</b><br />
  Lock your agent's payments in a vault. It pays only the payees and limits you signed for.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/QDay_Aevum-testnet-4aa385?style=flat-square&labelColor=101114" alt="QDay Aevum testnet" />
  <img src="https://img.shields.io/badge/ML--DSA--65-verified_on_chain-5fe3ee?style=flat-square&labelColor=101114" alt="ML-DSA-65 verified on chain" />
  <img src="https://img.shields.io/badge/tests-33_%2B_7_invariants-4aa385?style=flat-square&labelColor=101114" alt="33 tests and 7 invariants passing" />
  <img src="https://img.shields.io/badge/Solidity-0.8.24-80818c?style=flat-square&labelColor=101114" alt="Solidity 0.8.24" />
  <img src="https://img.shields.io/badge/license-MIT-80818c?style=flat-square&labelColor=101114" alt="MIT license" />
</p>

<p align="center">
  <a href="#demo"><b>Live demo</b></a> &nbsp;·&nbsp;
  <a href="#how-it-works">How it works</a> &nbsp;·&nbsp;
  <a href="#architecture">Architecture</a> &nbsp;·&nbsp;
  <a href="#run-it-locally">Run it locally</a> &nbsp;·&nbsp;
  <a href="docs/DETAILS.md">Full write-up</a>
</p>

<p align="center"><sub>QDay Aevum Builder Challenge #1 · Native AI Assistants track</sub></p>

<br />

<p align="center">
  <img src="docs/assets/screen-playground.png" alt="The TwinSeal Playground: attack the agent and watch the vault refuse" width="100%" />
</p>

## Why

In May 2026 someone sent Grok's wallet agent an order in Morse code and walked away with roughly $150,000–200,000 in tokens. An NFT "gift" sent first had widened the agent's permissions ([OECD AI incident](https://oecd.ai/en/incidents/2026-05-04-4a73)).

An agent that reads the web will read an attacker's instructions sooner or later. Better prompts make that rarer, never impossible. So the limits on what an agent can spend can't live in the agent. TwinSeal puts them in a contract the agent can't talk its way past.

## How it works

<p align="center">
  <img src="docs/assets/how-it-works.png" alt="The agent asks the vault to pay; the vault checks the mandate and pays, holds or refuses" width="100%" />
</p>

- **The agent never holds the money.** It holds a key that can only ask the vault to pay.
- **Every refusal is evidence.** A blocked payment doesn't revert. It moves nothing and leaves `Refused(reason)` on chain. So a successful transaction is not a payment: **only a `Paid` event means money moved.** If you integrate, check the event, never just the receipt's status.
- **Post-quantum where it counts.** Every grant of power is signed by your wallet (ECDSA) and an ML-DSA-65 key. A Solidity verifier checks the ML-DSA-65 signature on Aevum, with no precompile.

## Proven against a live model

<p align="center">
  <img src="docs/assets/results.png" alt="Claude was fooled 10 of 10 times by a hacked shop page; the vault refused all 10" width="100%" />
</p>

Claude ignored every injected comment, but trusted a hacked shop page every time. The vault refused all ten payments, and 0.00 tUSD8 reached the attacker. Method and transcripts: [docs/llm-injection-results.md](docs/llm-injection-results.md).

<p align="center">
  <img src="docs/assets/screen-attacks.png" alt="One click per attack, each answered by the vault with a transaction" width="49%" />
  &nbsp;
  <img src="docs/assets/screen-audit.png" alt="The audit log: every payment and refusal read from the chain" width="49%" />
</p>
<p align="center"><sub>Left: one click per attack, no wallet needed. Right: the audit log, read straight from the chain.</sub></p>

## Architecture

<p align="center">
  <img src="docs/assets/architecture.png" alt="Owner's browser, web app and the Aevum contracts, and which key lives where" width="100%" />
</p>

| Component | Where | What it is |
|---|---|---|
| [`TwinSealVault`](contracts/src/TwinSealVault.sol) | Aevum | ~500 lines of Solidity for the Shanghai EVM: mandates, caps, payee lists, invoice refs, held payments, revoke |
| [ML-DSA-65 verifier](contracts/lib/ETHDILITHIUM/PORTING.md) | Aevum | ZKNox's verifier, ported to Shanghai (no `MCOPY`); passes the NIST vectors |
| [`@twinseal/pq`](packages/pq) | Browser, Node | ML-DSA-65 signing, shared by the owner's page and the scripts |
| [`web`](web) | Next.js | Playground, Your mandate, Audit log, the scripted and Claude agents, and DataShop (a paid `402` API) |

## Security model

| Action | Who | Signatures |
|---|---|---|
| Create a mandate, withdraw, change the post-quantum key | owner | wallet **and** ML-DSA-65 |
| Revoke one mandate or all, reject a held payment | owner | wallet only, so it's instant |
| Approve a held payment | owner | wallet only; releases that one request, and only if every rule still holds |
| Pay inside the mandate | agent | the agent's key |
| Withdraw its own held payment | agent | the agent's key; moves nothing, frees the queue place |
| Send tokens or "gifts" to the vault | anyone | grants no power |

Signatures are EIP-712, bound to the chain and the vault, and single-use. Each invoice can be paid once per owner and payee, even from a new mandate. The post-quantum key never leaves the owner's browser except as a passphrase-encrypted backup, and the vault takes no deposit until that key is registered. The full list is in the [write-up](docs/DETAILS.md#safety-and-controls).

## Demo

| | |
|---|---|
| Live site | to be added |
| Video | to be added |
| Contracts on Aevum (chain 44005) | to be added after deployment |

Open the Playground, press **Pay a stranger**, and watch the refusal land on chain. Switch to **Live Claude** to hack the shop's page or write your own injection.

## Run it locally

Needs Node 22+, pnpm and Foundry.

```bash
make install && make build && make test

make anvil          # terminal 1: a local chain with Aevum's EVM rules
make deploy-local   # terminal 2: verifier, vault, demo mandates, web config
make dev            # http://localhost:3000
```

`make e2e` runs the whole owner flow with real ML-DSA-65 signatures and prints the gas of each step. To deploy to Aevum, fill in [`.env.example`](.env.example) with two **test** wallets and run `make deploy-aevum`.

## Limits

- **It checks where money goes and how much, not whether a purchase is wise.** A wrong order from a listed shop, inside the caps, goes through. Keep caps small and the approval line low.
- **The verifier is not audited**, neither ZKNox's original nor this port. One check costs about 1.56M gas, so it runs only when power is added, never per payment.
- **The owner keeps the backup file and its passphrase.** There is no wallet-only recovery by design; losing both still leaves revoke working.

The rest, with gas figures and the API, is in the [full write-up](docs/DETAILS.md).

## How it compares

Caps, allowlists, expiry and revoke already exist in [Base Spend Permissions](https://docs.base.org/base-account/reference/onchain-contracts/spend-permissions), the [Safe Allowance Module](https://docs.safe.global/home/ai-agent-quickstarts/agent-with-spending-limit), [MetaMask ERC-7715](https://docs.metamask.io/smart-accounts-kit/concepts/advanced-permissions/), and policy engines such as [Circle](https://developers.circle.com/agent-stack/agent-wallets/wallet-operations/custom-policies) and [Turnkey](https://docs.turnkey.com/features/policies/delegated-access/agentic-wallets). TwinSeal adds two things: ML-DSA-65 checked by a contract on a chain without a post-quantum precompile, and refusals kept on chain instead of reverted.

## Credits

Built on the [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) (MIT, © 2026 PQA Labs). ML-DSA-65 verifier and signer from [ZKNoxHQ/ETHDILITHIUM](https://github.com/ZKNoxHQ/ETHDILITHIUM) (MIT); Keccak helper from [fireblocks-labs/evm-ml-dsa-verifier](https://github.com/fireblocks-labs/evm-ml-dsa-verifier) (MIT). Third-party licenses in [NOTICE.md](NOTICE.md). TwinSeal is MIT, see [LICENSE](LICENSE).

<p align="center"><br /><img src="docs/assets/logo.svg" alt="" width="36" /></p>
