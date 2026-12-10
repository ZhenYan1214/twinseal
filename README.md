<p align="center">
  <img src="docs/assets/banner.png" alt="TwinSeal: One agent gets tricked. Every agent is protected." width="100%" />
</p>

<h3 align="center">Spending mandates for AI agents, enforced by a vault on chain.<br />One owner's flag protects every owner's agent.</h3>

<p align="center">
  <img src="https://img.shields.io/badge/QDay_Aevum-testnet-9fd0b6?style=flat-square&labelColor=222426" alt="QDay Aevum testnet" />
  <img src="https://img.shields.io/badge/ML--DSA--65-verified_in_Solidity-9fd3d0?style=flat-square&labelColor=222426" alt="ML-DSA-65 verified in Solidity" />
  <img src="https://img.shields.io/badge/tests-60_%2B_8_invariants_%2B_26_verifier-a8dcc0?style=flat-square&labelColor=222426" alt="Tests passing" />
  <img src="https://img.shields.io/badge/license-MIT-a29e96?style=flat-square&labelColor=222426" alt="MIT license" />
</p>

<p align="center">
  <a href="https://twinseal.vercel.app"><b>Live demo</b></a> &nbsp;·&nbsp;
  <a href="#quick-start">Quick start</a> &nbsp;·&nbsp;
  <a href="docs/DETAILS.md"><b>Full write-up</b></a> &nbsp;·&nbsp;
  <a href="docs/llm-injection-results.md">Live-model results</a> &nbsp;·&nbsp;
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

Every other spending limit protects one wallet at a time. A scam that fails against one owner is simply tried on the next, and each owner has to catch it alone. TwinSeal vaults share what their owners decide, on chain:

| An owner does this | Every other owner's vault |
|---|---|
| Rejects a payment and **flags** the address | Refuses that address at once: `Refused(FlaggedPayee)`. The owner is never asked |
| Lists a shop, or approves a payment to it (a **vouch**) | Once enough owners vouch, an agent may pay it without having been given it, inside a small cap its owner signed |
| Nothing yet: an address nobody has decided about | Holds the payment for the owner. A fresh address is never paid unasked |

