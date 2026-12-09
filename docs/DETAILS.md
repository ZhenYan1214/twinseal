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
- [User experience](#user-experience)
- [Real-world utility](#real-world-utility)
- [Demo](#demo)
- [Run it yourself](#run-it-yourself)
- [API](#api)
- [Assumptions and limitations](#assumptions-and-limitations)
- [Roadmap](#roadmap)
- [Credits and licenses](#credits-and-licenses)

---

## The problem

In May 2026, someone sent a message in Morse code to Grok's crypto wallet agent and got it to transfer roughly $150,000–200,000 of tokens ([OECD AI incident](https://oecd.ai/en/incidents/2026-05-04-4a73), [BeInCrypto](https://beincrypto.com/grok-wallet-bankr-drb-prompt-injection/)). Before that, the attacker had sent an NFT to the agent's wallet, which gave the agent wider transfer permissions. About 80% was later returned.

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

- **ML-DSA-65 verified on chain, without a precompile.** Aevum has no post-quantum precompile yet, so the vault calls a Solidity verifier (ZKNox's, ported to the Shanghai EVM). On the day quantum computers break ECDSA, an attacker could take what's in the owner's wallet, but not what's in the vault, and couldn't give the agent more power. We found no product doing this today; the work we know of is research or demos.
- **Refused payments don't revert.** The spending-limit tools we looked at block by reverting, or log rejections on a private server. A reverted transaction leaves no trace. Here, every blocked attempt is a public, timestamped record with its reason.
- **A real LLM you can attack.** Beyond the scripted attacks, the demo runs Claude as a purchasing agent with real `pay` and `fetch_page` tools. You can hack the shop's page, or write the prompt injection it reads.

### How this compares

Spending caps, allowlists, expiry and revoke are not new, and TwinSeal doesn't claim them as its idea. They exist in [Base Spend Permissions](https://docs.base.org/base-account/reference/onchain-contracts/spend-permissions), the [Safe Allowance Module](https://docs.safe.global/home/ai-agent-quickstarts/agent-with-spending-limit), [MetaMask Advanced Permissions (ERC-7715)](https://docs.metamask.io/smart-accounts-kit/concepts/advanced-permissions/), and server-side policy engines such as [Circle](https://developers.circle.com/agent-stack/agent-wallets/wallet-operations/custom-policies) and [Turnkey](https://docs.turnkey.com/features/policies/delegated-access/agentic-wallets). The closest projects:

- [ngjupeng/leash](https://github.com/ngjupeng/leash), on Arc: a similar vault whose owner actions need a classical signature plus SLH-DSA, checked by Arc's precompile. Its refusals revert.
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
- **Aevum specifics handled:** legacy (type 0) transactions, reading events in 1,000-block chunks, the real tUSD8 (6 decimals).
- **Failure handling:** the agent API simulates every call before sending it and reports reverts by their error name. Rate limits per IP and per day (per server instance) slow down anyone trying to drain the public demo's gas wallet; sends retry when two instances pick the same nonce.

Gas, measured on a local Shanghai EVM with `make e2e`:

| Step | Gas |
|---|---|
| Paid (first payment of a new invoice, which records the ref) | about 110,000–130,000 |
| Refused | about 32,000–42,000 |
| Verify one ML-DSA-65 signature | about 1,560,000 |
| Upload a post-quantum public key (once per owner) | about 8,870,000 |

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

