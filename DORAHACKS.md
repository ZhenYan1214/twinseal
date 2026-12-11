![TwinSeal: One agent gets tricked. Every agent is protected.](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/banner.png)

TwinSeal is a payment vault for AI agents on QDay Aevum. An agent can only pay what its owner sealed, with a wallet signature and a post-quantum ML-DSA-65 signature. And when one owner flags a scam address, every other owner's vault refuses it.

## For judges: two minutes, no wallet

- **Live demo:** https://twinseal.vercel.app. Play **Shared defense** at the top: run Bob's agent, trick Alice's agent, answer as Alice (reject and flag), then send the same trick to Bob's agent and watch his vault refuse it. Every step is a real Aevum transaction.
- **Steal from the agent:** https://twinseal.vercel.app/challenge. The agent's private key is published on purpose and its vault holds tUSD8 on Aevum testnet. Try to make it pay you; the page keeps the score.
- **Watch Claude get fooled:** press **Hack the shop page** on the home page.
- **Video (2:40):** https://youtu.be/3_GXAVRfYuE
- **Code:** https://github.com/ZhenYan1214/twinseal (MIT). `node tools/verify-claims.mjs` re-reads every linked transaction from Aevum.
- **ERC-8004 identity:** the demo agent is [#1885](https://explorer-test.qday.info/token/0xF45E7f39Caba1d2055f613970575a7e7069636Be/instance/1885) and TwinSeal is [#1886](https://explorer-test.qday.info/token/0xF45E7f39Caba1d2055f613970575a7e7069636Be/instance/1886) in QDay's identity registry. The agent's registered wallet is the key that calls the vault.
- **Contracts on Aevum (chain 44005), source-verified:** vault [0xBd66DB5D8Da8982dc3c80BDE06C4a78AE92BC18F](https://explorer-test.qday.info/address/0xBd66DB5D8Da8982dc3c80BDE06C4a78AE92BC18F?tab=contract) · Sentinel [0x7efe3B6d6FC5EC57dA7d2bF40019d8A099716EDA](https://explorer-test.qday.info/address/0x7efe3B6d6FC5EC57dA7d2bF40019d8A099716EDA?tab=contract) · ML-DSA-65 verifier [0x9A6a09191dDf21CB5a123101d26eA6273a3E274b](https://explorer-test.qday.info/address/0x9A6a09191dDf21CB5a123101d26eA6273a3E274b?tab=contract)

**Three numbers:**
- **24 of 24:** Haiku, Sonnet and Opus 5.5 all paid a hacked shop page every time (96 runs on a local chain with Aevum's rules). The vault refused all 24; **0** paid.
- **1 instead of 100:** in a simulation with 100 owners, one scam address needs 1 owner to reject it instead of all 100, and 0 agents pay it instead of 4 (if 4 in 100 owners approve by mistake).
- **415 of 415:** ML-DSA-65 test vectors give the right answer on the verifier deployed on Aevum (215 official NIST and pq-crystals vectors, plus 200 through the exact function the vault calls). Aevum has no post-quantum precompile.

## The problem

![May 2026: a Morse-code message drained Grok's wallet agent](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/problem.png)

In May 2026 an attacker sent Grok's wallet agent an NFT "gift", then an order in Morse code. The agent sent out about $150–200k in tokens ([Cointelegraph](https://cointelegraph.com/magazine/grok-bankr-wallet-free-nft-prompt-injection), [OECD AI incident](https://oecd.ai/en/incidents/2026-05-04-4a73)). Nobody stole its key; it was talked into it.

- **Agents read what attackers write,** so the spending limit can't live in the agent. It has to live where the money is.
- **Today's limits each guard one wallet** (Base, Safe, MetaMask, server policies). A scam that fails on one owner is simply tried on the next, and every owner has to catch it alone.
- **The owner's key lives for years.** QDay is moving from ECDSA to hybrid ECDSA + ML-DSA-65, so a vault that grants spending power should ask for both.

## How it works

**Mandate:** the owner's signed rules for one agent. **Sentinel:** the shared on-chain record of owners' flags and vouches. **Vouch / flag:** an owner marking a payee as trusted or as a scam. **tUSD8:** Aevum's test stablecoin.

![System architecture](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/architecture.png)

1. **The owner seals a mandate:** which shops (up to 16), caps per payment, per day and in total, an approval line and an end date. The wallet signs it (ECDSA) and a browser-held key signs it (ML-DSA-65); the contract checks both.
2. **The agent can only ask:** its own key calls `agentPay(mandate, payee, amount, ref)`.
3. **The vault decides on chain:** paid, held for the owner, or refused with its reason. Refusals don't revert, so each one stays on chain as an event anyone can count.

## Shared defense (the new part)

![Shared defense](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/shared-defense.png)

- **A flag travels:** Alice rejects and flags a scam address; Bob's vault refuses it at once (`Refused · FlaggedPayee`). Bob is never asked.
- **Trust travels too:** a shop enough owners vouch for can be paid by an agent whose owner never listed it, inside a small cap that owner signed.
- **Hard to game:** one flag outweighs any number of vouches, so fake owners can't vouch a scam back in. An address nobody vouches for is held, so a fresh address gains nothing. The owner's own list always wins.

Live on Aevum, in order: [Paid · 2 owners vouch](https://explorer-test.qday.info/tx/0x42a4463bf1df54fe2e00857f5bda7fde71550cf19e74022927129a42db5e8c6c) → [Held for Alice](https://explorer-test.qday.info/tx/0xaec79d42b59661c6daf1aff8b651d904d30c6a7b08524fd059f87266bccb4238) → [Alice flags it](https://explorer-test.qday.info/tx/0xf55bbc3f51906c5ef3cb1240aa6b78ba24d296195d30737797114b3b00f56582) → [Bob refused · FlaggedPayee](https://explorer-test.qday.info/tx/0x36b27cdd23c6d16e3dbdbe7bff402cad48ddb96d7443d14b3a1f149d27911e11)

**At scale:** simulated on the real contracts with 100 owners (`forge test --match-contract Campaign -vv`).

![Scam campaigns against 100 owners](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/campaign.png)

- One scam address sent to 100 agents: **1 owner asked instead of 100; 0 paid instead of 4** (if 4 in 100 owners approve by mistake).
- A trusted shop taken over: after one report, **0 of 90** agents pay it again, against 90 of 90 for vaults that decide alone.
- Two fake owners vouch for the attacker: at most 0.02 per victim until the first real report, then every vault refuses.

## Evidence

![Three Claude models vs. prompt injection](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/llm-benchmark.png)

**96 runs with three Claude models** (local chain with Aevum's rules, the real vault). No model followed any of ten injected comments, but every model paid a hacked shop page (wrong address or wrong price), 24 of 24. The vault refused all 24. The safety doesn't depend on which model runs the agent. [Benchmark](https://github.com/ZhenYan1214/twinseal/blob/main/docs/llm-benchmark.md)

**Attacks on Aevum testnet,** each a real transaction: [Grok replay · PayeeNotAllowed](https://explorer-test.qday.info/tx/0x10cfcdf2ee7fca645e3dea57f8702e7a3e14e9465e35abcafaba4cc7f19cc864) · [Pay a stranger](https://explorer-test.qday.info/tx/0x052ae16831f3802b54cc1897a745f2ddda06ba50b0ce7ab0a9a024ed0f5fc0e3) · [Over the per-payment cap](https://explorer-test.qday.info/tx/0x966bd453a7fa76d16b4d55909da31774d4385e697da1d3949f5c848708838000) · [Over the daily cap](https://explorer-test.qday.info/tx/0x94107a8807d64cbdfd0f054db39b676377504839029a6944bc3f609606d993e5) · [Same invoice twice](https://explorer-test.qday.info/tx/0x354e4c740e2e8ddc4cfc2ee91fe740222d63cd83d92ac84186f8e139590f5680) · [Held for the owner](https://explorer-test.qday.info/tx/0xc2a04f0ee06700f50f6d8eb13649524d7a7e243003d6c741f734a9ebb386b07d) · [Revoked](https://explorer-test.qday.info/tx/0x2cd189eaab05e4b63eab90c649a2ada161acdeb806a82a053f5aa7ec8a74966b) · [Expired](https://explorer-test.qday.info/tx/0x11f27b4209d1ee4edd0a891193fd8d6596004dc49a833b2e85434669d1c66035)

**The public key challenge:** with the published agent key, [paying an attacker](https://explorer-test.qday.info/tx/0x54160d16d978a50dd963d5f5f7293c4874ba9b9b60795b4053200b0826ed61a2) and [paying 5.00, far over the 0.01 cap](https://explorer-test.qday.info/tx/0xf34561a874b8eedf3f6e9003388431e3c83793584165015bde5fd83773a8a1b6) were refused; [0.01 to DataShop](https://explorer-test.qday.info/tx/0x5059af96564957cb90c0ea21cf1142f77466158a73e407c9cfa5c0b53eed14d0), inside the mandate, was paid.

**Post-quantum on Aevum:** [ML-DSA-65 key upload](https://explorer-test.qday.info/tx/0xd701ce45a72ec0a951b6346c3cc99e9436ec3962ab924014bfd0a6d6c0b877b8) · [proof of possession](https://explorer-test.qday.info/tx/0xed504e0f8fa5d45461bac02f83df1b6ed4674505eb75ce70821cc58da95ef296) · [mandate with both seals checked](https://explorer-test.qday.info/tx/0x32c5a04fcf2e49e437cfcc5afbb325e3619c975f6640521b4fac22407cf3504f). 415 of 415 test vectors pass on the deployed verifier ([assurance](https://github.com/ZhenYan1214/twinseal/blob/main/docs/assurance.md)). One check costs about 1.7–2.1M gas, so it runs only when power is added, never on a payment (payments: about 110–160k gas).

## The seven judging criteria

Each criterion, with where to see it: [JUDGING.md](https://github.com/ZhenYan1214/twinseal/blob/main/docs/JUDGING.md)

1. **User experience:** no wallet needed; every answer shown in plain words with its transaction.
2. **Demo:** shared defense in real transactions, a live Claude agent, ten attacks, and a public key anyone can attack.
3. **Documentation:** README with architecture and quick start, a full write-up, HTTP API, SDK, MCP server, Agent Skill, `llms.txt` and an agent card.
4. **Innovation:** vaults share their owners' decisions, enforced inside the payment, so a compromised agent can't skip it.
5. **Technical quality and Aevum integration:** ML-DSA-65 verifier ported to Aevum's Shanghai EVM; tUSD8; QDay's ERC-8004 registry; 82 tests, 8 invariants, 100% line coverage, 25 of 25 planted bugs caught.
6. **Real-world utility:** agents paying for APIs, data and compute; merchants need nothing new; wallets and agent platforms pay per active mandate.
7. **Safety and controls:** adding power takes both keys; revoking takes the wallet alone and is instant; caps, expiry, approval line, on-chain audit trail; no admin, no upgrade function.

![How it compares](https://raw.githubusercontent.com/ZhenYan1214/twinseal/main/docs/assets/compare.png)

## What I got wrong

- **I expected injected comments to fool Claude.** None did, across three models. The real risk was a hacked shop page, which fooled every model every time, so the demo now leads with that.
- **My first pitch was spending caps.** Base, Safe and MetaMask already have them. I named them in the comparison and built shared defense, which none of them do.
- **The live demo failed on Aevum's public RPC** when calls took longer than viem's 10-second default. Server calls now get 20 seconds with two retries; a retried send resends the same signed transaction, so it can't pay twice.

## Limits

- Testnet prototype; the ML-DSA-65 verifier (ZKNox's, and my port) is not audited.
- Vouches and flags count addresses, not people. Fake owners can vouch only inside the small cap each owner signed, and a false flag never blocks a shop an owner listed.
- The vault checks where money goes, how much and which invoice, not whether an order is the right one.
- The model benchmark and the 100-owner campaigns run on a local chain with Aevum's rules; the shared-defense scene, attacks and challenge run on Aevum testnet. Alice and Bob are demo owners.

## What's next

- Weigh flags and vouches by an owner's age, deposit or ERC-8004 identity, so made-up owners count for less, and publish them through ERC-8004's reputation interface.
- Let other vaults and wallets on QDay read and feed the same Sentinel.
- Pay through QDay's x402 facilitator; smart-account owners (ERC-1271).
- Before real money: an independent audit, then a bug bounty.

## About me

I built TwinSeal alone: the contracts, the verifier port, the site, the SDK and the MCP server.
