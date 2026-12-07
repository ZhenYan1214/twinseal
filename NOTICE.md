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

## JavaScript packages (direct dependencies)

| Package | Version | License | Used in |
|---|---|---|---|
| next | 16.4.3 | MIT | web |
| react, react-dom | 19.2.0 | MIT | web |
| @rainbow-me/rainbowkit | 2.2.11 | MIT | web |
| wagmi | 2.19.5 | MIT | web |
| @tanstack/react-query | 5.90.2 | MIT | web |
| viem | 2.57.12 | MIT | web, examples, packages/aevum |
| @anthropic-ai/sdk | 1.17.0 | MIT | web (LLM agent route) |
| ethers | 6.16.0 | MIT | packages/pq scripts |
| tsx | 4.23.15 | MIT | examples (dev) |
| typescript | 5.9.3 | Apache-2.0 | all (dev) |

Their own dependencies carry their own licenses. To list them all, run `pnpm licenses list` in the repo root.
