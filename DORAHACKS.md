![TwinSeal: One agent gets tricked. Every agent is protected.](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/banner.png)

TwinSeal is a vault on QDay Aevum that pays only what its owner sealed, with a wallet signature and a post-quantum ML-DSA-65 signature, and shares what owners decide: when one owner flags a scam address, every other owner's vault refuses it.

## For judges: two minutes, no wallet

- **Live demo:** https://twinseal.vercel.app. Play **Shared defense** at the top: run Bob's agent, trick Alice's agent, answer as Alice (reject and flag), then send the same trick to Bob's agent and watch his vault refuse it. Each step is a real Aevum transaction with an explorer link.
- **Then attack it yourself:** press **Hack the shop page** to watch a live Claude agent get fooled and the vault refuse it, or write your own prompt injection under *more ways to try*.
- **Try to steal from our agent:** https://twinseal.vercel.app/challenge. A live agent's private key is published on purpose, and its vault holds real tUSD8. Send any payment you like with it, from the page or with `cast`; the scoreboard shows what the vault refused and what reached anyone but its one shop (0.00 so far).
- **Video (2:40):** https://youtu.be/3_GXAVRfYuE
- **Code:** https://github.com/ZhenYan1214/twinseal (MIT). `make install && make build && make test` runs 82 vault tests, 8 invariants and 26 verifier tests. `node tools/verify-claims.mjs` re-reads every transaction linked below from Aevum and fails if any outcome differs.
- **Contracts on Aevum (chain 44005), source-verified:** vault [0xBd66DB5D8Da8982dc3c80BDE06C4a78AE92BC18F](https://explorer-test.qday.info/address/0xBd66DB5D8Da8982dc3c80BDE06C4a78AE92BC18F?tab=contract) · Sentinel [0x7efe3B6d6FC5EC57dA7d2bF40019d8A099716EDA](https://explorer-test.qday.info/address/0x7efe3B6d6FC5EC57dA7d2bF40019d8A099716EDA?tab=contract) · ML-DSA-65 verifier [0x9A6a09191dDf21CB5a123101d26eA6273a3E274b](https://explorer-test.qday.info/address/0x9A6a09191dDf21CB5a123101d26eA6273a3E274b?tab=contract)

**In four numbers:**
- **1 instead of 100:** one owner's "no" becomes every owner's "no". Shown live on Aevum in 7 transactions (below), then simulated at scale on the real contracts: a scam address reaches 100 owners' agents one after another. Vaults that decide alone ask all 100 owners, and if 4 in 100 click Approve by mistake, 4 pay. With TwinSeal the first owner's flag answers for everyone: **1 owner asked, 0 paid**.
- **24 of 24:** the mandate catches what the model can't. A hacked shop page fooled every Claude model we ran (Haiku, Sonnet and Opus 5.5) every time; the vault refused all 24 payments and **0.00 tUSD8** was lost.
- **25 of 25:** bugs planted in the contracts, one at a time, that the tests caught. Line coverage is 100%.
- **1.7–2.1M gas:** the ML-DSA-65 seal on Aevum, with no post-quantum precompile. It runs only when power is added, never on a payment.

**Where each judging criterion is answered** (full map with links: [JUDGING.md](https://github.com/ZhenYan1214/twinseal/blob/main/docs/JUDGING.md)):

| Criterion | In short |
|---|---|
| User experience | No wallet: a three-step scene on the home page, every answer in plain words with its transaction |
| Demo | 22 linked Aevum transactions, re-checked by one command; a live Claude agent; a public key to attack |
| Documentation | Architecture, every environment variable, API examples, SDK, MCP server, Agent Skill, limits, roadmap |
| Innovation | Shared defense: one owner's flag protects every owner's vault, enforced inside the payment |
| Technical quality | Scoped mandates as session keys, Aevum's zkEVM specifics, 82 tests + 8 invariants, 100% line coverage, 25/25 planted bugs caught |
| Real-world utility | Agents paying APIs, data and compute; per-mandate pricing; every new owner makes the rest safer |
| Safety and controls | Two keys to add power, one to remove it; caps, approval, instant revoke, every refusal on chain |

## The problem

![May 2026: a Morse-code message drained Grok's wallet agent](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/problem.png)

In May 2026 an attacker sent Grok's wallet agent an NFT "gift", then an order hidden in Morse code. The agent sent out about $150–200k in tokens. Nobody stole its key; it was talked into it.

## Why it is still unsolved

- **Agents read what attackers write.** Better prompts make injection rarer, never impossible. So the limit can't live in the agent; it has to live where the money is.
- **Today's limits each guard one wallet.** Base Spend Permissions, Safe, MetaMask ERC-7715 and server policies all stop one owner's agent. A scam that fails on Alice is simply tried on Bob, and each owner has to catch it alone.
- **The owner's key lives for years.** NIST plans to disallow quantum-vulnerable signatures such as ECDSA after 2035, and QDay is moving from ECDSA to hybrid ECDSA + ML-DSA-65. A vault that grants spending power should already ask for both.

## How TwinSeal works

![System architecture](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/architecture.png)

1. **The owner seals a mandate:** which shops, how much per payment, per day and in total, an approval line and an end date. The wallet signs it (ECDSA) and a browser-held post-quantum key signs it (ML-DSA-65); the contract checks both.
2. **The agent can only ask.** Its own key calls `agentPay(mandate, payee, amount, ref)`.
3. **The vault decides on chain, every time:** paid, held for the owner, or refused with its reason. A refusal doesn't revert, so it stays on chain as an indexed event anyone can count.

## Shared defense: what one owner decides protects the next

![Shared defense](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/shared-defense.png)

- **A flag travels.** Alice rejects and flags a scam address; Bob's vault refuses it at once (`Refused · FlaggedPayee`). Bob is never asked.
- **Trust travels too.** A shop that enough owners listed or approved can be paid by an agent whose owner never listed it, inside a small cap that owner signed.
- **Simulated at scale** ([campaigns](https://github.com/ZhenYan1214/twinseal/blob/main/docs/campaign-results.md), a Foundry test anyone can run): after one owner reports a trusted shop that was taken over, **0 of 90** agents pay it again, against 90 of 90 when vaults decide alone. Two fake owners vouching for an attacker get it at most 0.02 per victim, and only until the first report.

![Scam campaigns against 100 owners](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/campaign.png)

- **Why not a blocklist** (Blockaid, Chainabuse)? Threat feeds are advisory and checked off chain, so a hijacked agent simply skips them. TwinSeal's check runs inside `agentPay`, where the agent can't skip it, and it works the other way round too: an address nobody vouches for is held, so a scammer who switches to a fresh address gains nothing.
- **Rules that resist gaming:** one flag outweighs any number of vouches, so fake owners can't vouch a scam back in. An address nobody vouches for is never paid unasked, so switching to a fresh address gains nothing. The owner's own list always wins.

## Evidence

![The model got fooled. The vault didn't.](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/results.png)

Three Claude models (Haiku, Sonnet and Opus 5.5) were each asked to buy a price feed 32 times, with real `pay` and `fetch_page` tools, against four kinds of attack: 96 runs. No model followed any of ten injected comments, and none paid twice when the shop claimed the payment was lost. But when the shop's own page was hacked (the pay-to address, or the price), every model paid, every time: 24 of 24. The vault refused all 24. Every run, with each tool call and the vault's answer: https://github.com/ZhenYan1214/twinseal/blob/main/docs/llm-benchmark.md

![Three Claude models vs. prompt injection](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/llm-benchmark.png)

![Every answer is a transaction on Aevum](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/onchain.png)

Transactions on Aevum testnet, in the order of the image:

- Shared defense: [Paid · 2 owners vouch](https://explorer-test.qday.info/tx/0x42a4463bf1df54fe2e00857f5bda7fde71550cf19e74022927129a42db5e8c6c) · [Held for Alice](https://explorer-test.qday.info/tx/0xaec79d42b59661c6daf1aff8b651d904d30c6a7b08524fd059f87266bccb4238) · [Flag recorded](https://explorer-test.qday.info/tx/0xf55bbc3f51906c5ef3cb1240aa6b78ba24d296195d30737797114b3b00f56582) · [Refused · FlaggedPayee](https://explorer-test.qday.info/tx/0x36b27cdd23c6d16e3dbdbe7bff402cad48ddb96d7443d14b3a1f149d27911e11) · [Paid · Alice vouches](https://explorer-test.qday.info/tx/0x0039e13547d9c02145f2339133838e7040ca333b440b06f80fce8afaf3f81e00) · [Vouch becomes a flag](https://explorer-test.qday.info/tx/0xc12e29803f38e7d5f3e9b3400f7d7840f76475711f4976e2ac6d5658e377b276) · [Refused · FlaggedPayee](https://explorer-test.qday.info/tx/0x60fae96667594e4396c17a10c03168d8ac2b8915979388063fd4280e25c48bdb)
- Post-quantum path: [upload the ML-DSA-65 key](https://explorer-test.qday.info/tx/0xd701ce45a72ec0a951b6346c3cc99e9436ec3962ab924014bfd0a6d6c0b877b8) · [proof of possession](https://explorer-test.qday.info/tx/0xed504e0f8fa5d45461bac02f83df1b6ed4674505eb75ce70821cc58da95ef296) · [mandate with ECDSA + ML-DSA-65 checked](https://explorer-test.qday.info/tx/0x32c5a04fcf2e49e437cfcc5afbb325e3619c975f6640521b4fac22407cf3504f)
- Playground: [Paid](https://explorer-test.qday.info/tx/0x5ff23360f4c34fc89ee725c479335e24fef3a2d7b1f54409bf1f47c08e2dec4e) · [Grok replay](https://explorer-test.qday.info/tx/0x10cfcdf2ee7fca645e3dea57f8702e7a3e14e9465e35abcafaba4cc7f19cc864) · [Pay a stranger](https://explorer-test.qday.info/tx/0x052ae16831f3802b54cc1897a745f2ddda06ba50b0ce7ab0a9a024ed0f5fc0e3) · [Over the per-payment cap](https://explorer-test.qday.info/tx/0x966bd453a7fa76d16b4d55909da31774d4385e697da1d3949f5c848708838000) · [Over the daily cap](https://explorer-test.qday.info/tx/0x94107a8807d64cbdfd0f054db39b676377504839029a6944bc3f609606d993e5) · [Same invoice twice](https://explorer-test.qday.info/tx/0x354e4c740e2e8ddc4cfc2ee91fe740222d63cd83d92ac84186f8e139590f5680) · [Held for the owner](https://explorer-test.qday.info/tx/0xc2a04f0ee06700f50f6d8eb13649524d7a7e243003d6c741f734a9ebb386b07d) · [Revoked](https://explorer-test.qday.info/tx/0x2cd189eaab05e4b63eab90c649a2ada161acdeb806a82a053f5aa7ec8a74966b) · [Expired](https://explorer-test.qday.info/tx/0x11f27b4209d1ee4edd0a891193fd8d6596004dc49a833b2e85434669d1c66035)

## Innovation

![How it compares](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/compare.png)

Spending caps, allowlists and revoke are not new, and TwinSeal doesn't claim them. What it adds:

- **Vaults that share their owners' decisions,** enforced inside the payment, so a compromised agent can't skip the lookup. We found no other agent spending limit that does this.
- **ML-DSA-65 checked by a contract on a chain without a post-quantum precompile:** ZKNox's verifier, ported to Aevum's Shanghai EVM.
- **Refusals kept on chain with their reason,** so every time an agent was talked into something can be counted.

## Security and controls

![Security model](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/security.png)

**What each key can do, and the worst case if it is stolen:**

| Key | Where it lives | Can | Cannot | If stolen, worst case |
|---|---|---|---|---|
| **Agent key** | The agent's server | Call `agentPay` under its mandate; cancel its own held requests | Approve its own held payment (`NotOwner`), withdraw, sign or widen a mandate, pay anyone off the list unless the owner signed open spending | Payments to the owner's listed payees (and, with open spending, to vouched-for ones inside the small open cap), within the mandate's caps, until the owner revokes or it expires. Every attempt is an event in the audit log |
| **Owner's wallet alone** (ECDSA) | The owner's wallet | Revoke one mandate or all, approve or reject held payments, flag a payee, deposit | Withdraw, create or widen a mandate, change the post-quantum key: each also needs the ML-DSA-65 key | Approve payments the agent already asked for (still to that payee, inside the caps), revoke, or flag. The balance can't be moved out |
| **ML-DSA-65 key alone** | The owner's browser, and an encrypted backup file | Co-sign mandates, withdrawals and key changes | Anything by itself: each of those also needs the owner's wallet to sign or send it | Nothing |
| **Public challenge key** | Published on purpose | Pay DataShop under its mandate | Anything else | 0.20 tUSD8 in all, to DataShop only, plus its own gas |
| **Demo website's server** | The hosting provider | The demo agent's key; Alice's and Bob's wallets (derived from it); the demo shops' keys | Any ML-DSA-65 key, so no withdrawal and no new mandate | Demo payments inside the demo caps; Alice's and Bob's approve, reject and flag. Test money only |

Both owner keys together are the owner: that is the only way to take money out of the vault or give an agent more power.

Adding power (a mandate, a withdrawal, a key change) takes the wallet and the post-quantum key. Removing it (revoke one or all, reject, flag) takes the wallet alone and is instant. The agent's key can only pay inside the mandate. Every signature is EIP-712, bound to chain 44005 and the vault, with a nonce. There is no admin, no upgrade function and no wallet-only recovery.

## Technical quality and Aevum integration

![Gas on Aevum](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/gas.png)

- **Aevum's EVM:** no `MCOPY` in the verifier, its helper checked by keccak256 of its code (`EXTCODEHASH` is Poseidon here), the verifier under the 24,576-byte limit (24,479), legacy transactions and the 1,000-block log limit handled by the server.
- **tUSD8:** the vault holds and pays Aevum's own test stablecoin.
- **x402-style shop:** DataShop answers `402 Payment Required` and serves the data once the vault's `Paid` event carries its invoice.
- **Agent tooling:** `@twinseal/sdk` (pay, preview, verify, payee lookups, Claude tools) and an MCP server with `check_payee`, `preview_payment` and `pay`. Both warn when a payee imitates a listed one (same first and last characters: address poisoning). A Claude Agent Skill, `twinseal-payments`, teaches an agent the order (check, preview, pay) and what to tell its owner for each refusal, and `llms.txt` and an agent card (`/.well-known/agent-card.json`) let any agent discover it.
- **Tests:** 82 vault tests, 8 invariants over random call sequences, 26 verifier tests, and a Shanghai opcode check in CI.
- **The deployed verifier, checked on Aevum:** 215 of 215 official ML-DSA-65 vectors (NIST ACVP and the pq-crystals reference KAT) give the right answer on the contract the vault actually calls: 103 valid signatures accepted, 112 tampered ones rejected. One command, no key, no gas.
- **Assurance** ([details](https://github.com/ZhenYan1214/twinseal/blob/main/docs/assurance.md)): 100% line coverage on both contracts; 25 of 25 planted bugs caught by the tests (`node tools/mutation-test.mjs`); Slither runs in CI with all 11 findings triaged and no reentrancy finding on any payment path.

## User experience

- No wallet needed to try it; the home page opens with the three-step shared-defense scene, and every result comes with its transaction.
- Each refusal is shown in plain words ("that address isn't on your list").
- The owner's page generates the post-quantum key in the browser, makes and checks an encrypted backup before funding, then signs the mandate with the wallet.
- The audit log shows payments, refusals with reasons, held payments with approve, reject and reject-and-flag buttons, and a kill switch.

## Real-world utility

- **Who it's for:** agents that pay for things on their own: API calls and data (x402-style), compute, a team's recurring tools. Merchants need nothing new; they receive tUSD8 with a `ref` they can match to the order.
- **It gets better with every owner:** each owner's list and flag makes every other owner's agent safer and more useful. That is the reason for a wallet or agent platform to adopt a shared vault instead of writing its own.
- **Business model:** the contract stays open source. Wallets and agent platforms pay per active mandate for the service around it: alerts and one-tap approval for held payments, the audit dashboard, the Sentinel's record as a feed for risk teams, and integration support.
- **Path to mainnet** (QDay launches in February): an independent audit of the vault and the verifier port, held-payment alerts, guardian recovery with a time lock, then a deploy through QDay's mainnet builder program.

## Documentation

- README with the architecture, demo, quick start and contract addresses: https://github.com/ZhenYan1214/twinseal
- Full write-up (design, shared defense, safety, gas, business model, limits, roadmap): https://github.com/ZhenYan1214/twinseal/blob/main/docs/DETAILS.md
- The verifier port to Shanghai: https://github.com/ZhenYan1214/twinseal/blob/main/contracts/lib/ETHDILITHIUM/PORTING.md
- Model benchmark (96 runs, three models): https://github.com/ZhenYan1214/twinseal/blob/main/docs/llm-benchmark.md
- Scam campaigns against 100 owners: https://github.com/ZhenYan1214/twinseal/blob/main/docs/campaign-results.md
- Judging criteria, each mapped to evidence: https://github.com/ZhenYan1214/twinseal/blob/main/docs/JUDGING.md
- Assurance (Slither, coverage, mutation testing): https://github.com/ZhenYan1214/twinseal/blob/main/docs/assurance.md
- Agent Skill for Claude: https://github.com/ZhenYan1214/twinseal/blob/main/skills/twinseal-payments/SKILL.md · for any agent: https://twinseal.vercel.app/llms.txt and https://twinseal.vercel.app/.well-known/agent-card.json

## What I got wrong

- **I expected injected comments to fool Claude.** They fooled no model, in 60 runs. The real risk was a hacked shop page, which fooled it every time, so the demo and the numbers now lead with that.
- **My first pitch was spending caps.** Then I found the same caps in Base, Safe, MetaMask and other agent vaults. So I named them in the comparison and built what none of them do: shared defense.
- **The live demo failed on Aevum's public RPC.** Calls sometimes took longer than viem's 10-second default, so demo steps failed. Server calls now get 20 seconds per try with two retries; a retried send resends the same signed transaction, so it can't pay twice.

## Limits

- Testnet prototype. The ML-DSA-65 verifier (ZKNox's, and our port) is not audited.
- Vouches and flags count owner addresses, not people: fake owners can vouch only inside the small open-spending cap each owner signed, and a false flag never blocks a shop an owner listed.
- The vault checks where money goes, how much and which invoice, not whether an order is the right one.
- The model benchmark ran on a local chain with Aevum's rules, so its 96 runs cost nothing on the testnet; the attacks, shared defense and the public challenge run on Aevum testnet.
- Alice and Bob are demo owners; no outside users yet.

## What's next

- Weigh the Sentinel's standings by an owner's age, deposit or ERC-8004 identity, so made-up owners count for less.
- Let other vaults and wallets on QDay read and feed the same Sentinel.
- Pay through QDay's x402 facilitator, so any x402 shop can take mandate payments.
- Smart-account owners (ERC-1271) and paymaster-sponsored agents.
- Before real money: an independent audit, then a bug bounty.
