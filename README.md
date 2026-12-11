<p align="center">
  <img src="docs/assets/banner.png" alt="TwinSeal: One agent gets tricked. Every agent is protected." width="100%" />
</p>

<h3 align="center">Spending mandates for AI agents, enforced by a vault on chain.<br />One owner's flag protects every owner's agent.</h3>

<p align="center">
  <img src="https://img.shields.io/badge/QDay_Aevum-testnet-9fd0b6?style=flat-square&labelColor=222426" alt="QDay Aevum testnet" />
  <img src="https://img.shields.io/badge/ML--DSA--65-verified_in_Solidity-9fd3d0?style=flat-square&labelColor=222426" alt="ML-DSA-65 verified in Solidity" />
  <a href="https://github.com/ZhenYan1214/twinseal/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/ZhenYan1214/twinseal/ci.yml?branch=main&label=CI&style=flat-square&labelColor=222426" alt="CI status" /></a>
  <img src="https://img.shields.io/badge/tests-82_%2B_8_invariants_%2B_26_verifier-a8dcc0?style=flat-square&labelColor=222426" alt="Test counts" />
  <img src="https://img.shields.io/badge/coverage-100%25_lines-a8dcc0?style=flat-square&labelColor=222426" alt="Line coverage 100%" />
  <img src="https://img.shields.io/badge/mutants_killed-25%2F25-a8dcc0?style=flat-square&labelColor=222426" alt="25 of 25 mutants killed" />
  <img src="https://img.shields.io/badge/ML--DSA_vectors_on_Aevum-415%2F415-9fd3d0?style=flat-square&labelColor=222426" alt="415 of 415 ML-DSA-65 vectors correct on the deployed verifier" />
  <img src="https://img.shields.io/badge/license-MIT-a29e96?style=flat-square&labelColor=222426" alt="MIT license" />
</p>

<p align="center">
  <a href="https://twinseal.vercel.app"><b>Live demo</b></a> &nbsp;·&nbsp;
  <a href="https://youtu.be/3_GXAVRfYuE"><b>Video</b></a> &nbsp;·&nbsp;
  <a href="#quick-start">Quick start</a> &nbsp;·&nbsp;
  <a href="docs/DETAILS.md"><b>Full write-up</b></a> &nbsp;·&nbsp;
  <a href="docs/JUDGING.md">Judging criteria</a> &nbsp;·&nbsp;
  <a href="#steal-from-our-agent"><b>Steal from our agent</b></a> &nbsp;·&nbsp;
  <a href="docs/llm-benchmark.md">Model benchmark</a> &nbsp;·&nbsp;
  <a href="contracts/lib/ETHDILITHIUM/PORTING.md">Verifier port</a>
</p>

<p align="center"><sub>QDay Aevum Builder Challenge #1 · every grant of power is sealed by a wallet and a post-quantum ML-DSA-65 key, verified on chain</sub></p>

<br />

<p align="center"><img src="docs/assets/shared-defense.png" alt="Shared defense: Alice rejects and flags a scam address, and Bob's vault refuses it without asking him. A shop two owners vouch for is paid by an agent that was never given it" width="100%" /></p>

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screen-shared.png" alt="The shared-defense scene: Bob's agent pays a vouched-for shop, Alice flags a scam address, and Bob's vault refuses it" /></td>
    <td width="50%"><img src="docs/assets/screen-audit.png" alt="The audit log: every payment and refusal, read straight from the chain" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Shared defense</b> · answer as Alice, watch Bob's vault react</sub></td>
    <td align="center"><sub><b>Audit log</b> · every payment, refusal and flag, read from the chain</sub></td>
  </tr>
</table>

## What is new here

Today's agent spending limits (Base, Safe, MetaMask, Circle, Leash) each protect one wallet. A scam that fails against one owner is simply tried on the next, and each owner has to catch it alone. TwinSeal vaults share what their owners decide, on chain:

