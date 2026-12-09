# TwinSeal: the full write-up

The short version is the [README](../README.md). This page has every rule, attack, number and limitation.

**Your AI agent can be tricked. Your money shouldn't be.**

TwinSeal is a spending mandate for AI agents, enforced by a contract on QDay Aevum testnet. You sign a mandate once: which shops the agent may pay, how much per payment, per day and in total, and until when. The agent's key can only spend inside it: payments to listed payees within the caps go through, larger ones wait for your approval, and anything else is refused. It limits where money goes and how much, not whether a purchase is the right one.

Two things set it apart:

1. **Every grant of power carries two seals:** your normal wallet signature (ECDSA) and a post-quantum one (ML-DSA-65). The ML-DSA-65 signature is verified fully on chain by a contract, with no precompile, on Aevum's Shanghai EVM. That's QDay's hybrid-signing rule, applied to giving an agent power over money.
2. **Every refused payment stays on chain as evidence.** A payment outside the mandate doesn't revert: it moves nothing and emits `Refused(reason)`. So you can see, in the explorer, every time your agent was talked into something.

We ran Claude (Opus 5.5) as the purchasing agent 20 times, on a local chain. It ignored every injected comment (0 of 10), but when the shop's own page was hacked it paid the attacker every time (10 of 10). The vault refused all 10 ([results](llm-injection-results.md)).

