# Third-party notices

TwinSeal is MIT licensed (see [LICENSE](LICENSE)). It started from the Aevum Starter Kit (MIT, © 2026 PQA Labs) and builds on the open-source projects below.

## Code copied into this repository

| Project | License | Where | Source |
|---|---|---|---|
| ZKNoxHQ/ETHDILITHIUM (branch `mldsa-65`, commit `4c370bb`) | MIT | `contracts/lib/ETHDILITHIUM` (ported to Shanghai, see its PORTING.md and LICENSE); ML-DSA-65 signer in `packages/pq/src/zknox` | https://github.com/ZKNoxHQ/ETHDILITHIUM |
| fireblocks-labs/evm-ml-dsa-verifier (Keccak-f[1600] helper bytecode) | MIT | `contracts/lib/ETHDILITHIUM/test/f1600_170.hex` | https://github.com/fireblocks-labs/evm-ml-dsa-verifier |

The Solidity libraries below are git submodules that keep their own LICENSE files, and the JavaScript packages are installed from npm.

## Solidity libraries (`contracts/lib`, git submodules)

| Project | Version | License | Source |
|---|---|---|---|
| forge-std | v1.9.6 | MIT or Apache-2.0 | https://github.com/foundry-rs/forge-std |
| OpenZeppelin Contracts | v5.1.0 | MIT | https://github.com/OpenZeppelin/openzeppelin-contracts |

The vendored verifier carries its own copies of forge-std, sstore2 (MIT) and InterfaceVerifier under `contracts/lib/ETHDILITHIUM/lib`, each with its LICENSE file.

## JavaScript packages (direct dependencies)

| Package | Version | License | Used in |
|---|---|---|---|
| next | 16.4.6 | MIT | web |
| react, react-dom | 19.2.0 | MIT | web |
| @rainbow-me/rainbowkit | 2.2.11 | MIT | web |
| wagmi | 2.19.5 | MIT | web |
| @tanstack/react-query | 5.90.2 | MIT | web |
| viem | 2.57.12 | MIT | web, packages/aevum |
| @anthropic-ai/sdk | 1.17.0 | MIT | web (LLM agent route) |
| ethers | 6.16.0 | MIT | packages/pq scripts |
| @noble/post-quantum | 0.5.x | MIT | packages/pq (ML-DSA-65 key generation and signing) |
| @noble/hashes | 2.0.x | MIT | packages/pq |
| typescript | 5.9.3 | Apache-2.0 | all (dev) |

Their own dependencies carry their own licenses. To list them all, run `pnpm licenses list` in the repo root.
