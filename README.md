<p align="center">
  <img src="docs/assets/banner.png" alt="TwinSeal: Your agent can be tricked. Your money can't." width="100%" />
</p>

<h3 align="center">Spending mandates for AI agents, enforced by a vault on chain<br />and sealed with your wallet and a post-quantum key.</h3>

<p align="center">
  <img src="https://img.shields.io/badge/QDay_Aevum-testnet-9fd0b6?style=flat-square&labelColor=222426" alt="QDay Aevum testnet" />
  <img src="https://img.shields.io/badge/ML--DSA--65-verified_in_Solidity-9fd3d0?style=flat-square&labelColor=222426" alt="ML-DSA-65 verified in Solidity" />
  <img src="https://img.shields.io/badge/tests-33_%2B_7_invariants_%2B_26_verifier-a8dcc0?style=flat-square&labelColor=222426" alt="Tests passing" />
  <img src="https://img.shields.io/badge/license-MIT-a29e96?style=flat-square&labelColor=222426" alt="MIT license" />
</p>

<p align="center">
  <a href="#demo"><b>Live demo</b></a> &nbsp;·&nbsp;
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

## Demo

| | |
|---|---|
| Live site | to be added |
| Video (3 min) | to be added |
| Contracts on Aevum (chain 44005) | to be added after deployment |

Open the Playground and press **Pay a stranger**: the refusal lands on chain in a few seconds. Then press **Next** to walk through the other attacks, or switch on **Live Claude** to hack the shop's page yourself.

## Quick start

Needs Node 22+, pnpm and Foundry.

```bash
make install && make build && make test

make anvil          # terminal 1: a local chain with Aevum's EVM rules
make deploy-local   # terminal 2: verifier, vault, demo mandates, web config
make dev            # http://localhost:3000
```

`make e2e` runs the whole owner flow with real ML-DSA-65 signatures. `make deploy-aevum` deploys to the testnet with the two **test** wallets in [`.env.example`](.env.example). Every variable: [configuration](docs/DETAILS.md#configuration).

> **Integrating?** A refusal doesn't revert, so a successful transaction is not a payment. Only a `Paid` event means money moved. [Example](docs/DETAILS.md#api).

## Repository

| Path | What it is |
|---|---|
| [`contracts/src/TwinSealVault.sol`](contracts/src/TwinSealVault.sol) | The vault: mandates, caps, payee lists, invoice refs, held payments, revoke |
| [`contracts/lib/ETHDILITHIUM`](contracts/lib/ETHDILITHIUM/PORTING.md) | ZKNox's ML-DSA-65 verifier, ported to Aevum (Shanghai EVM, zkEVM code hashes) |
| [`packages/pq`](packages/pq) | ML-DSA-65 signing for the browser and the deploy scripts |
| [`web`](web) | The site: Playground, Your mandate, Audit log, Docs, the scripted and Claude agents, DataShop (a paid `402` API) |

## Documentation

| | |
|---|---|
| [Full write-up](docs/DETAILS.md) | Problem, design, platform integration, safety, gas, business model, limits, roadmap |
| [Live-model results](docs/llm-injection-results.md) | Method and transcripts of the Claude injection runs |
| [Verifier port](contracts/lib/ETHDILITHIUM/PORTING.md) | What changed from ZKNox's verifier, and what was checked on Aevum |

**Limits, briefly:** the vault checks where money goes and how much, not whether a purchase is wise. The verifier is not audited. Details in [assumptions and limitations](docs/DETAILS.md#assumptions-and-limitations).

## Credits

Built on the [Aevum Starter Kit](https://github.com/qday-io/aevum-starter-kit) (MIT, © 2026 PQA Labs). ML-DSA-65 verifier and signer from [ZKNoxHQ/ETHDILITHIUM](https://github.com/ZKNoxHQ/ETHDILITHIUM) (MIT); Keccak helper from [fireblocks-labs/evm-ml-dsa-verifier](https://github.com/fireblocks-labs/evm-ml-dsa-verifier) (MIT). Third-party licenses in [NOTICE.md](NOTICE.md). TwinSeal is MIT, see [LICENSE](LICENSE).

<p align="center"><br /><img src="docs/assets/logo.svg" alt="" width="36" /></p>
