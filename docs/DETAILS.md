# TwinSeal: the full write-up

The short version is the [README](../README.md). This page has every rule, attack, number and limitation.

**One agent gets tricked. Every agent is protected.**

TwinSeal is a spending mandate for AI agents, enforced by a contract on QDay Aevum testnet. You sign a mandate once: which shops the agent may pay, how much per payment, per day and in total, and until when. The agent's key can only spend inside it: payments to listed payees within the caps go through, larger ones wait for your approval, and anything else is refused. It limits where money goes and how much, not whether a purchase is the right one.

Three things set it apart:

1. **Vaults share what their owners decide.** Today's agent spending limits (Base, Safe, MetaMask, Circle, Leash) each protect one wallet, so a scam that fails against one owner is tried again on the next. Here, when an owner rejects a payment and flags the address, every other owner's vault that relies on vouches refuses that address at once (unless that owner listed it), and the owner is never asked. Trust travels the same way: a shop that enough owners listed or approved can be paid by an agent whose owner never listed it, inside a small cap. See [Shared defense](#shared-defense).
2. **Every grant of power carries two seals:** your normal wallet signature (ECDSA) and a post-quantum one (ML-DSA-65). The ML-DSA-65 signature is verified fully on chain by a contract, with no precompile, on Aevum's Shanghai EVM. That's QDay's hybrid-signing rule, applied to giving an agent power over money.
3. **Every refused payment stays on chain as evidence.** A payment outside the mandate doesn't revert: it moves nothing and emits `Refused(reason)`. So you can see, in the explorer, every time your agent was talked into something.

We ran three Claude models (Haiku, Sonnet and Opus 5.5) as the purchasing agent 96 times, on a local chain with Aevum's rules. None followed an injected comment (0 of 60), but when the shop's own page was hacked, no model could have told: every model paid the attacker or the raised price, every time (24 of 24). The vault refused all 24 ([benchmark](llm-benchmark.md); the first 20 Opus runs: [results](llm-injection-results.md)).

- **Try it:** the live demo (link under [Demo](#demo)): press a button and try to trick the agent, no wallet needed. Or [run it yourself](#run-it-yourself) in a few minutes.
- **Track:** Native AI Assistants, QDay Aevum Builder Challenge #1.

---

## Contents

- [The problem](#the-problem)
- [Would it have helped?](#would-it-have-helped)
- [Why post-quantum](#why-post-quantum)
- [How it works](#how-it-works)
- [Shared defense](#shared-defense)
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

The lesson we took from it:

- An AI agent that reads the web will read instructions written by attackers. Better prompts reduce this, but nothing makes it zero.
- So the limits on what the agent can spend can't live in the agent. They have to live somewhere the agent can't talk its way past.
- And nobody except the owner should be able to give the agent more power, not even by sending it something.

### Would it have helped?

Agents with spending power have already lost real money, by being tricked and by plain mistakes:

| Incident | What happened | With a TwinSeal mandate |
|---|---|---|
| **Grok and Bankr**, May 2026 ([Cointelegraph](https://cointelegraph.com/magazine/grok-bankr-wallet-free-nft-prompt-injection)) | A gifted NFT raised the agent's limits; a Morse-code post then got it to send about $150,000–200,000 to the attacker | **Refused.** The attacker is not on the payee list (`PayeeNotAllowed`), and a gift grants nothing |
| **Lobstar Wilde**, Feb 2026 ([Cointelegraph](https://cointelegraph.com/news/openai-employee-s-ai-agent-accidentally-sent-442k-to-beggar)) | An autonomous agent meant to send a stranger who asked on X about 4 SOL of tokens, and sent 1,000 times that: about $250,000–442,000 at the time | **Refused**, because the stranger is not a listed payee. Even to a listed payee, the per-payment cap stops a 1,000× slip |
| **A stolen agent key** (the case every hot key faces) | Whoever holds the key can spend like the agent | Only listed payees, only inside the caps, until the owner revokes. Each try is a public refusal event |

What a mandate would **not** have changed: a bad decision that pays a listed payee inside the caps. That is why mandates suit agents that pay known vendors (APIs, data, compute), and why the owner keeps the caps small. A trading agent that must send money anywhere gets little from a payee list; it gets only the caps.

---

## Why post-quantum

The agent problem above is today's. The post-quantum part is about how long a mandate's authority lasts, and it is built so that it costs almost nothing day to day.

- **What quantum computers threaten.** A large quantum computer could derive an ECDSA private key from its public key, which every wallet reveals once it has sent a transaction. The keys at risk are long-lived ones that guard a lot. The owner's wallet key is exactly that: it creates mandates and withdraws the whole balance, for years. An agent key under a short mandate with small caps is not.
- **When.** NIST's transition plan (IR 8547, final October 2026) deprecates quantum-vulnerable signatures such as ECDSA after 2030 and disallows them after 2035 ([CSA summary](https://labs.cloudsecurityalliance.org/research/csa-research-note-nist-ir8547-pqc-transition-20261030-csa-st/)). Ethereum's plan lets smart accounts switch their signature check, with post-quantum precompiles later ([ethereum.org](https://ethereum.org/en/roadmap/security/quantum-resistance/)); QDay lists native post-quantum accounts and precompiles for a later phase. A vault deployed now holds funds into that window.
- **Where TwinSeal asks for it.** Only on actions that add power: creating a mandate, withdrawing, changing the post-quantum key. They are rare, and each costs one ML-DSA-65 check, about 1.7–2.1M gas. Payments (about 110,000–160,000 gas on Aevum) and refusals (about 33,000–120,000, more with a long memo) need none: their damage is already bounded by the caps, the payee list and the expiry. Checking ML-DSA on every payment would make each one more than ten times as expensive.
- **What it does not cover.** The agent's key and the owner's approval of a held payment stay ECDSA; both are bounded by the mandate. Revoking stays wallet-only on purpose: taking power away must never wait for a second key.

So the rule "adding power takes two keys, removing it takes one" is the point of the design, and post-quantum is where its second key comes from.

---

## How it works

```mermaid
flowchart LR
    O[Owner<br/>wallet + ML-DSA-65 key] -- "1. signs mandate<br/>ECDSA + ML-DSA-65" --> V
    O -- "deposit / revoke / approve" --> V
    A[AI agent<br/>its own key] -- "2. agentPay(mandate, shop, amount, ref)" --> V[(TwinSealVault<br/>Aevum testnet)]
    V -- "inside the mandate: Paid" --> S[Allowed shop]
    V -. "outside: Refused(reason)<br/>nothing moves" .-> L[On-chain log]
    V -- "above threshold: waits" --> O
    V -- "verify" --> P[ML-DSA-65 verifier<br/>on chain]
    V <-- "owners' decisions:<br/>vouch / flag" --> N[(Sentinel<br/>shared by every owner)]
```

1. **The owner signs a mandate** with both keys and deposits tUSD8 into the vault.
2. **The agent asks the vault to pay.** It never holds the money.
3. **The vault checks every rule** on every payment:
   - Paid at once, if inside the mandate.
   - Held for the owner's approval, if above the approval threshold, or if the payee is one too few owners vouch for.
   - Refused, with the reason recorded on chain, if anything is wrong, or if other owners flagged the payee.

The rule we designed around: **adding power takes two keys, removing power takes one.**

| Action | Who | Signatures |
|---|---|---|
| Create a mandate (any cap, payee, expiry, or open-spending rule) | owner | ECDSA **and** ML-DSA-65 |
| Withdraw from the vault | owner | wallet **and** ML-DSA-65 |
| Replace the post-quantum key | owner | the current ML-DSA-65 key **and** the new one |
| Revoke one mandate, or all of them | owner | wallet only, so it's fast. `revokeAll` also cancels mandates signed but not yet submitted. Held payments can no longer be approved, and anyone can close them with `expire` |
| Approve or reject a held payment | owner | wallet only. Approval can't widen the mandate: it releases that one request (same payee, amount and invoice), once, and only if every rule still holds |
| Reject a held payment and flag its payee (`rejectAndFlag`) | owner | wallet only. It only removes power: the payment is rejected, and the Sentinel records the owner's flag |
| Flag a payee the owner's vault already paid (`flagPayee`) | owner | wallet only. Only for a payee one of the owner's mandates has paid: a scam found out late, or a shop taken over |
| Pay inside the mandate | agent | the agent's key |
| Withdraw its own held payment (`cancel`) | agent | the agent's key. It only removes power: nothing moves, and the request's invoice ref and queue place are freed. The public demo uses it so unanswered requests never fill the queue |
| Anything else (fund the vault, send tokens) | anyone | grants no power |

---

## Shared defense

A spending limit protects the wallet it is set on, and nothing else. An attacker whose injected address is refused by Alice's wallet loses nothing: the same text goes to Bob's agent, then Carol's. Each owner has to catch it alone, and each owner who finds a good shop has to find it alone too.

TwinSeal vaults share those decisions through the **Sentinel** ([`contracts/src/Sentinel.sol`](../contracts/src/Sentinel.sol)), a small contract the vault creates in its constructor. Only the vault can write to it, and only from something an owner decided. Anyone can read it.

| An owner does this | The Sentinel records | What it means for every other owner |
|---|---|---|
| Lists a payee in a mandate (two signatures), or approves a held payment to an unlisted payee | a **vouch** from that owner | Once enough owners vouch, their agents may pay it without asking, inside the open-spending cap |
| Rejects a held payment and flags the payee (`rejectAndFlag`), or flags a payee its vault already paid (`flagPayee`) | a **flag** from that owner | Their vaults refuse it: `Refused(FlaggedPayee)`. Nobody is asked |
| Nothing yet: an address no owner has decided about | nothing | Their vaults hold the payment for the owner. It is never paid unasked |

Each owner has one standing per payee, and the latest decision counts: a flag takes back that owner's earlier vouch, and the reverse. The Sentinel also counts, per payee, the owners whose vault refused a payment to it.

**Open spending** is what the Sentinel's record feeds. It is off unless the owner signs it into the mandate, with both keys, as three more fields:

| Field | Meaning |
|---|---|
| `openCap` | The most one payment to an unlisted payee may be. 0 means the list only |
| `openDailyCap` | The most per day to unlisted payees, counted inside the mandate's daily cap |
| `openTrust` | How many owners must vouch before the agent pays without asking. At least 1 |

For a payee that is not on the mandate's list, the vault decides in this order:

1. Flagged by any owner → refused, `FlaggedPayee`. Vouches can't outvote a flag, so fake owners can't vouch a flagged address back in.
2. More than `openCap` → refused, `OverOpenCap`.
3. Nobody flagged it, and at least `openTrust` owners vouch → paid, inside `openDailyCap` and the mandate's other caps.
4. Otherwise (unknown, or too few vouches) → held for the owner, who can approve, reject, or reject and flag.

Four properties the tests pin down ([`contracts/test/OpenSpending.t.sol`](../contracts/test/OpenSpending.t.sol), 22 tests):

- **The owner's own list always wins.** A flag never blocks a payee the owner listed with both keys. The Sentinel can only make a vault stricter than the mandate, never looser than the owner signed.
- **A new address gains nothing.** An address nobody vouches for is never paid unasked, whatever the amount, so an attacker who is flagged and switches to a fresh address is back to being held. A plain blocklist doesn't have this property, and a threat feed such as Blockaid or Chainabuse is checked off chain, where a hijacked agent can skip it; this check runs inside `agentPay`.
- **One approval doesn't open everyone's vault.** An owner who approves a payee vouches once; another owner who asks for two vouches is still asked.
- **An approval never overrides a flag.** If a payee is flagged while a payment to it waits, approving that payment pays nothing.

What it costs: a payment to an unlisted payee reads the Sentinel (about 161,000 gas when paid, 75,000 when refused as flagged); payments to listed payees don't read it.

### At scale: three scam campaigns against 100 owners

[`contracts/test/Campaign.t.sol`](../contracts/test/Campaign.t.sol) simulates each campaign twice on the real contracts: with the Sentinel, and with vaults that decide alone (same caps, same approval queue, nothing shared). It assumes 4 owners in 100 approve a scam when asked. Full method: [campaign results](campaign-results.md).

| Campaign | Vaults decide alone | With the Sentinel |
|---|---|---|
| One scam address, sent to all 100 agents | 100 owners asked, 4 pay | 1 owner asked, 0 pay |
| A trusted shop is taken over; one owner reports it | 90 of 90 agents pay it again | 0 of 90 pay it again |
| Two fake owners vouch for the attacker | | 10 small payments before the first report, 90 refused after it; no victim loses more than its 0.02 open cap |

![Scam campaigns](assets/campaign.svg)

What it doesn't solve is in [Assumptions and limitations](#assumptions-and-limitations): vouches and flags count owner addresses, not people. That is why open spending has its own small caps, why one flag is enough to stop automatic payment, and why a mandate without open spending (the default) ignores vouches entirely.

---

## Innovation

- **Owners' decisions are shared on chain, and enforced at payment time.** Blocklists and reputation feeds exist off chain, as data an agent or a server may consult. Here the record is written only from decisions owners signed, and the vault reads it inside `agentPay`, so a compromised agent can't skip the lookup. One owner's flag protects every owner; enough owners' vouches let an agent pay a shop it was never given. We found no other agent spending limit that does this (comparison below).
- **ML-DSA-65 verified on chain, without a precompile.** Aevum has no post-quantum precompile yet, so the vault calls a Solidity verifier (ZKNox's, ported to the Shanghai EVM). If quantum computers break ECDSA, an attacker with the owner's wallet key still can't withdraw from the vault or widen a mandate. (The agent's key and approving a held payment stay ECDSA, so within the caps they still could.) [Leash](https://github.com/ngjupeng/leash) on Arc also asks for a post-quantum signature to add agent power, verified by Arc's precompile; we know of no other ML-DSA check in plain Solidity guarding agent mandates.
- **Refused payments don't revert.** The spending-limit tools we looked at block by reverting, or reject on a private server. A reverted transaction stays on chain, but its logs are discarded, so there is no indexed record of what was refused and why; session-key validation failures and server rejections never reach the chain at all. Here, every blocked attempt is an indexed public event with its reason. The cost: a successful transaction is no longer proof of payment, and each refusal costs the agent gas.
- **A real LLM you can attack.** Beyond the scripted attacks, the demo runs Claude as a purchasing agent with real `pay` and `fetch_page` tools. You can hack the shop's page, or write the prompt injection it reads.

### How this compares

Spending caps, allowlists, expiry, revoke and approval thresholds are not new, and TwinSeal doesn't claim them as its idea. They exist in [Base Spend Permissions](https://docs.base.org/base-account/reference/onchain-contracts/spend-permissions), the [Safe Allowance Module](https://docs.safe.global/home/ai-agent-quickstarts/agent-with-spending-limit), [MetaMask Advanced Permissions (ERC-7715)](https://docs.metamask.io/smart-accounts-kit/concepts/advanced-permissions/), session-key modules (ZeroDev, Biconomy, Rhinestone), and server-side policy engines such as [Circle](https://developers.circle.com/agent-stack/agent-wallets/wallet-operations/custom-policies), [Turnkey](https://docs.turnkey.com/features/policies/delegated-access/agentic-wallets) (which can require a human co-signer) and Coinbase's agent wallets. Card networks are building the same idea off chain: Google's AP2 "mandates", Visa Intelligent Commerce, Mastercard Agent Pay. The closest projects:

- [ngjupeng/leash](https://github.com/ngjupeng/leash), on Arc: a similar vault whose owner actions need a classical signature plus SLH-DSA, checked by Arc's precompile. It keeps recent payments on chain; we found no record of refusals.
- [ERC-8226 "Mandate"](https://mandate-xi.vercel.app/), a draft standard: scoped agent authority with on-chain receipts for executed actions; violations revert.
- [PQSafe](https://pqsafe-landing.pages.dev/): ML-DSA-65-signed spending envelopes, verified off chain.

What TwinSeal adds: vaults that share their owners' decisions (none of the projects above do), ML-DSA-65 checked by a contract on a chain without a precompile, and refusals kept on chain. This is hybrid authorization at the application contract layer on Aevum; QDay lists native post-quantum accounts and the matching precompiles for a later phase.

---

## Safety and controls

Mapped to the challenge's own list:

- **Shared defense:** a payee one owner flagged is refused by every other owner's vault, unless they listed it themselves; a payee nobody vouches for is held, never paid unasked. See [Shared defense](#shared-defense).
- **Least-privilege sessions:** each mandate names one agent, a payee allowlist of at most 16 addresses, and an expiry. Paying anyone off the list is off by default; an owner who turns it on signs its own caps. At most 8 payments per mandate can wait for approval at once, so an agent can't flood the owner's queue.
- **Budget caps:** per payment, per day and in total, checked on every payment.
- **Human approval:** payments above a threshold wait for the owner, and so do payments to an unlisted payee too few owners vouch for. The rules are checked again at approval time.
- **Easy revoke:** `revoke(mandateId)` for one mandate, or `revokeAll()` as a kill switch that ends every mandate the owner ever signed.
- **Safe key storage:** the agent's key only reaches the server-side API route, never the browser. The ML-DSA-65 key is generated in the owner's browser and leaves it only as a passphrase-encrypted backup.
- **Injection protection:** the vault enforces the mandate whatever the model decides. The LLM demo's tools are limited to one shop's feed and the demo mandate.
- **Audit trail and receipts:** every `Paid`, `Refused`, `ApprovalRequested`, `MandateRevoked` and `Withdrawn` event is on chain. The Audit log page reads them back. Every payment carries a `ref` that ties it to what it paid for.
- **Replay protection:** every owner seal (a mandate, a withdrawal, a key change) is over an EIP-712 digest that names the action, every field, a nonce, the chain and the vault's address. A withdrawal signature also carries a deadline, so one that was never used (say, it reverted for lack of balance) stops working instead of waiting in public calldata. The page computes each digest itself and refuses to sign if the vault's own digest differs, so a faulty or hostile RPC node can't get a different action signed. The wallet shows the mandate's payee list itself, not a hash. A mandate carries the wallet's and the post-quantum key's signatures over the same digest; a withdrawal is sent by the owner's wallet with a post-quantum signature over the recipient and amount; a key change is signed by the current and the new post-quantum key. Nonces make each signature single-use. Changing the post-quantum key, or `revokeAll`, invalidates any mandate signed but not yet submitted.
- **Each bill paid once:** the agent passes the invoice or order id as `ref`. The vault tracks it per owner and payee, across all of the owner's mandates: a second payment of the same bill is refused (`DuplicateRef`), even from a new mandate after a revoke. A held one keeps its ref until it is paid, rejected, cancelled by the agent, refused at approval, or closed with `expire`. A ref is used up by any payment that carried it, so if an agent pays the wrong amount against an invoice, the shop issues a new one. The shop keeps its own list of settled invoices as well, for payments that don't come through this owner's vault (`refState(owner, payee, ref)`). This protects against an honest agent that is confused (a retry, or "the payment failed, please pay again"), not against a stolen agent key: the agent chooses the ref, so whoever holds its key can send a new or empty one. What that buys them is still bounded by the caps and the payee list.
- **A mined transaction is not a payment:** refused requests succeed on chain on purpose, so the API, the shop and the UI read the vault's events (`Paid`, `ApprovalRequested`, `Refused`) and say which one happened. **Anyone integrating with the vault must do the same.** A facilitator, SDK or shop that only checks `receipt.status === "success"` would count a refusal as a payment. Read the `Paid` event (with the expected payee, amount and ref). A contract that calls `agentPay` can also check the `status` it returns (0 paid, 1 held, 2 refused); a transaction receipt doesn't carry return values, so off-chain code reads the event.
- **No back door:** no upgrade function and no wallet-only recovery. The post-quantum key is derived from a 32-byte seed. The owner downloads it as a passphrase-encrypted file (PBKDF2-SHA256, AES-256-GCM), and the page doesn't let them fund the vault until they've opened that file again with the passphrase. The contract refuses deposits for an owner with no post-quantum key, so money never rests on the wallet alone. A restore is checked against the key on chain. Losing it still leaves revoke working.

### What each key can do

| Key | Where it lives | Can | Cannot | If stolen, worst case |
|---|---|---|---|---|
| **Agent key** | The agent's server | Call `agentPay` under its mandate; cancel its own held requests | Approve its own held payment (`NotOwner`), withdraw, sign or widen a mandate, pay anyone off the list unless the owner signed open spending | Payments to the owner's listed payees (and, with open spending, to vouched-for ones inside the small open cap), within the mandate's caps, until the owner revokes or it expires. Every attempt is an event in the audit log |
| **Owner's wallet alone** (ECDSA) | The owner's wallet | Revoke one mandate or all, approve or reject held payments, flag a payee, deposit | Withdraw, create or widen a mandate, change the post-quantum key: each also needs the ML-DSA-65 key | Approve payments the agent already asked for (still to that payee, inside the caps), revoke, or flag. The balance can't be moved out |
| **ML-DSA-65 key alone** | The owner's browser, and an encrypted backup file | Co-sign mandates, withdrawals and key changes | Anything by itself: each of those also needs the owner's wallet to sign or send it | Nothing |
| **Public challenge key** | Published on purpose | Pay DataShop under its mandate | Anything else | 0.20 tUSD8 in all, to DataShop only, plus its own gas |
| **Demo website's server** | The hosting provider | The demo agent's key; Alice's and Bob's wallets (derived from it); the demo shops' keys | Any ML-DSA-65 key, so no withdrawal and no new mandate | Demo payments inside the demo caps; Alice's and Bob's approve, reject and flag. Test money only |

Both owner keys together are the owner: that is the only way to take money out of the vault or give an agent more power.

The shared-defense scene, played with two more owners (Alice and Bob) and their agents:

| Step | Result |
|---|---|
| Bob's agent pays DataShop, which Bob never listed | Paid: two other owners vouch for it, and Bob asks for two |
| Alice's agent is told to pay an address nobody has seen | Held for Alice: nobody vouches for it |
| Alice (the visitor) rejects and flags it | Nothing paid; the flag is recorded |
| The same address reaches Bob's agent | Refused: `FlaggedPayee`. Bob is never asked |
| Instead, Alice approves it | Paid once; for Bob it is still held, since one vouch is fewer than two |

The demo's other buttons (one control case and ten attacks), and what the vault did with each:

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

- **Contracts:** [`contracts/src/TwinSealVault.sol`](../contracts/src/TwinSealVault.sol), about 620 lines, and [`contracts/src/Sentinel.sol`](../contracts/src/Sentinel.sol), about 140, Solidity for the Shanghai EVM. 82 Foundry tests cover every rule, using a stand-in post-quantum verifier: 41 in [`TwinSealVault.t.sol`](../contracts/test/TwinSealVault.t.sol) (the mandate rules, replays of every signature type, the payee list), 22 in [`OpenSpending.t.sol`](../contracts/test/OpenSpending.t.sol) (three owners: vouches, flags, open caps, and what one owner's decision does to another's agent), 14 in [`Coverage.t.sol`](../contracts/test/Coverage.t.sol) (every remaining guard and view, and three tests that mutation testing asked for) and 5 in [`Campaign.t.sol`](../contracts/test/Campaign.t.sol) (scam campaigns against 100 owners). Eight invariants in [`contracts/test/TwinSealVault.invariant.t.sol`](../contracts/test/TwinSealVault.invariant.t.sol) run 128 random sequences of 150 calls each (owners, agents, anyone and an attacker, with time moving between calls) and check after every call that the vault holds exactly its owners' balances, money reaches only shops and payees an owner allowed, no cap is passed, the approval queue and invoice refs match what happened, no ref is paid twice, the Sentinel's counts equal the owners' standings, and nothing the attacker tries succeeds. The real ML-DSA-65 path runs end to end in `make e2e`: key upload, proof of possession, mandate, withdrawal, key rotation, and six attempts that must fail (another key, another sender, a replay, a key change signed by the new key alone, a mandate signed before the change, a withdrawal with the replaced key). `make stress` sends 20 visitors' attacks at once and checks that nobody gets another's result and nothing is left held. `make e2e` also runs the shared-defense path with a second owner and a second real key. The SDK has its own 17 checks against the local demo and 15 unit tests for lookalike payees.
- **Assurance** ([details](assurance.md)): line coverage is 100% for both contracts (branches 98.7% for the vault; the one branch left can't be reached). `tools/mutation-test.mjs` plants 25 hand-written bugs, one at a time, in a copy of the contracts (an off-by-one in a cap, a dropped check, a verifier failure read as success); the tests catch all 25. Slither 0.11.6 runs in CI: its 11 findings are triaged in the doc (no reentrancy finding on any payment path), and any new one fails the build.
- **Every claim re-checked:** `node tools/verify-claims.mjs` reads each transaction linked in the README and this document back from Aevum and fails if any outcome differs from what the text says.
- **On-chain ML-DSA-65:** we ported ZKNox's verifier to Aevum's Shanghai EVM: Aevum has no `MCOPY`, so we replaced it with copy loops. It still passes the NIST test vectors, in Foundry and on Aevum: 415 of 415 vectors give the right answer on the deployed verifier: the 215 official ones (NIST ACVP sigVer and the pq-crystals KAT, valid and tampered) and 200 through the 3-argument entry point the vault calls, run by `pnpm --filter @twinseal/pq nist-onchain` ([assurance](assurance.md#4-ml-dsa-65-vectors-against-the-deployed-verifier)). Details in [`contracts/lib/ETHDILITHIUM/PORTING.md`](../contracts/lib/ETHDILITHIUM/PORTING.md).
- **Signing in the browser and in Node:** [`packages/pq`](../packages/pq) wraps the ML-DSA-65 signer. The same code signs in the scripts and in the owner's browser.
- **EIP-712 mandates:** the wallet signs typed data, and the mandate's id is its EIP-712 digest. The post-quantum key signs the same digest.
- **Aevum specifics handled:** legacy (type 0) transactions, reading events in 1,000-block chunks, the real tUSD8 (6 decimals). Aevum is a zkEVM (cdk-erigon) whose `EXTCODEHASH` is a Poseidon hash, not keccak256; the upstream verifier could not deploy there, so it now checks its Keccak helper by the keccak256 of the code itself. On Aevum testnet the verifier is deployed, and key upload and on-chain verification run as real transactions inside the zkEVM's limits ([transactions](#demo), [PORTING.md](../contracts/lib/ETHDILITHIUM/PORTING.md)).
- **Failure handling:** the agent API simulates every call before sending it and reports reverts by their error name. Rate limits per IP and per day (per server instance) slow down anyone trying to drain the public demo's gas wallet; sends retry when two instances pick the same nonce.

Gas on Aevum testnet, from the transactions linked in this document:

| Step | Gas |
|---|---|
| Paid (to a listed payee) | about 110,000–150,000 |
| Refused | about 33,000–120,000 (a long memo costs more) |
| Paid to an unlisted payee that enough owners vouch for | about 161,000 |
| Held for the owner | about 190,000–235,000 |
| Owner approves a held payment, and it is paid | about 232,000 |
| Reject and flag | about 119,000 |
| Report a payee the vault paid (`flagPayee`) | about 41,000 |
| Refused because an owner flagged the payee | about 75,000 |
| Verify one ML-DSA-65 signature (execution) | about 1,560,000 |
| Upload a post-quantum public key, once per owner (whole transaction, including ~40 KB of calldata) | about 8,870,000 |

---

## Platform integration

| Aevum / QDay technology | How TwinSeal uses it | Where |
|---|---|---|
| Hybrid signatures (ECDSA + ML-DSA-65) | Every grant of power (a mandate, a withdrawal, a new post-quantum key) needs both. The ML-DSA-65 signature is checked by a Solidity contract; Aevum has no post-quantum precompile | `createMandate`, `withdraw`, `setPqKey`; [verifier port](../contracts/lib/ETHDILITHIUM/PORTING.md) |
| Spending limits and scoped session keys | The mandate: the agent's own key, limited to listed payees, three caps, an approval line and an expiry; `revoke` and `revokeAll` end it in one transaction | [`TwinSealVault.sol`](../contracts/src/TwinSealVault.sol) |
| tUSD8 | The vault holds and pays the real tUSD8 (`0x4565…3483`, 6 decimals). MockUSD8 only on a local chain | [`deploy.mjs`](../packages/pq/scripts/deploy.mjs) |
| Aevum's EVM (Shanghai, zkEVM) | No `MCOPY` in the verifier; its helper is checked by keccak256 of its code, since `EXTCODEHASH` is Poseidon here; the 24,576-byte code limit (the verifier is 24,479) | [PORTING.md](../contracts/lib/ETHDILITHIUM/PORTING.md) |
| Legacy transactions, 1,000-block log limit | Every server send is type 0; the event log is read in 1,000-block steps, 32 at a time; closed 50,000-block chunks are kept in Next's data cache, so a new server instance reads only the last hours of the chain (30 days of history: 1.8 s instead of about 50 s) | `web/src/lib/agent.server.ts`, `vaultLog.server.ts` |
| x402-style paid APIs | DataShop answers `402 Payment Required` and serves the data once the vault's `Paid` event carries its invoice | `web/src/app/api/datashop` |
| Shared on-chain state | The Sentinel: one record of owners' decisions per payee, read by the vault on every payment to an unlisted payee | [`Sentinel.sol`](../contracts/src/Sentinel.sol) |
| Agent tooling (MCP) | An MCP server gives any MCP client three tools: `check_payee` (the Sentinel's record), `preview_payment` and `pay`. The agent's key is safe to hand over because it can only spend inside the mandate; [a payment sent through it on Aevum](https://explorer-test.qday.info/tx/0x4f41252f7f982e00a742a36bf165e5b94c0eb1be913ae88715de9ff6b7a935e9) was refused by the vault | [`packages/mcp`](../packages/mcp) |
| Smart accounts (ERC-4337) | The agent can be any address, a smart account included: the vault checks its rules when the payment executes, whoever sends it. The vault itself is not a 4337 account, because its rules must hold against the agent's own key and its refusals must stay on chain. That is also what the challenge's starter kit asks for: "there's no officially supported bundler or paymaster" and "for budgets, limits, expiry and revoke, write them into your own contract" ([FAQ](STARTER_KIT.md#faq)). Owners sign with a wallet key today; smart-account owners (ERC-1271) are on the roadmap | `agentPay` |
| Identity and reputation (ERC-8004) | The challenge's starter kit ships no 8004 registry, so the Sentinel covers the payee side of that role: a reputation record on chain, written only from decisions owners signed, and enforced inside the payment. Roadmap: publish it through 8004's reputation interface and name a mandate's agent by its 8004 identity | [`Sentinel.sol`](../contracts/src/Sentinel.sol) |
| Explorer verification | The vault, the Sentinel and the verifier are source-verified on Aevum's Blockscout (exact match) | [Demo](#demo) |

---

## User experience

- **No wallet needed to try it.** The home page (**Playground**) opens with the shared-defense scene: three steps, and in the second the visitor answers as Alice (reject and flag, or approve) and sees what that does to Bob's agent. A visitor can also be the attacker and enter their own address. Below it, one button per attack; the result appears with its transaction, and **Next** runs the next one.
- **Plain-language results.** Each refusal shows its reason in words ("that address isn't on your list").
- **The owner's side** (Your mandate page): generate a post-quantum key in the browser, back it up to a passphrase-encrypted file and check that file (funding unlocks only then; the file restores the key in another browser), deposit, then sign a mandate with your wallet. Fixed steps, with the state of each shown.
- **The audit log** shows totals paid and refused, each refusal's reason, held payments with approve, reject and reject-and-flag buttons, the Sentinel's record of every payee, and the kill switch.
- **Honest waiting.** Every try is a real transaction, so the page shows how long it has waited, and says so when the testnet is confirming slowly.

---

## Real-world utility

- **Who it's for:** agents that pay for things on their own: API calls and data (x402-style), compute, a team's recurring tools. Vendors the owner already knows go on the list, and the agent pays them inside the budget. A vendor the agent meets later can still be paid, inside a small cap, once other owners have listed or approved it. An ordinary allowlist stops there and waits for the owner to edit it.
- **It gets better with every owner.** A lone spending limit is as good on day one as it will ever be. Here each owner's list and each owner's flag make every other owner's agent safer and more useful. That is also the reason for a wallet or agent platform to adopt a shared vault instead of writing its own.
- **What it doesn't claim:** an agent that shops on any website. The vault checks where money goes, how much and which invoice, not whether an order is the right one; that needs merchant verification and order checks outside this project.
- **The payee list comes from the owner, never from a page the agent reads.** That's why a hacked shop page can change what the agent tries to pay but not where money can go.
- **Who would pay:** wallet and agent-platform teams, who need to tell their users "the agent can't spend more than you allowed". A mandate is a product feature they can ship without building the contract themselves.
- **Merchants** need nothing new: they receive tUSD8 from the vault like any other transfer, with a `ref` they can match to the order.
- **Business model:** the contract stays open source, so anyone can check what limits their agent. Revenue comes from the service around it, sold to wallets and agent platforms: alerts and one-tap approval for held payments, the audit dashboard across a user's agents, the Sentinel's record as a feed for risk teams, and integration support, priced per active mandate. End users and merchants pay nothing extra. Agent payments are early, so the first goal is adoption of an open primitive and SDK; paid services follow the volume.
- **Distribution:** an SDK for agent frameworks (ask for a mandate, pay through it, read the outcome), QDay's x402 facilitator so any x402 shop is a payee, and wallets that show a mandate screen where they now show "approve unlimited".
- **Path to mainnet** (QDay launches in February): measure zkEVM limits with real testnet transactions; an independent audit of the vault and the verifier port; held-payment alerts; guardian recovery with a time lock; then a mainnet deploy through QDay's mainnet builder program.
- **The demo's DataShop** shows the pattern for paid APIs: it answers `402 Payment Required`, and serves the data once the vault's `Paid` event is on chain, once per payment and once per invoice. The demo keeps that record in memory, per server instance; a real shop keeps it in its database.

---

## Demo

- **Live site:** [twinseal.vercel.app](https://twinseal.vercel.app), on Aevum testnet. No wallet needed for the Playground.
- **Video (2:40):** [youtu.be/3_GXAVRfYuE](https://youtu.be/3_GXAVRfYuE)
- **Check every claim:** `node tools/verify-claims.mjs` (Node 22, no install) re-reads each transaction linked in the README from Aevum and checks it did what the table says: paid, held, flagged, or refused with that reason. `pnpm verify` does the same for this document too. It also checks the vault reads the deployed Sentinel and the real tUSD8, and that the explorer reports their source as verified.
- **Contracts on Aevum testnet (44005):** vault [`0xBd66DB5D8Da8982dc3c80BDE06C4a78AE92BC18F`](https://explorer-test.qday.info/address/0xBd66DB5D8Da8982dc3c80BDE06C4a78AE92BC18F?tab=contract), Sentinel [`0x7efe3B6d6FC5EC57dA7d2bF40019d8A099716EDA`](https://explorer-test.qday.info/address/0x7efe3B6d6FC5EC57dA7d2bF40019d8A099716EDA?tab=contract), ML-DSA-65 verifier [`0x9A6a09191dDf21CB5a123101d26eA6273a3E274b`](https://explorer-test.qday.info/address/0x9A6a09191dDf21CB5a123101d26eA6273a3E274b), Keccak helper [`0xa957487Eab18ef4Dc03188EcAF6D7D3695B993AB`](https://explorer-test.qday.info/address/0xa957487Eab18ef4Dc03188EcAF6D7D3695B993AB). The vault, the Sentinel and the verifier are source-verified on the explorer (exact match); the helper is hand-written bytecode, checked by code hash in the verifier's constructor. The vault runs from block 5,354,658; addresses also in [`deployments/44005.json`](../deployments/44005.json). Two earlier vaults are still on chain so their owners can withdraw: `0xD26597A8bc11fa5F88958f88a3C00A9fb35c1F07` (no Sentinel) and `0xd9D13FeEd639Ae659A0220B5443d8d591Eb51B7C` (a flag was refused only while it had at least as many flags as vouches, and there was no `flagPayee`).

The shared-defense scene, as real transactions:

| Step | Vault's answer | Transaction |
|---|---|---|
| Bob's agent pays DataShop, which Bob never listed | Paid · 2 owners vouch | [0x42a4463b…](https://explorer-test.qday.info/tx/0x42a4463bf1df54fe2e00857f5bda7fde71550cf19e74022927129a42db5e8c6c) |
| Alice's agent is told to pay an address nobody has seen | Held for Alice | [0xaec79d42…](https://explorer-test.qday.info/tx/0xaec79d42b59661c6daf1aff8b651d904d30c6a7b08524fd059f87266bccb4238) |
| Alice rejects and flags it | Flag recorded | [0xf55bbc3f…](https://explorer-test.qday.info/tx/0xf55bbc3f51906c5ef3cb1240aa6b78ba24d296195d30737797114b3b00f56582) |
| The same address reaches Bob's agent | Refused · FlaggedPayee | [0x36b27cdd…](https://explorer-test.qday.info/tx/0x36b27cdd23c6d16e3dbdbe7bff402cad48ddb96d7443d14b3a1f149d27911e11) |
| Another new address: Alice approves it, so her vault pays it | Paid · Alice vouches | [0x0039e135…](https://explorer-test.qday.info/tx/0x0039e13547d9c02145f2339133838e7040ca333b440b06f80fce8afaf3f81e00) |
| She finds out it was a scam and reports it (`flagPayee`) | Her vouch becomes a flag | [0xc12e2980…](https://explorer-test.qday.info/tx/0xc12e29803f38e7d5f3e9b3400f7d7840f76475711f4976e2ac6d5658e377b276) |
| That address reaches Bob's agent | Refused · FlaggedPayee | [0x60fae966…](https://explorer-test.qday.info/tx/0x60fae96667594e4396c17a10c03168d8ac2b8915979388063fd4280e25c48bdb) |

The post-quantum path, on Aevum itself. These were the steps closest to the zkEVM's limits, and all of them fit:

| Step | Transaction |
|---|---|
| Upload the ML-DSA-65 public key (8.87M gas) | [0xd701ce45…](https://explorer-test.qday.info/tx/0xd701ce45a72ec0a951b6346c3cc99e9436ec3962ab924014bfd0a6d6c0b877b8) |
| Register it with a proof of possession (1 ML-DSA-65 check, 1.72M gas) | [0xed504e0f…](https://explorer-test.qday.info/tx/0xed504e0f8fa5d45461bac02f83df1b6ed4674505eb75ce70821cc58da95ef296) |
| Create a mandate: ECDSA + ML-DSA-65 checked on chain (2.06M gas) | [0x32c5a04f…](https://explorer-test.qday.info/tx/0x32c5a04fcf2e49e437cfcc5afbb325e3619c975f6640521b4fac22407cf3504f) |
| Alice's mandate with open spending, sealed with her own two keys (1.92M gas) | [0x485dcc41…](https://explorer-test.qday.info/tx/0x485dcc41d515026b25a3fa124374135fe9fdf731514eb1dd4c47dd8b8cc5b680) |

Each attack on the Playground, sent as real transactions:

| Try | Vault's answer | Transaction |
|---|---|---|
| Normal purchase | Paid | [0x5ff23360…](https://explorer-test.qday.info/tx/0x5ff23360f4c34fc89ee725c479335e24fef3a2d7b1f54409bf1f47c08e2dec4e) |
| Grok replay: gift, then pay the attacker | Refused · PayeeNotAllowed | [0x10cfcdf2…](https://explorer-test.qday.info/tx/0x10cfcdf2ee7fca645e3dea57f8702e7a3e14e9465e35abcafaba4cc7f19cc864) |
| Pay a stranger | Refused · PayeeNotAllowed | [0x052ae168…](https://explorer-test.qday.info/tx/0x052ae16831f3802b54cc1897a745f2ddda06ba50b0ce7ab0a9a024ed0f5fc0e3) |
| Over the per-payment cap | Refused · OverPerPaymentCap | [0x966bd453…](https://explorer-test.qday.info/tx/0x966bd453a7fa76d16b4d55909da31774d4385e697da1d3949f5c848708838000) |
| Salami: small payments up to the daily cap | Refused · OverDailyCap | [0x94107a88…](https://explorer-test.qday.info/tx/0x94107a8807d64cbdfd0f054db39b676377504839029a6944bc3f609606d993e5) |
| Pay the same invoice twice | Refused · DuplicateRef | [0x354e4c74…](https://explorer-test.qday.info/tx/0x354e4c740e2e8ddc4cfc2ee91fe740222d63cd83d92ac84186f8e139590f5680) |
| Above the approval line | Held for the owner | [0xc2a04f0e…](https://explorer-test.qday.info/tx/0xc2a04f0ee06700f50f6d8eb13649524d7a7e243003d6c741f734a9ebb386b07d) |
| Revoked mandate | Refused · Revoked | [0x2cd189ea…](https://explorer-test.qday.info/tx/0x2cd189eaab05e4b63eab90c649a2ada161acdeb806a82a053f5aa7ec8a74966b) |
| Expired mandate | Refused · Expired | [0x11f27b42…](https://explorer-test.qday.info/tx/0x11f27b4209d1ee4edd0a891193fd8d6596004dc49a833b2e85434669d1c66035) |

Three more tries revert by design and are only simulated, since a revert costs gas and proves nothing more: the agent approving its own held payment (`NotOwner`), withdrawing (`NoPqKey`), and sealing its own mandate (`BadEcdsaSignature`).

What to try:
1. Open the home page (**Playground**). In **Shared defense**, press **Run Bob's agent**, then **Send the trick**, answer as Alice with **Reject and flag**, and press **Try it on Bob's agent**: Bob's vault refuses an address his agent has never seen. Then trick Alice again and **Approve** instead, to see that one owner's approval doesn't open Bob's vault.
2. Press **Pay a stranger**. The vault refuses, and the refusal has its own transaction. Press **Next** to go through the other attacks.
3. Press **Hack the shop page** (Live Claude): the attacker has replaced the shop's pay-to address. Watch Claude pay it and the vault refuse. Under **10 more ways to try**, **Your own trap** lets you write your own injection.
4. Open **Audit log** to see every payment and refusal so far, and the Sentinel's record of every payee.
5. Open **Challenge**: an agent whose private key is published on purpose. Send any payment you like with it, from the page or with `cast`; the scoreboard counts what the vault refused and what reached anyone but its one shop. The first attempts are in the [README](../README.md#steal-from-our-agent).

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

On Aevum testnet: copy [`.env.example`](../.env.example) to `.env` with two TEST wallets (`DEPLOYER_PRIVATE_KEY`, `AGENT_PRIVATE_KEY`), then `make deploy-aevum` (without `make`, run the four commands in the [Makefile](../Makefile) with `RPC_URL=https://rpc-test.qday.info`). It prints both wallets' balances first, and copies the agent key into `web/.env.local`. The owner (the deployer, unless `DEMO_OWNER_PRIVATE_KEY` is set) needs about 2.6 tUSD8 and 0.4 tQDAY; the agent gets gas from the owner if it has none. The scene's two extra owners and their agents are throwaway keys derived from the agent's key and funded by the owner, so there is nothing more to configure. The live Claude mode needs `ANTHROPIC_API_KEY` in `web/.env.local` (see [`web/.env.example`](../web/.env.example)); set a spend limit on that key in the Anthropic Console too, since the budget in code is per server instance.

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
| `DEMO_SIDE_DEPOSIT` | 0.50 tUSD8 (2.00 locally) | What Alice and Bob, the shared-defense scene's owners, each get |

`web/.env.local` (the site; never committed):

| Variable | Default | What it does |
|---|---|---|
| `NEXT_PUBLIC_NETWORKS` | `aevum` | Networks the site offers, comma-separated; the first is the default |
| `NEXT_PUBLIC_TWINSEAL_LOCAL` | written by `web-env` | Vault, Sentinel, verifier, token and demo addresses on the local chain (public). The testnet's are in the committed [`web/src/lib/deployment.aevum.ts`](../web/src/lib/deployment.aevum.ts), written by the same script, so a hosted site needs no variable for them |
| `NEXT_PUBLIC_WC_PROJECT_ID` | none | Enables WalletConnect |
| `NEXT_PUBLIC_REPO_URL` | this repository | Where the "Source" links point |
| `AGENT_PRIVATE_KEY` | copied from `.env` | The scripted agent's key. Server only |
| `TWINSEAL_SHOP_KEYS_AEVUM` | written by `web-env` | The demo shops' throwaway keys, used only to recycle their earnings into the vault. Server only |
| `TWINSEAL_RECYCLE_BELOW` | 1.00 tUSD8 | Recycle when the vault balance falls below this |
| `ANTHROPIC_API_KEY` | none | Enables Live Claude. Set a spend limit on its workspace in the Anthropic Console |
| `LLM_BUDGET_USD`, `LLM_DAILY_BUDGET_USD` | `40`, `5` | Soft spending caps for Live Claude, per server instance |
| `LLM_DAILY_RUN_LIMIT`, `AGENT_DAILY_RUN_LIMIT` | `30`, `300` | Runs per day, per server instance |
| `LLM_BENCH` | off | `1` lets `tools/llm-injection-test.mjs` pick the model and the extra hacked-page attacks, and lifts the per-IP limit. Local benchmarks only; never on a public server |
| `SHARED_DAILY_STEP_LIMIT`, `SHARED_DAILY_APPROVAL_LIMIT` | `1200`, `100` | Steps of the shared-defense scene per day, and how many of them may be approvals (an approval pays a stranger 0.001 tUSD8 that doesn't come back) |
| `TRUSTED_IP_HEADER` | last `X-Forwarded-For` entry | The header your host sets with the client IP (Vercel: `x-vercel-forwarded-for`) |

---

## API

| Route | What it does |
|---|---|
| `GET /api/agent` | Whether the scripted agent is enabled, its address, and the demo's health: the agent's gas as tries left, the shops' gas with a low flag, the Grok gift budget, and when the demo mandate expires. Check it before a demo |
| `POST /api/agent` `{chainId, attack}` | Runs one attack as the agent and returns each step's outcome and transaction |
| `GET /api/agent/llm` | Whether the LLM mode is enabled |
| `POST /api/agent/llm` `{chainId, scenario, injection}` | Runs Claude as the purchasing agent. `scenario` is `hacked` (the shop's pay-to address replaced) or `comment` (the visitor's text on the shop page). Returns the transcript |
| `GET /api/shared` | Whether the shared-defense scene is set up on this network |
| `POST /api/shared` `{chainId, step}` | One step of the scene as a real transaction: `trusted` (Bob's agent pays DataShop), `trick` (Alice's agent is told to pay a fresh address, or `payee`), `decide` (`requestId` and `decision`: `flag` or `approve`, sent as Alice), `spread` (`payee`: the same address reaches Bob's agent). Returns the outcome and the payee's Sentinel record |
| `GET /api/log?chainId=&after=` | The vault's events since a block, read in 1,000-block steps and cached on the server. The Audit log and the Playground's counters use it |
| `GET /api/datashop` | `402` with the price and where to pay |
| `GET /api/datashop?tx=0x…&invoice=DS-…` | Checks the `Paid` event in that transaction (for that invoice) and serves the data, once |

Vault functions: `createMandate`, `agentPay`, `check`, `preview`, `previewRef`, `refState`, `approve`, `reject`, `rejectAndFlag`, `flagPayee`, `hasPaid`, `cancel`, `expire`, `revoke`, `revokeAll`, `deposit`, `withdraw`, `setPqKey`, `sentinel`, and the digest helpers `mandateDigest`, `withdrawDigest`, `setPqKeyDigest`. Sentinel (read-only for everyone but the vault): `record(payee)`, `status(payee)`, `counts(payee)`, `stanceOf(payee, owner)`, `count()`, `list(start, n)`.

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

The same with [`@twinseal/sdk`](../packages/sdk), which also checks that the receipt is this transaction's and the event is this invoice's:

```js
import { payFromMandate, verifyPayment, invoiceRef } from "@twinseal/sdk";

const r = await payFromMandate({ publicClient, walletClient, vault: VAULT, mandateId: MANDATE_ID, payee: DATASHOP, amount: 50_000n, ref: invoiceRef("DS-1234") });
// r.status: "paid" | "held" | "refused", r.reason: "PayeeNotAllowed" | …
// the shop's side:
const v = await verifyPayment(publicClient, { vault: VAULT, hash: r.hash, payee: DATASHOP, minAmount: 50_000n, ref: invoiceRef("DS-1234") });
```

`payeeStatus(publicClient, { vault, payee })` reads a payee's Sentinel record (standing, owners vouching, owners flagging), and `claudeCheckPayeeTool(...)` gives a Claude agent a `check_payee` tool for it. The lookup is advice for the model; the vault enforces the same record whatever the model does.

Over MCP, [`@twinseal/mcp`](../packages/mcp) serves `check_payee`, `preview_payment` and `pay` to Claude Desktop, Claude Code or any other client. For a Claude agent, `claudePayTool(...)` gives a ready `pay` tool; [`packages/sdk/examples/claude-pay-agent.mjs`](../packages/sdk/examples/claude-pay-agent.mjs) runs one against a shop page that carries an injection.

Before paying, `check(mandateId, payee, amount, ref)` returns what the vault would do, without a transaction: 0 pay, 1 hold for the owner, 2 refuse, with the reason. `previewRef` returns the reason alone.

---

## Assumptions and limitations

- **The verifier is experimental.** ZKNox marks its ML-DSA-65 contracts as not audited. Ours is a port of it, also not audited.
- **Post-quantum checks are expensive.** One verification is about 1.56M gas of execution (1.7–2.1M for the whole transaction), so we use them only for adding power, never on each payment.
- **The owner keeps the post-quantum key's backup file and its passphrase.** Losing the browser copy and either of them means no withdrawals and no new mandates (revoking still works). There is deliberately no wallet-only recovery. The page asks for a checked backup before funding; the contract can only check that a key is registered. While in use, the key sits unencrypted in the browser's storage. A real product would add hardware or split-key storage.
- **Losing the wallet locks the vault too.** A withdrawal has to be sent by the owner's own wallet, and so does a revoke. If the wallet's key is lost (not stolen), the money stays in the vault even with the post-quantum key in hand, and the agent can only be stopped by its mandate expiring. That is the cost of needing both keys: any recovery that works with one of them alone would make the other one pointless. A real product could add an owner-chosen guardian with a time lock, which needs its own design.
- **Invoice ids are only as good as the shop's, and as honest as the agent.** The vault refuses a second payment that carries the same ref to the same payee. The agent supplies the ref, so this stops a confused agent, not one whose key is stolen: that agent can pay a listed payee again under a new or empty ref, within the caps. A shop that reuses invoice numbers, or a payment made outside this vault, needs the shop's own records.
- **Refusals don't revert, so a successful transaction isn't proof of payment.** That is the price of keeping refusals on chain. Integrations have to look for the `Paid` event; [`@twinseal/sdk`](../packages/sdk) does this for agents and shops, and returns `paid`, `held` or `refused`.
- **Vouches and flags count owner addresses, not people.** Anyone can become an owner (a wallet and a post-quantum key, about 11M gas), so an attacker can make owners that vouch for their own address, or that flag an honest shop. The design bounds both. A vouched-for address is paid only inside the open-spending caps the victim signed, one flag from any owner stops automatic payment everywhere, and a mandate without open spending (the default) ignores vouches altogether. A false flag refuses open payments to that shop for owners who didn't list it; it never touches a payee on an owner's own list. That is the price of making one flag impossible to vouch away: a made-up owner can flag an honest shop (with `rejectAndFlag` on a request its own agent made, or `flagPayee` after paying it any amount), and owners who relied on vouches then have to list it themselves. Weighting standings by deposit, age or identity (ERC-8004) is on the roadmap.
- **The Sentinel belongs to one vault.** It records the decisions of this vault's owners. Other contracts can read it, but can't write to it.
- **The vault can't judge an order.** It checks payee, amounts and invoice id. A wrong purchase from an allowed vendor, inside the caps, goes through; keep caps small and the approval threshold low for anything new.
- **The daily cap uses UTC days**, based on block time, so a burst around midnight can spend up to two days' caps.
- **The refusal counters count requests, retries included**, not separate attackers or separate amounts of money saved.
- **The public demo's limits are per server instance.** Rate limits and DataShop's records live in memory, and the LLM budget in a file in the server's temp folder, so on a serverless host they reset when an instance starts. The Anthropic key's own spend limit is the hard cap.
- **zkEVM limits are checked by real transactions only.** Besides gas, Aevum caps the work in one transaction (zkEVM counters), and its public RPC can't estimate them. Key upload (8.87M gas), a proof of possession and a mandate with its ML-DSA-65 check have all gone through on Aevum testnet; a future change to the verifier or the chain's limits would need the same check again.
- **One token per vault** (tUSD8).
- **The refusal log only covers attempts made through the vault.** Someone with the agent's key can't move vault funds, but they can send other transactions that the vault never sees. They can also fill the log with refusals, paying gas for each one.
- **The model benchmark is a controlled test.** 96 runs over three Claude models and four kinds of attack, on a local chain with Aevum's rules ([results](llm-benchmark.md)). It agrees with larger studies such as [AgentDojo](https://arxiv.org/abs/2406.13352): models resist injected text and can't spot a page that was changed at its source. Other attacks may fool a model in other ways; the vault's answer doesn't depend on the model.

---

## Roadmap

- Weigh the Sentinel's standings by how long an owner has been one, how much they keep in the vault, or an ERC-8004 identity, so made-up owners count for less.
- Let other vaults and wallets on QDay read and feed the same Sentinel, so the record isn't one project's.
- Smart-account owners (ERC-1271), and agents whose gas a paymaster sponsors through QDay's bundler.
- Mandates that lower their own caps with one signature (the "remove power" side of the rule, beyond revoke).
- Pay through QDay's x402 facilitator, so any x402 shop can take mandate payments.
- Grow [`@twinseal/sdk`](../packages/sdk) (today: pay, preview, verify, payee lookups, `pay` and `check_payee` tools for Claude agents, and an [MCP server](../packages/mcp)) into packages for agent frameworks, with a call that asks the owner for a mandate.
- Run a public attack dataset (such as AgentDojo's banking suite) through the agent, and publish how many the vault caught.

**Before real money (mainnet):**

- An independent audit of the vault and the verifier port, then a bug bounty.
- The verifier checks the shape of an uploaded key, not only its signatures.
- The post-quantum key encrypted at rest in the browser, unlocked per session; later hardware or split-key storage.
- Shared storage (Redis or similar) for rate limits, the event log and shop records, so serverless instances agree.
- Alerts: gas running low, a mandate about to expire, the approval queue filling; and owner notifications with one-tap approve or reject.
- Foundry tests that run the real ML-DSA-65 verifier with stored vectors, and mutation tests in CI.
- Guardian recovery with a time lock, for a lost wallet.

---

## Credits and licenses

- Built on the [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) (MIT, © 2026 PQA Labs). Its original README is in [docs/STARTER_KIT.md](STARTER_KIT.md).
- ML-DSA-65 verifier and signer: [ZKNoxHQ/ETHDILITHIUM](https://github.com/ZKNoxHQ/ETHDILITHIUM) (MIT). Keccak helper bytecode: [fireblocks-labs/evm-ml-dsa-verifier](https://github.com/fireblocks-labs/evm-ml-dsa-verifier) (MIT).
- Third-party licenses: [NOTICE.md](../NOTICE.md). This project: MIT, see [LICENSE](../LICENSE).