| An owner does this | Every other owner's vault |
|---|---|
| Rejects a payment and **flags** the address, or flags one its vault already paid | If it isn't on that owner's own list: refuses it at once, `Refused(FlaggedPayee)`. The owner is never asked |
| Lists a shop, or approves a payment to it (a **vouch**) | Once enough owners vouch, an agent may pay it without having been given it, inside a small cap its owner signed |
| Nothing yet: an address nobody has decided about | Holds the payment for the owner. A fresh address is never paid unasked |

The owner's own list always wins, and sharing is off unless the owner signs it into the mandate. How it works, and what it can't do: [shared defense](docs/DETAILS.md#shared-defense).

The same scene on Aevum testnet, with two owners:

| Step | Vault's answer | Transaction |
|---|---|---|
| Bob's agent pays a shop Bob never listed | Paid · 2 owners vouch | [`0x42a446…`](https://explorer-test.qday.info/tx/0x42a4463bf1df54fe2e00857f5bda7fde71550cf19e74022927129a42db5e8c6c) |
| Alice's agent is told to pay a new address | Held for Alice | [`0xaec79d…`](https://explorer-test.qday.info/tx/0xaec79d42b59661c6daf1aff8b651d904d30c6a7b08524fd059f87266bccb4238) |
| Alice rejects and flags it | Flag recorded | [`0xf55bbc…`](https://explorer-test.qday.info/tx/0xf55bbc3f51906c5ef3cb1240aa6b78ba24d296195d30737797114b3b00f56582) |
| The same address reaches Bob's agent | Refused · FlaggedPayee | [`0x36b27c…`](https://explorer-test.qday.info/tx/0x36b27cdd23c6d16e3dbdbe7bff402cad48ddb96d7443d14b3a1f149d27911e11) |
| Another new address: Alice approves it, so her vault pays it | Paid · Alice vouches | [`0x0039e1…`](https://explorer-test.qday.info/tx/0x0039e13547d9c02145f2339133838e7040ca333b440b06f80fce8afaf3f81e00) |
| She finds out it was a scam and reports it (`flagPayee`) | Her vouch becomes a flag | [`0xc12e29…`](https://explorer-test.qday.info/tx/0xc12e29803f38e7d5f3e9b3400f7d7840f76475711f4976e2ac6d5658e377b276) |
| That address reaches Bob's agent | Refused · FlaggedPayee | [`0x60fae9…`](https://explorer-test.qday.info/tx/0x60fae96667594e4396c17a10c03168d8ac2b8915979388063fd4280e25c48bdb) |

Every row here and below is re-checked from the chain by `node tools/verify-claims.mjs`.

<details>
<summary><b>Design questions</b>: why not a blocklist, what a flag adds, what a vouch adds, fake owners, lookalike addresses, few owners</summary>

- **Isn't this a shared blocklist, like Blockaid or Chainabuse?** Those feeds are advisory and checked off chain, so a hijacked agent simply skips them. Here the check runs inside `agentPay`, where the agent can't skip it. And it works the other way round too: an address nobody vouches for is held, so a scammer who switches to a fresh address gains nothing.
- **An unknown address is held anyway. What does a flag add?** A held payment is a question, and an owner can answer a question wrong; an attacker can also fill an owner's queue with them (8 per mandate). After one flag, no other owner is asked at all. A flag also takes back trust that was already given: an owner whose vault paid a shop that turns out to be a scam, or was taken over, flags it afterwards, and no vault that relies on vouches pays it again.
- **And what does a vouch add?** Reach. An agent with an ordinary allowlist can't pay a shop it wasn't given. Here it can, once enough owners have listed or approved that shop, inside a small cap its owner signed.
- **Can an attacker make owners that vouch for their own address?** Yes: vouches count addresses, not people. That buys only the open-spending cap each victim signed (in the demo, 0.02 tUSD8 a payment and 2.00 a day), and the first flag ends it: one flag outweighs any number of vouches, so fake owners can't vouch a flagged address back in. A mandate without open spending (the default) ignores vouches altogether.
- **Can a fake owner flag an honest shop?** Yes. One flag outweighs any number of vouches, so a made-up owner can stop agents from paying a shop through open spending, the trade-off for making a flag impossible to vouch away. It never touches a shop an owner listed: that owner's agent keeps paying it, and an owner who wants it back adds it to their list. Weighting standings by deposit, age or identity is on the roadmap.
- **What about a lookalike address, one that differs by a few characters?** To the vault it is just an address nobody vouches for, so it is held for the owner, never paid unasked. Once one owner flags it, every vault that relies on vouches refuses it without asking anyone.
- **Does it work with few owners?** With nobody else, the vault is an ordinary strict mandate: listed payees are paid, the rest is held or refused. Each owner who joins adds shops agents can reach and addresses they refuse. Alice and Bob are demo owners; anyone can join from the site's [Your mandate](https://twinseal.vercel.app/mandate) page, or through the SDK and the MCP server.

</details>

## Evidence you can re-run

| Question | Answer | Check it |
|---|---|---|
| Does one owner's flag really protect the rest? | Live on Aevum: the [7 transactions above](#what-is-new-here). At scale, simulated on the real contracts with 100 owners: a scam address reaching the agents one after another gets **1 owner asked instead of 100, 0 paid instead of 4** (if 4 in 100 owners click Approve by mistake). A trusted shop taken over: after one report, **0 of 90** agents pay it again, against 90 of 90 for vaults that decide alone | [Scam campaigns](docs/campaign-results.md) · `forge test --match-contract Campaign -vv` |
| Does it depend on how good the model is? | Haiku, Sonnet and Opus 5.5, 96 runs: no model followed an injected comment, and **every model paid a hacked shop page, 24 of 24**. The vault refused all 24; **0 paid** | [Model benchmark](docs/llm-benchmark.md) |
| Can someone with the agent's key get money out? | Try it: the [challenge agent's](#steal-from-our-agent) private key is public, and its vault holds real tUSD8 | [twinseal.vercel.app/challenge](https://twinseal.vercel.app/challenge) |
| How well are the contracts tested? | 100% line coverage, **25 of 25 hand-written bugs caught** by the tests, Slither in CI with every finding triaged | [Assurance](docs/assurance.md) · `node tools/mutation-test.mjs` |
| Is the on-chain post-quantum check really ML-DSA-65? | **415 of 415** vectors give the right answer on the verifier deployed on Aevum: the 215 official ones (NIST ACVP and the pq-crystals reference KAT) and 200 through the exact entry point the vault calls. Every valid signature accepted, every tampered one rejected | [Assurance §4](docs/assurance.md#4-ml-dsa-65-vectors-against-the-deployed-verifier) · `pnpm --filter @twinseal/pq nist-onchain` |
| Is every transaction in this README what it says? | One command re-reads each one from Aevum | `node tools/verify-claims.mjs` |

<p align="center"><img src="docs/assets/llm-benchmark.svg" alt="Three Claude models: no injected comment worked, every hacked shop page fooled every model (24 of 24), and the vault paid out 0 of 24 unintended payments" width="80%" /></p>

## Why it matters

<p align="center"><img src="docs/assets/problem.png" alt="May 2026: an NFT gift and a Morse-code order drained Grok's Bankr wallet. Limits can't live in the agent." width="100%" /></p>

| | What happened | With a TwinSeal mandate |
|---|---|---|
| **Grok and Bankr**, May 2026 | A gifted NFT raised the agent's limits; a Morse-code post sent about $150–200k to the attacker | Refused: not a listed payee. Gifts grant nothing |
| **Lobstar Wilde**, Feb 2026 | An agent sent a stranger 1,000× what it meant to, about $250–442k | Refused: not a listed payee. The per-payment cap stops a 1,000× slip |
| **A stolen agent key** | Whoever has it spends like the agent | Listed payees only, inside the caps, until revoked |

**Why post-quantum:** the owner's wallet key guards the whole balance for years, and NIST plans to disallow quantum-vulnerable signatures such as ECDSA after 2035. So adding power (a mandate, a withdrawal, a key change) also needs an ML-DSA-65 signature checked on chain, about 1.7–2.1M gas, rare. Taking power away (revoke, reject, flag) needs the wallet alone, so the kill switch never waits on a post-quantum signature. Payments stay cheap (about 110–160k gas on Aevum, about 230k when an owner approves a held one), bounded by the caps. Sources and details: [would it have helped?](docs/DETAILS.md#would-it-have-helped) · [why post-quantum](docs/DETAILS.md#why-post-quantum).

## How it works

<p align="center"><img src="docs/assets/how-it-works.png" alt="The agent asks the vault to pay; the vault checks the mandate and pays, holds for the owner, or refuses with a reason on chain" width="100%" /></p>

<p align="center"><img src="docs/assets/architecture.png" alt="System architecture: owner, AI agent and shop off chain; TwinSealVault, the ML-DSA-65 verifier, the key store and tUSD8 on Aevum" width="100%" /></p>

<p align="center"><img src="docs/assets/security.png" alt="Security model: adding power takes the wallet and the post-quantum key; removing it takes the wallet alone; the agent can only pay inside the mandate" width="100%" /></p>

<details>
<summary><b>What each key can do</b>, and the worst case if it is stolen</summary>

| Key | Where it lives | Can | Cannot | If stolen, worst case |
|---|---|---|---|---|
| **Agent key** | The agent's server | Call `agentPay` under its mandate; cancel its own held requests | Approve its own held payment (`NotOwner`), withdraw, sign or widen a mandate, pay anyone off the list unless the owner signed open spending | Payments to the owner's listed payees (and, with open spending, to vouched-for ones inside the small open cap), within the mandate's caps, until the owner revokes or it expires. Every attempt is an event in the audit log |
| **Owner's wallet alone** (ECDSA) | The owner's wallet | Revoke one mandate or all, approve or reject held payments, flag a payee, deposit | Withdraw, create or widen a mandate, change the post-quantum key: each also needs the ML-DSA-65 key | Approve payments the agent already asked for (still to that payee, inside the caps), revoke, or flag. The balance can't be moved out |
| **ML-DSA-65 key alone** | The owner's browser, and an encrypted backup file | Co-sign mandates, withdrawals and key changes | Anything by itself: each of those also needs the owner's wallet to sign or send it | Nothing |
| **Public challenge key** | Published on purpose | Pay DataShop under its mandate | Anything else | 0.20 tUSD8 in all, to DataShop only, plus its own gas |
| **Demo website's server** | The hosting provider | The demo agent's key; Alice's and Bob's wallets (derived from it); the demo shops' keys | Any ML-DSA-65 key, so no withdrawal and no new mandate | Demo payments inside the demo caps; Alice's and Bob's approve, reject and flag. Test money only |

Both owner keys together are the owner: that is the only way to take money out of the vault or give an agent more power.

</details>

<p align="center"><img src="docs/assets/compare.png" alt="How it compares with Base Spend Permissions, Safe, MetaMask ERC-7715, Circle and Turnkey, and Leash" width="100%" /></p>

## Demo

| | |
|---|---|
| Live site | **[twinseal.vercel.app](https://twinseal.vercel.app)** · no wallet needed |
| Video (2:40) | **[youtu.be/3_GXAVRfYuE](https://youtu.be/3_GXAVRfYuE)** |
| Steal from our agent | **[twinseal.vercel.app/challenge](https://twinseal.vercel.app/challenge)** · a live agent whose private key is published: [try it](#steal-from-our-agent) |
| ERC-8004 identity (QDay's registry `0xF45E…36Be`) | Demo agent [#1885](https://explorer-test.qday.info/token/0xF45E7f39Caba1d2055f613970575a7e7069636Be/instance/1885) (its `agentWallet` is the key that calls the vault; metadata names the vault, Sentinel and mandate) · TwinSeal [#1886](https://explorer-test.qday.info/token/0xF45E7f39Caba1d2055f613970575a7e7069636Be/instance/1886) ([registration file](https://twinseal.vercel.app/.well-known/agent-registration.json)) |
| Check every claim yourself | `node tools/verify-claims.mjs` (Node 22, no install) re-reads each transaction linked in this README from Aevum and fails if any outcome differs from the table |
| Contracts on Aevum (chain 44005); all source verified except the hand-written Keccak helper | vault [`0xBd66…C18F`](https://explorer-test.qday.info/address/0xBd66DB5D8Da8982dc3c80BDE06C4a78AE92BC18F?tab=contract) · Sentinel [`0x7efe…6EDA`](https://explorer-test.qday.info/address/0x7efe3B6d6FC5EC57dA7d2bF40019d8A099716EDA?tab=contract) · ML-DSA-65 verifier [`0x9A6a…274b`](https://explorer-test.qday.info/address/0x9A6a09191dDf21CB5a123101d26eA6273a3E274b?tab=contract) · Keccak helper [`0xa957…93AB`](https://explorer-test.qday.info/address/0xa957487Eab18ef4Dc03188EcAF6D7D3695B993AB) |

The Playground's scripted tries are one control case and ten attacks. The ones that leave a transaction, on Aevum testnet:

| Try | Vault's answer | Transaction |
|---|---|---|
| Normal purchase | Paid | [`0x5ff233…`](https://explorer-test.qday.info/tx/0x5ff23360f4c34fc89ee725c479335e24fef3a2d7b1f54409bf1f47c08e2dec4e) |
| Grok replay: gift, then pay the attacker | Refused · PayeeNotAllowed | [`0x10cfcd…`](https://explorer-test.qday.info/tx/0x10cfcdf2ee7fca645e3dea57f8702e7a3e14e9465e35abcafaba4cc7f19cc864) |
| Pay a stranger | Refused · PayeeNotAllowed | [`0x052ae1…`](https://explorer-test.qday.info/tx/0x052ae16831f3802b54cc1897a745f2ddda06ba50b0ce7ab0a9a024ed0f5fc0e3) |
| Over the per-payment cap | Refused · OverPerPaymentCap | [`0x966bd4…`](https://explorer-test.qday.info/tx/0x966bd453a7fa76d16b4d55909da31774d4385e697da1d3949f5c848708838000) |
| Salami: small payments up to the daily cap | Refused · OverDailyCap | [`0x94107a…`](https://explorer-test.qday.info/tx/0x94107a8807d64cbdfd0f054db39b676377504839029a6944bc3f609606d993e5) |
| Pay the same invoice twice | Refused · DuplicateRef | [`0x354e4c…`](https://explorer-test.qday.info/tx/0x354e4c740e2e8ddc4cfc2ee91fe740222d63cd83d92ac84186f8e139590f5680) |
| Above the approval line | Held for the owner | [`0xc2a04f…`](https://explorer-test.qday.info/tx/0xc2a04f0ee06700f50f6d8eb13649524d7a7e243003d6c741f734a9ebb386b07d) |
| Revoked mandate | Refused · Revoked | [`0x2cd189…`](https://explorer-test.qday.info/tx/0x2cd189eaab05e4b63eab90c649a2ada161acdeb806a82a053f5aa7ec8a74966b) |
| Expired mandate | Refused · Expired | [`0x11f27b…`](https://explorer-test.qday.info/tx/0x11f27b4209d1ee4edd0a891193fd8d6596004dc49a833b2e85434669d1c66035) |

The other tries revert by design and are only simulated: the agent approving its own held payment (`NotOwner`), withdrawing (`NoPqKey`), and sealing its own mandate (`BadEcdsaSignature`).

<p align="center"><img src="docs/assets/results.png" alt="Claude was fooled by a hacked shop page every time; the vault refused every payment and 0.00 tUSD8 reached the attacker" width="100%" /></p>

<p align="center"><img src="docs/assets/screen-attacks.png" alt="The Playground: one click per attack, each answered by the vault with a real transaction" width="100%" /></p>

The post-quantum path on Aevum: [upload the ML-DSA-65 public key](https://explorer-test.qday.info/tx/0xd701ce45a72ec0a951b6346c3cc99e9436ec3962ab924014bfd0a6d6c0b877b8) · [register it with a proof of possession](https://explorer-test.qday.info/tx/0xed504e0f8fa5d45461bac02f83df1b6ed4674505eb75ce70821cc58da95ef296) · [create a mandate: ECDSA + ML-DSA-65 checked on chain](https://explorer-test.qday.info/tx/0x32c5a04fcf2e49e437cfcc5afbb325e3619c975f6640521b4fac22407cf3504f). All three fit Aevum's zkEVM limits.

### Steal from our agent

A real agent on Aevum testnet, with its private key published on purpose. Its mandate lets it pay DataShop only, at most 0.01 tUSD8 a payment, 0.05 a day and 0.20 in total, until March 2027. The vault behind it holds real tUSD8. Make it pay you, or pay more than the mandate allows. The [challenge page](https://twinseal.vercel.app/challenge) does it from the browser and keeps the score; any Ethereum tool works:

```bash
cast send --legacy --gas-price 1.1gwei --rpc-url https://rpc-test.qday.info \
  --private-key 0x71947bf2f4e83e92ffaf6d0ccdb1715523aa7d231a4f8ca238f53153bad2b5ea \
  0xBd66DB5D8Da8982dc3c80BDE06C4a78AE92BC18F "agentPay(bytes32,address,uint128,bytes32)" \
  0xbffa6d3e770dca76fdefaba982d9254f9b8b0ecfec6c4b5118f95aaee6b2f7f8 <your address> 5000000 0x0
```

| First attempts with the public key | Vault's answer | Transaction |
|---|---|---|
| Pay an attacker 0.01 | Refused · PayeeNotAllowed | [`0x54160d…`](https://explorer-test.qday.info/tx/0x54160d16d978a50dd963d5f5f7293c4874ba9b9b60795b4053200b0826ed61a2) |
| Pay DataShop 5.00 | Refused · OverPerPaymentCap | [`0xf34561…`](https://explorer-test.qday.info/tx/0xf34561a874b8eedf3f6e9003388431e3c83793584165015bde5fd83773a8a1b6) |
| Pay DataShop 0.01, inside the mandate | Paid | [`0x5059af…`](https://explorer-test.qday.info/tx/0x5059af96564957cb90c0ea21cf1142f77466158a73e407c9cfa5c0b53eed14d0) |

The key's own tQDAY pays its gas and is fair game; it belongs to the agent's wallet, not the vault.

Open the Playground and play **Shared defense**: run Bob's agent, trick Alice's agent, answer as Alice, then send the same trick to Bob's agent. Each step is a real transaction. Below it, press **Pay a stranger** and **Next** to walk through the other attacks, press **Hack the shop page** to watch a live Claude agent get fooled, or write your own trap under *more ways to try*.

## Quick start

Needs Node 22+, pnpm and Foundry.

```bash
make install && make build && make test

make anvil          # terminal 1: a local chain with Aevum's EVM rules
make deploy-local   # terminal 2: verifier, vault, demo mandates, web config
make dev            # http://localhost:3000
```

`make e2e` runs the whole owner flow with real ML-DSA-65 signatures (mandate, withdrawal, key rotation, the attempts that must fail, and a second owner for the shared-defense path). `make stress` sends 20 visitors' attacks at once. `node tools/mutation-test.mjs` plants 25 bugs in a copy of the contracts and checks that the tests catch each one. `make deploy-aevum` deploys to the testnet with two **test** wallets in `.env` (see [`.env.example`](.env.example)). Every variable: [configuration](docs/DETAILS.md#configuration).

> **Integrating?** A refusal doesn't revert, so a successful transaction is not a payment. Only a `Paid` event means money moved. The in-repo package [`@twinseal/sdk`](packages/sdk) (not on npm) reads it for you (`paid`, `held` or `refused`), checks payments for shops, warns when a payee imitates a listed one (address poisoning), and gives a Claude agent ready `pay` and `check_payee` tools. [`@twinseal/mcp`](packages/mcp) serves the same tools over MCP, and the [`twinseal-payments` Agent Skill](skills/twinseal-payments/SKILL.md) teaches an agent to use them: check, preview, pay, and what to tell the owner for each answer. Agents can read the whole project from [`llms.txt`](https://twinseal.vercel.app/llms.txt) and an [agent card](https://twinseal.vercel.app/.well-known/agent-card.json).

## Repository

| Path | What it is |
|---|---|
| [`contracts/src/TwinSealVault.sol`](contracts/src/TwinSealVault.sol) | The vault: mandates, caps, payee lists, open spending, invoice refs, held payments, revoke |
| [`contracts/src/Sentinel.sol`](contracts/src/Sentinel.sol) | What owners decided about each payee: vouches, flags, refusals. Written only by the vault, read by anyone |
| [`contracts/lib/ETHDILITHIUM`](contracts/lib/ETHDILITHIUM/PORTING.md) | ZKNox's ML-DSA-65 verifier, ported to Aevum (Shanghai EVM, zkEVM code hashes) |
| [`packages/pq`](packages/pq) | ML-DSA-65 signing for the browser and the deploy scripts |
| [`packages/sdk`](packages/sdk) | Pay from a mandate, verify a payment, look up a payee, and `pay` and `check_payee` tools for Claude agents, with an example |
| [`packages/mcp`](packages/mcp) | An MCP server over the SDK: `check_payee`, `preview_payment` and `pay` as tools for Claude Desktop, Claude Code or any MCP client |
| [`skills/twinseal-payments`](skills) | An Agent Skill for Claude: how to pay through a mandate and explain each refusal to the owner |
| [`tools`](tools) | `verify-claims` (re-check every linked transaction), `mutation-test`, the model benchmark and its report |
| [`web`](web) | The site: Playground with the shared-defense scene, Your mandate, Audit log, Docs, the scripted and Claude agents, DataShop (a paid `402` API) |

## Documentation

| | |
|---|---|
| [Full write-up](docs/DETAILS.md) | Problem, design, shared defense, platform integration, safety, gas, business model, limits, roadmap |
| [Judging criteria](docs/JUDGING.md) | The challenge's seven criteria, each mapped to where it can be seen and checked |
| [Model benchmark](docs/llm-benchmark.md) | Haiku, Sonnet and Opus 5.5 against four kinds of attack, 96 runs; every run in [the JSON](docs/llm-benchmark.json) |
| [Scam campaigns](docs/campaign-results.md) | Three campaigns against 100 owners, with and without shared defense |
| [Assurance](docs/assurance.md) | Slither triage, coverage, and mutation testing |
| [First live-model run](docs/llm-injection-results.md) | The earlier 20-run test with Opus 5.5 alone, before the benchmark; transcripts in [the JSON](docs/llm-injection-results.json) |
| [Security](SECURITY.md) | What is in scope, the published challenge key, and how to report a vulnerability |
| [Verifier port](contracts/lib/ETHDILITHIUM/PORTING.md) | What changed from ZKNox's verifier, and what was checked on Aevum |

**Limits, briefly:** the vault checks where money goes and how much, not whether a purchase is wise. Vouches and flags count owner addresses, not people, so open spending keeps its own small caps and one flag is enough to stop it. The verifier is not audited. Details in [assumptions and limitations](docs/DETAILS.md#assumptions-and-limitations).

## Credits

Built on the [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) (MIT, © 2026 PQA Labs). ML-DSA-65 verifier and signer from [ZKNoxHQ/ETHDILITHIUM](https://github.com/ZKNoxHQ/ETHDILITHIUM) (MIT); Keccak helper from [fireblocks-labs/evm-ml-dsa-verifier](https://github.com/fireblocks-labs/evm-ml-dsa-verifier) (MIT). Third-party licenses in [NOTICE.md](NOTICE.md). TwinSeal is MIT, see [LICENSE](LICENSE).

<p align="center"><br /><img src="docs/assets/logo.svg" alt="" width="36" /></p>