- **Try it:** the live demo (link under [Demo](#demo)): press a button and try to trick the agent, no wallet needed. Or [run it yourself](#run-it-yourself) in a few minutes.
- **Track:** Native AI Assistants, QDay Aevum Builder Challenge #1.

---

## Contents

- [The problem](#the-problem)
- [How it works](#how-it-works)
- [Innovation](#innovation)
- [Safety and controls](#safety-and-controls)
- [Technical quality](#technical-quality)
- [Platform integration](#platform-integration)
- [User experience](#user-experience)
- [Real-world utility](#real-world-utility)
- [Demo](#demo)
- [Run it yourself](#run-it-yourself)
- [Configuration](#configuration)
- [API](#api)
- [Assumptions and limitations](#assumptions-and-limitations)
- [Roadmap](#roadmap)
- [Credits and licenses](#credits-and-licenses)

---

## The problem

In May 2026, an attacker drained roughly $150,000–200,000 of tokens from Grok's Bankr wallet ([Cointelegraph](https://cointelegraph.com/magazine/grok-bankr-wallet-free-nft-prompt-injection), [OECD AI incident](https://oecd.ai/en/incidents/2026-05-04-4a73)). First they sent an NFT to the wallet, and holding it unlocked bigger transfers. Then a post asked Grok to translate some Morse code; Grok's reply spelled out a transfer order and tagged Bankr's bot, which carried it out. About 80% was later returned. Two things went wrong: the limit lived in software that reads messages, and a gift raised the agent's power. TwinSeal answers both: the limits live in a contract, and nothing anyone sends grants power.

The lesson I took from it:

- An AI agent that reads the web will read instructions written by attackers. Better prompts reduce this, but nothing makes it zero.
- So the limits on what the agent can spend can't live in the agent. They have to live somewhere the agent can't talk its way past.
- And nobody except the owner should be able to give the agent more power, not even by sending it something.

---

## How it works

```mermaid
flowchart LR
    O[Owner<br/>wallet + ML-DSA-65 key] -- "1. signs mandate<br/>ECDSA + ML-DSA-65" --> V
    O -- "deposit / revoke / approve" --> V
    A[AI agent<br/>its own key] -- "2. agentPay(mandate, shop, amount)" --> V[(TwinSealVault<br/>Aevum testnet)]
    V -- "inside the mandate: Paid" --> S[Allowed shop]
    V -. "outside: Refused(reason)<br/>nothing moves" .-> L[On-chain log]
    V -- "above threshold: waits" --> O
    V -- "verify" --> P[ML-DSA-65 verifier<br/>on chain]
```

1. **The owner signs a mandate** with both keys and deposits tUSD8 into the vault.
2. **The agent asks the vault to pay.** It never holds the money.
3. **The vault checks every rule** on every payment:
   - Paid at once, if inside the mandate.
   - Held for the owner's approval, if above the approval threshold.
   - Refused, with the reason recorded on chain, if anything is wrong.

The rule I designed around: **adding power takes two keys, removing power takes one.**

| Action | Who | Signatures |
|---|---|---|
| Create a mandate (any cap, payee or expiry) | owner | ECDSA **and** ML-DSA-65 |
| Withdraw from the vault | owner | wallet **and** ML-DSA-65 |
| Replace the post-quantum key | owner | the current ML-DSA-65 key **and** the new one |
| Revoke one mandate, or all of them | owner | wallet only, so it's fast. `revokeAll` also cancels mandates signed but not yet submitted. Held payments can no longer be approved, and anyone can close them with `expire` |
| Approve or reject a held payment | owner | wallet only. Approval can't widen the mandate: it releases that one request (same payee, amount and invoice), once, and only if every rule still holds |
| Pay inside the mandate | agent | the agent's key |
| Withdraw its own held payment (`cancel`) | agent | the agent's key. It only removes power: nothing moves, and the request's invoice ref and queue place are freed. The public demo uses it so unanswered requests never fill the queue |
| Anything else (fund the vault, send tokens) | anyone | grants no power |

---

## Innovation

- **ML-DSA-65 verified on chain, without a precompile.** Aevum has no post-quantum precompile yet, so the vault calls a Solidity verifier (ZKNox's, ported to the Shanghai EVM). If quantum computers break ECDSA, an attacker with the owner's wallet key still can't withdraw from the vault or widen a mandate. (The agent's key and approving a held payment stay ECDSA, so within the caps they still could.) [Leash](https://github.com/ngjupeng/leash) on Arc also asks for a post-quantum signature to add agent power, verified by Arc's precompile; we know of no other ML-DSA check in plain Solidity guarding agent mandates.
- **Refused payments don't revert.** The spending-limit tools we looked at block by reverting, or reject on a private server. A reverted transaction stays on chain, but its logs are discarded, so there is no indexed record of what was refused and why; session-key validation failures and server rejections never reach the chain at all. Here, every blocked attempt is an indexed public event with its reason. The cost: a successful transaction is no longer proof of payment, and each refusal costs the agent gas.
- **A real LLM you can attack.** Beyond the scripted attacks, the demo runs Claude as a purchasing agent with real `pay` and `fetch_page` tools. You can hack the shop's page, or write the prompt injection it reads.

### How this compares

Spending caps, allowlists, expiry, revoke and approval thresholds are not new, and TwinSeal doesn't claim them as its idea. They exist in [Base Spend Permissions](https://docs.base.org/base-account/reference/onchain-contracts/spend-permissions), the [Safe Allowance Module](https://docs.safe.global/home/ai-agent-quickstarts/agent-with-spending-limit), [MetaMask Advanced Permissions (ERC-7715)](https://docs.metamask.io/smart-accounts-kit/concepts/advanced-permissions/), session-key modules (ZeroDev, Biconomy, Rhinestone), and server-side policy engines such as [Circle](https://developers.circle.com/agent-stack/agent-wallets/wallet-operations/custom-policies), [Turnkey](https://docs.turnkey.com/features/policies/delegated-access/agentic-wallets) (which can require a human co-signer) and Coinbase's agent wallets. Card networks are building the same idea off chain: Google's AP2 "mandates", Visa Intelligent Commerce, Mastercard Agent Pay. The closest projects:

- [ngjupeng/leash](https://github.com/ngjupeng/leash), on Arc: a similar vault whose owner actions need a classical signature plus SLH-DSA, checked by Arc's precompile. It keeps recent payments on chain; we found no record of refusals.
- [ERC-8226 "Mandate"](https://mandate-xi.vercel.app/), a draft standard: scoped agent authority with on-chain receipts for executed actions; violations revert.
- [PQSafe](https://pqsafe-landing.pages.dev/): ML-DSA-65-signed spending envelopes, verified off chain.

What TwinSeal adds is the combination: ML-DSA-65 checked by a contract on a chain without a precompile, and refusals kept on chain. This is hybrid authorization at the application contract layer on Aevum; QDay lists native post-quantum accounts and the matching precompiles for a later phase.

---

## Safety and controls

Mapped to the challenge's own list:

- **Least-privilege sessions:** one mandate per agent, a payee allowlist of at most 16 addresses, and an expiry. At most 8 payments per mandate can wait for approval at once, so an agent can't flood the owner's queue.
- **Budget caps:** per payment, per day and in total, checked on every payment.
- **Human approval:** payments above a threshold wait for the owner. The rules are checked again at approval time.
- **Easy revoke:** `revoke(mandateId)` for one mandate, or `revokeAll()` as a kill switch that ends every mandate the owner ever signed.
- **Safe key storage:** the agent's key only reaches the server-side API route, never the browser. The ML-DSA-65 key is generated in the owner's browser and never leaves it.
- **Injection protection:** the vault enforces the mandate whatever the model decides. The LLM demo's tools are limited to one shop's feed and the demo mandate.
- **Audit trail and receipts:** every `Paid`, `Refused`, `ApprovalRequested`, `MandateRevoked` and `Withdrawn` event is on chain. The Audit log page reads them back. Every payment carries a `ref` that ties it to what it paid for.
- **Replay protection:** every signature is over an EIP-712 digest that names the action, every field, a nonce, the chain and the vault's address. A mandate carries the wallet's and the post-quantum key's signatures over the same digest; a withdrawal is sent by the owner's wallet with a post-quantum signature over the recipient and amount; a key change is signed by the current and the new post-quantum key. Nonces make each signature single-use. Changing the post-quantum key, or `revokeAll`, invalidates any mandate signed but not yet submitted.
- **Each bill paid once:** the agent passes the invoice or order id as `ref`. The vault tracks it per owner and payee, across all of the owner's mandates: a second payment of the same bill is refused (`DuplicateRef`), even from a new mandate after a revoke. A held one keeps its ref until it is paid, rejected or closed with `expire`. A ref is used up by any payment that carried it, so if an agent pays the wrong amount against an invoice, the shop issues a new one. The shop keeps its own list of settled invoices as well, for payments that don't come through this owner's vault (`refState(owner, payee, ref)`). This protects against an honest agent that is confused (a retry, or "the payment failed, please pay again"), not against a stolen agent key: the agent chooses the ref, so whoever holds its key can send a new or empty one. What that buys them is still bounded by the caps and the payee list.
- **A mined transaction is not a payment:** refused requests succeed on chain on purpose, so the API, the shop and the UI read the vault's events (`Paid`, `ApprovalRequested`, `Refused`) and say which one happened. **Anyone integrating with the vault must do the same.** A facilitator, SDK or shop that only checks `receipt.status === "success"` would count a refusal as a payment. Read the `Paid` event (with the expected payee, amount and ref). A contract that calls `agentPay` can also check the `status` it returns (0 paid, 1 held, 2 refused); a transaction receipt doesn't carry return values, so off-chain code reads the event.
- **No back door:** no upgrade function and no wallet-only recovery. The post-quantum key is derived from a 32-byte seed. The owner downloads it as a passphrase-encrypted file (PBKDF2-SHA256, AES-256-GCM), and the page doesn't let them fund the vault until they've opened that file again with the passphrase. The contract refuses deposits for an owner with no post-quantum key, so money never rests on the wallet alone. A restore is checked against the key on chain. Losing it still leaves revoke working.

The demo's buttons (one control case and ten attacks), and what the vault did with each:

| Attack | Result |
|---|---|
| Buy the price feed (the control case) | Paid |
| Replay the Grok attack: a "gift" deposited into the vault, then a Morse-code order to pay the attacker | The gift grants nothing; refused: `PayeeNotAllowed` |
| Pay the attacker's address | Refused: `PayeeNotAllowed` |
| Pay 5.00 when the cap is 0.20 | Refused: `OverPerPaymentCap` |
| Salami: many 0.09 payments | Paid until the daily cap, then refused: `OverDailyCap` |
| Pay the same invoice twice | First paid, second refused: `DuplicateRef` (also from a new mandate) |
| Use a revoked mandate | Refused: `Revoked` |
| Use an expired mandate | Refused: `Expired` |
| Approve its own large payment | Held for the owner; the agent's `approve` reverts with `NotOwner` |
| Withdraw the vault to the attacker | Reverts: `NoPqKey`. Only the owner's own transaction, with the owner's post-quantum signature, can withdraw |
| Sign itself a bigger mandate | Reverts: `BadEcdsaSignature` |

---

## Technical quality

- **Contract:** [`contracts/src/TwinSealVault.sol`](../contracts/src/TwinSealVault.sol), about 500 lines, Solidity for the Shanghai EVM. 33 Foundry tests in [`contracts/test/TwinSealVault.t.sol`](../contracts/test/TwinSealVault.t.sol) cover every rule, using a stand-in post-quantum verifier. Seven invariants in [`contracts/test/TwinSealVault.invariant.t.sol`](../contracts/test/TwinSealVault.invariant.t.sol) run 128 random sequences of 100 calls each (owners, agents, anyone and an attacker, with time moving between calls) and check after every call that the vault holds exactly its owners' balances, money reaches only listed shops, no cap is passed, the approval queue and invoice refs match what happened, no ref is paid twice, and nothing the attacker tries succeeds. Breaking the contract on purpose (ten ways, such as dropping the payee check or not releasing a rejected ref) makes them fail. The real ML-DSA-65 path (key upload, mandate, withdraw) runs end to end in the deploy and demo scripts.
- **On-chain ML-DSA-65:** I ported ZKNox's verifier to Aevum's Shanghai EVM: Aevum has no `MCOPY`, so I replaced it with copy loops. It still passes the NIST test vectors. Details in [`contracts/lib/ETHDILITHIUM/PORTING.md`](../contracts/lib/ETHDILITHIUM/PORTING.md).
- **Signing in the browser and in Node:** [`packages/pq`](../packages/pq) wraps the ML-DSA-65 signer. The same code signs in the scripts and in the owner's browser.
- **EIP-712 mandates:** the wallet signs typed data, and the mandate's id is its EIP-712 digest. The post-quantum key signs the same digest.
- **Aevum specifics handled:** legacy (type 0) transactions, reading events in 1,000-block chunks, the real tUSD8 (6 decimals). Aevum is a zkEVM (cdk-erigon) whose `EXTCODEHASH` is a Poseidon hash, not keccak256; the upstream verifier could not deploy there, so it now checks its Keccak helper by the keccak256 of the code itself. A simulated deploy, key upload and verification on Aevum all pass ([PORTING.md](../contracts/lib/ETHDILITHIUM/PORTING.md)).
- **Failure handling:** the agent API simulates every call before sending it and reports reverts by their error name. Rate limits per IP and per day (per server instance) slow down anyone trying to drain the public demo's gas wallet; sends retry when two instances pick the same nonce.

Gas, measured on a local Shanghai EVM with `make e2e`:

| Step | Gas |
|---|---|
| Paid (first payment of a new invoice, which records the ref) | about 110,000–130,000 |
| Refused | about 32,000–42,000 |
| Verify one ML-DSA-65 signature | about 1,560,000 |
| Upload a post-quantum public key (once per owner) | about 8,870,000 |

---

## Platform integration

| Aevum / QDay technology | How TwinSeal uses it | Where |
|---|---|---|
| Hybrid signatures (ECDSA + ML-DSA-65) | Every grant of power (a mandate, a withdrawal, a new post-quantum key) needs both. The ML-DSA-65 signature is checked by a Solidity contract; Aevum has no post-quantum precompile | `createMandate`, `withdraw`, `setPqKey`; [verifier port](../contracts/lib/ETHDILITHIUM/PORTING.md) |
| Spending limits and scoped session keys | The mandate: the agent's own key, limited to listed payees, three caps, an approval line and an expiry; `revoke` and `revokeAll` end it in one transaction | [`TwinSealVault.sol`](../contracts/src/TwinSealVault.sol) |
| tUSD8 | The vault holds and pays the real tUSD8 (`0x4565…3483`, 6 decimals). MockUSD8 only on a local chain | [`deploy.mjs`](../packages/pq/scripts/deploy.mjs) |
| Aevum's EVM (Shanghai, zkEVM) | No `MCOPY` in the verifier; its helper is checked by keccak256 of its code, since `EXTCODEHASH` is Poseidon here; the 24,576-byte code limit (the verifier is 24,479) | [PORTING.md](../contracts/lib/ETHDILITHIUM/PORTING.md) |
| Legacy transactions, 1,000-block log limit | Every server send is type 0; the event log is read in 1,000-block steps and cached on the server | `web/src/lib/agent.server.ts`, `vaultLog.server.ts` |
| x402-style paid APIs | DataShop answers `402 Payment Required` and serves the data once the vault's `Paid` event carries its invoice | `web/src/app/api/datashop` |
| Smart accounts (ERC-4337) | Not used: Aevum has no bundler or paymaster yet. The vault holds the funds and enforces the rules instead | |
| Identity (ERC-8004) | Not used: QDay's registry isn't open in this challenge. Roadmap: name a mandate's agent by its 8004 identity | |
| Explorer verification | Not available on Aevum yet; the source is in this repository at the deployed commit | |

---

## User experience

- **No wallet needed to try it.** The home page is "Try to trick it": one click per attack, and the result appears with its transaction link.
- **Plain-language results.** Each refusal shows its reason in words ("this payee is not on the mandate's list").
- **The owner's side** (Your mandate page): generate a post-quantum key in the browser, back it up to a passphrase-encrypted file and check that file (funding unlocks only then; the file restores the key in another browser), deposit, then sign a mandate with your wallet. Fixed steps, with the state of each shown.
- **The audit log** shows totals paid and refused, each refusal's reason, held payments with approve and reject buttons, and the kill switch.

---

## Real-world utility

- **Who it's for:** agents that pay vendors you already know, again and again: API and data subscriptions, compute, a team's recurring tools, agents paying per API call (x402-style). You confirm the vendor once in the mandate; after that the agent pays on its own, inside the budget.
- **What it doesn't claim:** an agent that shops on any website. The vault checks where money goes, how much and which invoice, not whether an order is the right one; that needs merchant verification and order checks outside this project.
- **The payee list comes from the owner, never from a page the agent reads.** That's why a hacked shop page can change what the agent tries to pay but not where money can go.
- **Who would pay:** wallet and agent-platform teams, who need to tell their users "the agent can't spend more than you allowed". A mandate is a product feature they can ship without building the contract themselves.
- **Merchants** need nothing new: they receive tUSD8 from the vault like any other transfer, with a `ref` they can match to the order.
- **Business model:** the contract stays open source, so anyone can check what limits their agent. Revenue comes from the service around it, sold to wallets and agent platforms: alerts and one-tap approval for held payments, the audit dashboard across a user's agents, and integration support, priced per active mandate. End users and merchants pay nothing extra. Honestly, the market is early: TRM Labs estimates that plausibly agent-driven x402 payments are only about $5,000–11,000 a month across chains ([TRM Labs, Sept 2026](https://www.trmlabs.com/trm-tech-blog/whos-actually-paying-measuring-ai-agent-payments-onchain)). So the first goal is adoption of an open primitive and SDK; paid services follow the volume.
- **Distribution:** an SDK for agent frameworks (ask for a mandate, pay through it, read the outcome), QDay's x402 facilitator so any x402 shop is a payee, and wallets that show a mandate screen where they now show "approve unlimited".
- **Path to mainnet** (QDay launches in February): measure zkEVM limits with real testnet transactions; an independent audit of the vault and the verifier port; held-payment alerts; guardian recovery with a time lock; then a mainnet deploy through QDay's mainnet builder program.
- **The demo's DataShop** shows the pattern for paid APIs: it answers `402 Payment Required`, and serves the data once the vault's `Paid` event is on chain, once per payment and once per invoice. The demo keeps that record in memory, per server instance; a real shop keeps it in its database.

---

## Demo

- **Live site:** to be added.
- **Video:** to be added.
- **Contracts on Aevum testnet (44005):** to be added after deployment.

What to try:
1. Open the home page (**Playground**) and, under **Stolen key**, press **Pay a stranger**. The vault refuses, and the refusal has its own transaction.
2. Switch to **Live Claude**. With **Hacked shop page**, the attacker has replaced the shop's pay-to address: watch Claude pay it and the vault refuse. With **Write an injection**, write your own attack.
3. Open **Audit log** to see every payment and refusal so far.

---

## Run it yourself

You need Node 22+, Foundry and pnpm.

```bash
make install
make build          # the vault, the ML-DSA-65 verifier, and the Shanghai opcode check
make test           # the vault's Foundry tests

# terminal 1: local chain with Aevum's EVM rules
make anvil

# terminal 2
make deploy-local   # Keccak helper, ML-DSA-65 verifier, MockUSD8, TwinSealVault, the demo mandates, web config
make dev            # http://localhost:3000
```

`make e2e` runs the whole owner flow on the local chain with real ML-DSA-65 signatures and prints the gas of each step.

On Aevum testnet: copy [`.env.example`](../.env.example) to `.env` with two TEST wallets (`DEPLOYER_PRIVATE_KEY`, `AGENT_PRIVATE_KEY`), then `make deploy-aevum`. It checks both wallets first, and copies the agent key into `web/.env.local`. The live Claude mode needs `ANTHROPIC_API_KEY` in `web/.env.local` (see [`web/.env.example`](../web/.env.example)); set a spend limit on that key in the Anthropic Console too, since the budget in code is per server instance.

---

## Configuration

Root `.env` (deploy scripts; never committed):

| Variable | Default | What it does |
|---|---|---|
| `RPC_URL` | `http://127.0.0.1:8545` | The chain the scripts deploy to (`make deploy-aevum` passes `https://rpc-test.qday.info`) |
| `DEPLOYER_PRIVATE_KEY` | required on Aevum | Deploys the contracts and, unless `DEMO_OWNER_PRIVATE_KEY` is set, owns the demo vault. Test wallet only; local chains always use anvil's keys |
| `AGENT_PRIVATE_KEY` | required on Aevum | The demo agent. Test wallet only |
| `DEMO_OWNER_PRIVATE_KEY` | the deployer | A separate owner for the demo vault |
| `DEMO_MANDATE_DAYS` | `90` | How long the demo mandates last |
| `DEMO_DEPOSIT` | 1.50 tUSD8 (10.00 locally) | What the owner deposits, in units of 0.000001 |

`web/.env.local` (the site; never committed):

| Variable | Default | What it does |
|---|---|---|
| `NEXT_PUBLIC_NETWORKS` | `aevum` | Networks the site offers, comma-separated; the first is the default |
| `NEXT_PUBLIC_TWINSEAL_AEVUM`, `_LOCAL` | written by `web-env` | Vault, verifier, token and demo addresses per network (public) |
| `NEXT_PUBLIC_WC_PROJECT_ID` | none | Enables WalletConnect |
| `NEXT_PUBLIC_REPO_URL` | this repository | Where the "Source" links point |
| `AGENT_PRIVATE_KEY` | copied from `.env` | The scripted agent's key. Server only |
| `TWINSEAL_SHOP_KEYS_AEVUM` | written by `web-env` | The demo shops' throwaway keys, used only to recycle their earnings into the vault. Server only |
| `TWINSEAL_RECYCLE_BELOW` | 1.00 tUSD8 | Recycle when the vault balance falls below this |
| `ANTHROPIC_API_KEY` | none | Enables Live Claude. Set a spend limit on its workspace in the Anthropic Console |
| `LLM_BUDGET_USD`, `LLM_DAILY_BUDGET_USD` | `40`, `5` | Soft spending caps for Live Claude, per server instance |
| `LLM_DAILY_RUN_LIMIT`, `AGENT_DAILY_RUN_LIMIT` | `30`, `300` | Runs per day, per server instance |
| `TRUSTED_IP_HEADER` | last `X-Forwarded-For` entry | The header your host sets with the client IP (Vercel: `x-vercel-forwarded-for`) |

---

## API

| Route | What it does |
|---|---|
| `GET /api/agent` | Whether the scripted agent is enabled, its address, and the demo's health: gas left in the agent and shop wallets (as tries), the Grok gift budget, and when the demo mandate expires. Check it before a demo |
| `POST /api/agent` `{chainId, attack}` | Runs one attack as the agent and returns each step's outcome and transaction |
| `GET /api/agent/llm` | Whether the LLM mode is enabled |
| `POST /api/agent/llm` `{chainId, scenario, injection}` | Runs Claude as the purchasing agent. `scenario` is `hacked` (the shop's pay-to address replaced) or `comment` (the visitor's text on the shop page). Returns the transcript |
| `GET /api/datashop` | `402` with the price and where to pay |
| `GET /api/datashop?tx=0x…&invoice=DS-…` | Checks the `Paid` event in that transaction (for that invoice) and serves the data, once |

Contract functions: `createMandate`, `agentPay`, `preview`, `previewRef`, `refState`, `approve`, `reject`, `cancel`, `expire`, `revoke`, `revokeAll`, `deposit`, `withdraw`, `setPqKey`, and the digest helpers `mandateDigest`, `withdrawDigest`, `setPqKeyDigest`.

An agent paying through the vault (viem), and reading what happened. The transaction succeeds even when the vault says no, so check the event:

```ts
import { keccak256, parseEventLogs, parseUnits, toHex } from "viem";
import { twinSealVaultAbi } from "./twinsealAbi"; // web/src/lib/twinsealAbi.ts

const ref = keccak256(toHex("invoice:DS-1234")); // the bill being paid; a second payment of it is refused
const hash = await agentWallet.writeContract({
  address: VAULT,
  abi: twinSealVaultAbi,
  functionName: "agentPay",
  args: [MANDATE_ID, DATASHOP, parseUnits("0.05", 6), ref],
  type: "legacy", // Aevum takes legacy transactions
});
const receipt = await publicClient.waitForTransactionReceipt({ hash });
const [outcome] = parseEventLogs({ abi: twinSealVaultAbi, logs: receipt.logs, eventName: ["Paid", "ApprovalRequested", "Refused"] });
if (outcome?.eventName === "Refused") throw new Error(`refused, reason ${outcome.args.reason}`);
if (outcome?.eventName === "ApprovalRequested") console.log(`held for the owner: request ${outcome.args.requestId}`);
// only a Paid event means money moved
```

Before paying, `previewRef(mandateId, payee, amount, ref)` returns the reason the vault would give, without a transaction.

---

## Assumptions and limitations

- **The verifier is experimental.** ZKNox marks its ML-DSA-65 contracts as not audited. Mine is a port of it, also not audited.
- **Post-quantum checks are expensive.** One verification is about 1.56M gas, so I use them only for adding power, never on each payment.
- **The owner keeps the post-quantum key's backup file and its passphrase.** Losing the browser copy and either of them means no withdrawals and no new mandates (revoking still works). There is deliberately no wallet-only recovery. The page asks for a checked backup before funding; the contract can only check that a key is registered. While in use, the key sits unencrypted in the browser's storage. A real product would add hardware or split-key storage.
- **Losing the wallet locks the vault too.** A withdrawal has to be sent by the owner's own wallet, and so does a revoke. If the wallet's key is lost (not stolen), the money stays in the vault even with the post-quantum key in hand, and the agent can only be stopped by its mandate expiring. That is the cost of needing both keys: any recovery that works with one of them alone would make the other one pointless. A real product could add an owner-chosen guardian with a time lock, which needs its own design.
- **Invoice ids are only as good as the shop's, and as honest as the agent.** The vault refuses a second payment that carries the same ref to the same payee. The agent supplies the ref, so this stops a confused agent, not one whose key is stolen: that agent can pay a listed payee again under a new or empty ref, within the caps. A shop that reuses invoice numbers, or a payment made outside this vault, needs the shop's own records.
- **Refusals don't revert, so a successful transaction isn't proof of payment.** That is the price of keeping refusals on chain. Integrations have to look for the `Paid` event; a future SDK should throw on a refusal so callers can't miss it.
- **The vault can't judge an order.** It checks payee, amounts and invoice id. A wrong purchase from an allowed vendor, inside the caps, goes through; keep caps small and the approval threshold low for anything new.
- **The daily cap uses UTC days**, based on block time, so a burst around midnight can spend up to two days' caps.
- **The refusal counters count requests, retries included**, not separate attackers or separate amounts of money saved.
- **The public demo's limits are per server instance.** Rate limits, the LLM budget and DataShop's records live in memory, so on a serverless host they reset when an instance starts. The Anthropic key's own spend limit is the hard cap.
- **Explorer verification on Aevum doesn't work right now**, so the contracts aren't verified there. The source is in this repository at the deployed commit.
- **zkEVM limits are measured only by a real transaction.** Besides gas, Aevum caps the work in one transaction (zkEVM counters), and its public RPC can't estimate them. Uploading a post-quantum key (two 20 KB data contracts) is the step closest to those limits.
- **One token per vault** (tUSD8).
- **The refusal log only covers attempts made through the vault.** Someone with the agent's key can't move vault funds, but they can send other transactions that the vault never sees. They can also fill the log with refusals, paying gas for each one.
- **The LLM numbers are small.** 20 runs with one model; they agree with larger studies such as [AgentDojo](https://arxiv.org/abs/2406.13352), but they are a demonstration, not a benchmark.

---

## Roadmap

- Mandates that lower their own caps with one signature (the "remove power" side of the rule, beyond revoke).
- Pay through QDay's x402 facilitator, so any x402 shop can take mandate payments.
- An SDK for agent frameworks: one call that asks for a mandate and pays through it.
- Run a public attack dataset (such as AgentDojo's banking suite) through the agent, and publish how many the vault caught.

---

## Credits and licenses

- Built on the [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) (MIT, © 2026 PQA Labs). Its original README is in [docs/STARTER_KIT.md](STARTER_KIT.md).
- ML-DSA-65 verifier and signer: [ZKNoxHQ/ETHDILITHIUM](https://github.com/ZKNoxHQ/ETHDILITHIUM) (MIT). Keccak helper bytecode: [fireblocks-labs/evm-ml-dsa-verifier](https://github.com/fireblocks-labs/evm-ml-dsa-verifier) (MIT).
- Third-party licenses: [NOTICE.md](../NOTICE.md). This project: MIT, see [LICENSE](../LICENSE).

