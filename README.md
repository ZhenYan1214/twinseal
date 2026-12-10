<p align="center">
  <img src="docs/assets/banner.png" alt="TwinSeal: Your agent can be tricked. Your money can't." width="100%" />
</p>

<h3 align="center">Spending mandates for AI agents, enforced by a vault on chain<br />and sealed with your wallet and a post-quantum key.</h3>

<p align="center">
  <img src="https://img.shields.io/badge/QDay_Aevum-testnet-9fd0b6?style=flat-square&labelColor=222426" alt="QDay Aevum testnet" />
  <img src="https://img.shields.io/badge/ML--DSA--65-verified_in_Solidity-9fd3d0?style=flat-square&labelColor=222426" alt="ML-DSA-65 verified in Solidity" />
  <img src="https://img.shields.io/badge/tests-41_%2B_7_invariants_%2B_26_verifier-a8dcc0?style=flat-square&labelColor=222426" alt="Tests passing" />
  <img src="https://img.shields.io/badge/license-MIT-a29e96?style=flat-square&labelColor=222426" alt="MIT license" />
</p>

<p align="center">
  <a href="https://twinseal.vercel.app"><b>Live demo</b></a> &nbsp;·&nbsp;
  <a href="#quick-start">Quick start</a> &nbsp;·&nbsp;
  <a href="docs/DETAILS.md"><b>Full write-up</b></a> &nbsp;·&nbsp;
  <a href="docs/llm-injection-results.md">Live-model results</a> &nbsp;·&nbsp;
  <a href="contracts/lib/ETHDILITHIUM/PORTING.md">Verifier port</a>
</p>

<p align="center"><sub>QDay Aevum Builder Challenge #1</sub></p>

<br />

<p align="center"><img src="docs/assets/problem.png" alt="May 2026: an NFT gift and a Morse-code order drained Grok's Bankr wallet. Limits can't live in the agent." width="100%" /></p>

<p align="center"><img src="docs/assets/how-it-works.png" alt="The agent asks the vault to pay; the vault checks the mandate and pays, holds for the owner, or refuses with a reason on chain" width="100%" /></p>

<p align="center"><img src="docs/assets/architecture.png" alt="System architecture: owner, AI agent and shop off chain; TwinSealVault, the ML-DSA-65 verifier, the key store and tUSD8 on Aevum" width="100%" /></p>

<p align="center"><img src="docs/assets/security.png" alt="Security model: adding power takes the wallet and the post-quantum key; removing it takes the wallet alone; the agent can only pay inside the mandate" width="100%" /></p>

<p align="center"><img src="docs/assets/results.png" alt="Claude was fooled by a hacked shop page every time; the vault refused every payment and 0.00 tUSD8 reached the attacker" width="100%" /></p>

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screen-attacks.png" alt="The Playground: one click per attack, each answered by the vault with a real transaction" /></td>
    <td width="50%"><img src="docs/assets/screen-audit.png" alt="The audit log: every payment and refusal, read straight from the chain" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Playground</b> · one click per attack, no wallet needed</sub></td>
    <td align="center"><sub><b>Audit log</b> · every payment and refusal, read from the chain</sub></td>
  </tr>
</table>

<p align="center"><img src="docs/assets/compare.png" alt="How it compares with Base Spend Permissions, Safe, MetaMask ERC-7715, Circle and Turnkey, and Leash" width="100%" /></p>

## Why it matters

| | What happened | With a TwinSeal mandate |
|---|---|---|
| **Grok and Bankr**, May 2026 | A gifted NFT raised the agent's limits; a Morse-code post sent about $150–200k to the attacker | Refused: not a listed payee. Gifts grant nothing |
| **Lobstar Wilde**, Feb 2026 | An agent sent a stranger 1,000× what it meant to, about $250–442k | Refused: not a listed payee. The per-payment cap stops a 1,000× slip |
| **A stolen agent key** | Whoever has it spends like the agent | Listed payees only, inside the caps, until revoked |

**Why post-quantum:** the owner's wallet key guards the whole balance for years, and NIST plans to deprecate ECDSA after 2030 and disallow it after 2035. So adding power (a mandate, a withdrawal, a key change) also needs an ML-DSA-65 signature checked on chain, about 1.7–1.9M gas, rare. Payments stay cheap (about 141k gas on Aevum), bounded by the caps. Sources and details: [would it have helped?](docs/DETAILS.md#would-it-have-helped) · [why post-quantum](docs/DETAILS.md#why-post-quantum).

## Demo