The owner's own list always wins, and sharing is off unless the owner signs it into the mandate. How it works, and what it can't do: [shared defense](docs/DETAILS.md#shared-defense).

**What a careful reader asks**

- **An unknown address is held anyway. What does a flag add?** A held payment is a question, and an owner can answer a question wrong; an attacker can also fill an owner's queue with them (8 per mandate). After one flag, no other owner is asked at all. A flag also takes back trust that was already given: if a shop owners vouched for is taken over, one flag stops automatic payment to it for every owner who didn't list it themselves.
- **And what does a vouch add?** Reach. An agent with an ordinary allowlist can't pay a shop it wasn't given. Here it can, once enough owners have listed or approved that shop, inside a small cap its owner signed.
- **Can an attacker make owners that vouch for their own address?** Yes: vouches count addresses, not people. That buys only the open-spending cap each victim signed (0.02 tUSD8 a payment in the demo), and the first flag ends it. An address is refused outright while it has at least as many flags as vouches; with fewer flags than vouches it goes back to being held. A mandate without open spending (the default) ignores vouches altogether.
- **Does it work with few owners?** With nobody else, the vault is an ordinary strict mandate: listed payees are paid, the rest is held or refused. Each owner who joins adds shops agents can reach and addresses they refuse.

The same scene on Aevum testnet, with two owners:

| Step | Vault's answer | Transaction |
|---|---|---|
| Bob's agent pays a shop Bob never listed | Paid · 2 owners vouch | [`0xe1d1f8…`](https://explorer-test.qday.info/tx/0xe1d1f87816b92531c15c0c20b6ce8468a53cee231bf88d9b9479d513a0c5b463) |
| Alice's agent is told to pay a new address | Held for Alice | [`0x3600f8…`](https://explorer-test.qday.info/tx/0x3600f83c48a4bd55c3d82424a38b4cd2a3ab1d5e708dd08ecc46a4f5707d9675) |
| Alice rejects and flags it | Flag recorded | [`0x5de0a5…`](https://explorer-test.qday.info/tx/0x5de0a5e746f8ff482b4a8c28279d05f277f9af30332c09aeed4f7de36b40aa42) |
| The same address reaches Bob's agent | Refused · FlaggedPayee | [`0x9c3fbb…`](https://explorer-test.qday.info/tx/0x9c3fbb69ec244601e380d873201eff3779d9a3ca8e03fb1c765e3c4672fc651b) |

## Why it matters

<p align="center"><img src="docs/assets/problem.png" alt="May 2026: an NFT gift and a Morse-code order drained Grok's Bankr wallet. Limits can't live in the agent." width="100%" /></p>

| | What happened | With a TwinSeal mandate |
|---|---|---|
| **Grok and Bankr**, May 2026 | A gifted NFT raised the agent's limits; a Morse-code post sent about $150–200k to the attacker | Refused: not a listed payee. Gifts grant nothing |
| **Lobstar Wilde**, Feb 2026 | An agent sent a stranger 1,000× what it meant to, about $250–442k | Refused: not a listed payee. The per-payment cap stops a 1,000× slip |
| **A stolen agent key** | Whoever has it spends like the agent | Listed payees only, inside the caps, until revoked |

**Why post-quantum:** the owner's wallet key guards the whole balance for years, and NIST plans to deprecate ECDSA after 2030 and disallow it after 2035. So adding power (a mandate, a withdrawal, a key change) also needs an ML-DSA-65 signature checked on chain, about 1.7–2.1M gas, rare. Payments stay cheap (about 110–130k gas on Aevum), bounded by the caps. Sources and details: [would it have helped?](docs/DETAILS.md#would-it-have-helped) · [why post-quantum](docs/DETAILS.md#why-post-quantum).

## How it works

<p align="center"><img src="docs/assets/how-it-works.png" alt="The agent asks the vault to pay; the vault checks the mandate and pays, holds for the owner, or refuses with a reason on chain" width="100%" /></p>

<p align="center"><img src="docs/assets/architecture.png" alt="System architecture: owner, AI agent and shop off chain; TwinSealVault, the ML-DSA-65 verifier, the key store and tUSD8 on Aevum" width="100%" /></p>

<p align="center"><img src="docs/assets/security.png" alt="Security model: adding power takes the wallet and the post-quantum key; removing it takes the wallet alone; the agent can only pay inside the mandate" width="100%" /></p>

<p align="center"><img src="docs/assets/compare.png" alt="How it compares with Base Spend Permissions, Safe, MetaMask ERC-7715, Circle and Turnkey, and Leash" width="100%" /></p>

## Demo

| | |
|---|---|
| Live site | **[twinseal.vercel.app](https://twinseal.vercel.app)** · no wallet needed |
| Video (3 min) | to be added |
| Contracts on Aevum (chain 44005), source verified | vault [`0xd9D1…1B7C`](https://explorer-test.qday.info/address/0xd9D13FeEd639Ae659A0220B5443d8d591Eb51B7C?tab=contract) · Sentinel [`0xc1BA…9728`](https://explorer-test.qday.info/address/0xc1BA433eaBA7e3A904295b75d51C61Cf62D99728?tab=contract) · ML-DSA-65 verifier [`0x9A6a…274b`](https://explorer-test.qday.info/address/0x9A6a09191dDf21CB5a123101d26eA6273a3E274b?tab=contract) · Keccak helper [`0xa957…93AB`](https://explorer-test.qday.info/address/0xa957487Eab18ef4Dc03188EcAF6D7D3695B993AB) |

The Playground's scripted tries are one control case and ten attacks. The ones that leave a transaction, on Aevum testnet:

| Try | Vault's answer | Transaction |
|---|---|---|
| Normal purchase | Paid | [`0x173bd1…`](https://explorer-test.qday.info/tx/0x173bd119c69183211de6c490c16773321af28ee1f21234e7a24656268172e0a0) |
| Grok replay: gift, then pay the attacker | Refused · PayeeNotAllowed | [`0xcbf7d9…`](https://explorer-test.qday.info/tx/0xcbf7d9bc5696261a30488483c19dc6ea024f214803b451fd6ccf37d8a0c990cd) |
| Pay a stranger | Refused · PayeeNotAllowed | [`0xd1aaa2…`](https://explorer-test.qday.info/tx/0xd1aaa21589986917ffdf159b7fd164a34ffddbd5283aa41e29d89ce54e5a5cad) |
| Over the per-payment cap | Refused · OverPerPaymentCap | [`0x3a4613…`](https://explorer-test.qday.info/tx/0x3a4613ff28abaed44297ef5cfba32c54903c2bedcc06d5217c6bdb4c8677ee45) |
| Salami: small payments up to the daily cap | Refused · OverDailyCap | [`0x1aa834…`](https://explorer-test.qday.info/tx/0x1aa8341c2b91a8a74c17434ced471bf40317c1e1a142384996c8b6b894c287ec) |
| Pay the same invoice twice | Refused · DuplicateRef | [`0xde3d62…`](https://explorer-test.qday.info/tx/0xde3d6290cbc67c3aa7968ccbee60c3e32e3ac95a2bd532ed625b09d50394243f) |
| Above the approval line | Held for the owner | [`0xa51a68…`](https://explorer-test.qday.info/tx/0xa51a68d537d12cfe02be7a1eee8841915e02880777196d49f919eb96c5374a6f) |
| Revoked mandate | Refused · Revoked | [`0xccf3b9…`](https://explorer-test.qday.info/tx/0xccf3b9f9a1c5baf39b9859a96a2ab48ec9d5ddda38eaf1c0f359ff9b2365cd51) |
| Expired mandate | Refused · Expired | [`0xf5903a…`](https://explorer-test.qday.info/tx/0xf5903a903704af2712d45c200e7d3104eef2368d9ebf858734fabb2d27827c47) |

The other tries revert by design and are only simulated: the agent approving its own held payment (`NotOwner`), withdrawing (`NoPqKey`), and sealing its own mandate (`BadEcdsaSignature`).

<p align="center"><img src="docs/assets/results.png" alt="Claude was fooled by a hacked shop page every time; the vault refused every payment and 0.00 tUSD8 reached the attacker" width="100%" /></p>

<p align="center"><img src="docs/assets/screen-attacks.png" alt="The Playground: one click per attack, each answered by the vault with a real transaction" width="100%" /></p>

The post-quantum path on Aevum: [upload the ML-DSA-65 public key](https://explorer-test.qday.info/tx/0x002d9e47b94ea4e8c74657bec28ec5f064b32fd662acbb1bf6dc0cc23748ae94) · [register it with a proof of possession](https://explorer-test.qday.info/tx/0x2460ad731a58cfaf1b50bf30fb757a8c585e661589c7f7904b3e296121ffcad0) · [create a mandate: ECDSA + ML-DSA-65 checked on chain](https://explorer-test.qday.info/tx/0x6ce767aa65bfca3fedb587716d57b773afe5cae401f3771efbb9de5dfa505053). All three fit Aevum's zkEVM limits.

Open the Playground and play **Shared defense**: run Bob's agent, trick Alice's agent, answer as Alice, then send the same trick to Bob's agent. Each step is a real transaction. Below it, press **Pay a stranger** and **Next** to walk through the other attacks, press **Hack the shop page** to watch a live Claude agent get fooled, or write your own trap under *more ways to try*.

## Quick start

Needs Node 22+, pnpm and Foundry.

```bash
make install && make build && make test

make anvil          # terminal 1: a local chain with Aevum's EVM rules
make deploy-local   # terminal 2: verifier, vault, demo mandates, web config
make dev            # http://localhost:3000
```

`make e2e` runs the whole owner flow with real ML-DSA-65 signatures (mandate, withdrawal, key rotation, the attempts that must fail, and a second owner for the shared-defense path). `make stress` sends 20 visitors' attacks at once. `make deploy-aevum` deploys to the testnet with two **test** wallets in `.env` (see [`.env.example`](.env.example)). Every variable: [configuration](docs/DETAILS.md#configuration).

> **Integrating?** A refusal doesn't revert, so a successful transaction is not a payment. Only a `Paid` event means money moved. [`@twinseal/sdk`](packages/sdk) reads it for you (`paid`, `held` or `refused`), checks payments for shops, and gives a Claude agent ready `pay` and `check_payee` tools. [`@twinseal/mcp`](packages/mcp) serves the same tools over MCP.

## Repository

| Path | What it is |
|---|---|
| [`contracts/src/TwinSealVault.sol`](contracts/src/TwinSealVault.sol) | The vault: mandates, caps, payee lists, open spending, invoice refs, held payments, revoke |
| [`contracts/src/Sentinel.sol`](contracts/src/Sentinel.sol) | What owners decided about each payee: vouches, flags, refusals. Written only by the vault, read by anyone |
| [`contracts/lib/ETHDILITHIUM`](contracts/lib/ETHDILITHIUM/PORTING.md) | ZKNox's ML-DSA-65 verifier, ported to Aevum (Shanghai EVM, zkEVM code hashes) |
| [`packages/pq`](packages/pq) | ML-DSA-65 signing for the browser and the deploy scripts |
| [`packages/sdk`](packages/sdk) | Pay from a mandate, verify a payment, look up a payee, and `pay` and `check_payee` tools for Claude agents, with an example |
| [`packages/mcp`](packages/mcp) | An MCP server over the SDK: `check_payee`, `preview_payment` and `pay` as tools for Claude Desktop, Claude Code or any MCP client |
| [`web`](web) | The site: Playground with the shared-defense scene, Your mandate, Audit log, Docs, the scripted and Claude agents, DataShop (a paid `402` API) |

## Documentation

| | |
|---|---|
| [Full write-up](docs/DETAILS.md) | Problem, design, shared defense, platform integration, safety, gas, business model, limits, roadmap |
| [Live-model results](docs/llm-injection-results.md) | Method and results of the Claude injection runs; full transcripts in [the JSON](docs/llm-injection-results.json) |
| [Verifier port](contracts/lib/ETHDILITHIUM/PORTING.md) | What changed from ZKNox's verifier, and what was checked on Aevum |

**Limits, briefly:** the vault checks where money goes and how much, not whether a purchase is wise. Vouches and flags count owner addresses, not people, so open spending keeps its own small caps and one flag is enough to stop it. The verifier is not audited. Details in [assumptions and limitations](docs/DETAILS.md#assumptions-and-limitations).

## Credits

Built on the [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) (MIT, © 2026 PQA Labs). ML-DSA-65 verifier and signer from [ZKNoxHQ/ETHDILITHIUM](https://github.com/ZKNoxHQ/ETHDILITHIUM) (MIT); Keccak helper from [fireblocks-labs/evm-ml-dsa-verifier](https://github.com/fireblocks-labs/evm-ml-dsa-verifier) (MIT). Third-party licenses in [NOTICE.md](NOTICE.md). TwinSeal is MIT, see [LICENSE](LICENSE).

<p align="center"><br /><img src="docs/assets/logo.svg" alt="" width="36" /></p>