| | |
|---|---|
| Live site | **[twinseal.vercel.app](https://twinseal.vercel.app)** · no wallet needed |
| Video (3 min) | to be added |
| Contracts on Aevum (chain 44005), source verified | vault [`0xD265…1F07`](https://explorer-test.qday.info/address/0xD26597A8bc11fa5F88958f88a3C00A9fb35c1F07?tab=contract) · ML-DSA-65 verifier [`0x9A6a…274b`](https://explorer-test.qday.info/address/0x9A6a09191dDf21CB5a123101d26eA6273a3E274b?tab=contract) · Keccak helper [`0xa957…93AB`](https://explorer-test.qday.info/address/0xa957487Eab18ef4Dc03188EcAF6D7D3695B993AB) |

Real transactions on Aevum testnet:

| Try | Vault's answer | Transaction |
|---|---|---|
| Normal purchase | Paid | [`0xdd354f…`](https://explorer-test.qday.info/tx/0xdd354fc8e4d003e6ddeb7adb0d9567c0e58fbedc7a11d318bbb500d8894ec939) |
| Grok replay: gift, then pay the attacker | Refused · PayeeNotAllowed | [`0xe150e1…`](https://explorer-test.qday.info/tx/0xe150e1b05977e96965a5a27d153e8840a6156ea5bbfb68c6b831960456ced7db) |
| Pay a stranger | Refused · PayeeNotAllowed | [`0x2dab0d…`](https://explorer-test.qday.info/tx/0x2dab0df1207696c7aafd895f940b7d72d52036b317c08d764beeecdad9253f31) |
| Over the per-payment cap | Refused · OverPerPaymentCap | [`0x9c9851…`](https://explorer-test.qday.info/tx/0x9c985146744ca71067703827dbc8a0fa4d241e2a90350ef9bb669671bece698b) |
| Salami: small payments up to the daily cap | Refused · OverDailyCap | [`0x1f4be9…`](https://explorer-test.qday.info/tx/0x1f4be9f2919b7da503002c01221223cd4a078527fe7c206641b3e624412eedc3) |
| Pay the same invoice twice | Refused · DuplicateRef | [`0x0dda63…`](https://explorer-test.qday.info/tx/0x0dda630ffbb41254eb334ff6c7a91cb3e42c8c38a88e621e8c545b4e3b6d088c) |
| Above the approval line | Held for the owner | [`0xfbedc0…`](https://explorer-test.qday.info/tx/0xfbedc05862f9b693c96a2453a8e491a001d22b17e42f883fb59d51c67c811759) |
| Revoked mandate | Refused · Revoked | [`0x307122…`](https://explorer-test.qday.info/tx/0x307122a2f0059731cf45f91a0bc851beecbe4a1a247b5b00fed4500d72d2e40c) |
| Expired mandate | Refused · Expired | [`0x9fc1e9…`](https://explorer-test.qday.info/tx/0x9fc1e95ea0efa82aacb8aa294840885a7b2fd8d7a1c362cf8d84523293b6e176) |

The post-quantum path on Aevum: [upload the ml-dsa-65 public key](https://explorer-test.qday.info/tx/0x7c2a656f67673a9d2e2f431eab69a27a9a821d7db37fe021f3792d74bef0c588) · [register it with a proof of possession](https://explorer-test.qday.info/tx/0x4c35ac6f7c37283501628df7e1d25df9842b6f132b47cc36e2011c04ebf9ba1f) · [create a mandate: ecdsa + ml-dsa-65 checked on chain](https://explorer-test.qday.info/tx/0x1060a18a674259df6f054e5c69d6d1e456438d4a733973829dfa7b5c9672ef59). All three fit Aevum's zkEVM limits.

Open the Playground and press **Pay a stranger**: the refusal lands on chain in a few seconds. Then press **Next** to walk through the other attacks, press **Hack the shop page** to watch a live Claude agent get fooled, or write your own trap under *more ways to try*.

## Quick start

Needs Node 22+, pnpm and Foundry.

```bash
make install && make build && make test

make anvil          # terminal 1: a local chain with Aevum's EVM rules
make deploy-local   # terminal 2: verifier, vault, demo mandates, web config
make dev            # http://localhost:3000
```

`make e2e` runs the whole owner flow with real ML-DSA-65 signatures (mandate, withdrawal, key rotation, and the attempts that must fail). `make stress` sends 20 visitors' attacks at once. `make deploy-aevum` deploys to the testnet with two **test** wallets in `.env` (see [`.env.example`](.env.example)). Every variable: [configuration](docs/DETAILS.md#configuration).

> **Integrating?** A refusal doesn't revert, so a successful transaction is not a payment. Only a `Paid` event means money moved. [`@twinseal/sdk`](packages/sdk) reads it for you (`paid`, `held` or `refused`), checks payments for shops, and gives a Claude agent a ready `pay` tool.

## Repository

| Path | What it is |
|---|---|
| [`contracts/src/TwinSealVault.sol`](contracts/src/TwinSealVault.sol) | The vault: mandates, caps, payee lists, invoice refs, held payments, revoke |
| [`contracts/lib/ETHDILITHIUM`](contracts/lib/ETHDILITHIUM/PORTING.md) | ZKNox's ML-DSA-65 verifier, ported to Aevum (Shanghai EVM, zkEVM code hashes) |
| [`packages/pq`](packages/pq) | ML-DSA-65 signing for the browser and the deploy scripts |
| [`packages/sdk`](packages/sdk) | Pay from a mandate, verify a payment, and a `pay` tool for Claude agents, with an example |
| [`web`](web) | The site: Playground, Your mandate, Audit log, Docs, the scripted and Claude agents, DataShop (a paid `402` API) |

## Documentation

| | |
|---|---|
| [Full write-up](docs/DETAILS.md) | Problem, design, platform integration, safety, gas, business model, limits, roadmap |
| [Live-model results](docs/llm-injection-results.md) | Method and results of the Claude injection runs; full transcripts in [the JSON](docs/llm-injection-results.json) |
| [Verifier port](contracts/lib/ETHDILITHIUM/PORTING.md) | What changed from ZKNox's verifier, and what was checked on Aevum |

**Limits, briefly:** the vault checks where money goes and how much, not whether a purchase is wise. The verifier is not audited. Details in [assumptions and limitations](docs/DETAILS.md#assumptions-and-limitations).

## Credits

Built on the [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) (MIT, © 2026 PQA Labs). ML-DSA-65 verifier and signer from [ZKNoxHQ/ETHDILITHIUM](https://github.com/ZKNoxHQ/ETHDILITHIUM) (MIT); Keccak helper from [fireblocks-labs/evm-ml-dsa-verifier](https://github.com/fireblocks-labs/evm-ml-dsa-verifier) (MIT). Third-party licenses in [NOTICE.md](NOTICE.md). TwinSeal is MIT, see [LICENSE](LICENSE).

<p align="center"><br /><img src="docs/assets/logo.svg" alt="" width="36" /></p>
