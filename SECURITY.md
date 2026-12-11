# Security

TwinSeal is a testnet prototype on QDay Aevum (chain 44005). Do not use it with real funds.

## Status

- The contracts and the ML-DSA-65 verifier (ZKNox's, and the Shanghai port in [`contracts/lib/ETHDILITHIUM`](contracts/lib/ETHDILITHIUM/PORTING.md)) have **not been audited**.
- What has been checked is listed in [docs/assurance.md](docs/assurance.md): Slither in CI, 100% line coverage, mutation testing, and ML-DSA-65 vectors run against the deployed verifier.
- Known limits of the design are in [docs/DETAILS.md](docs/DETAILS.md#assumptions-and-limitations).

## The published key

The private key in the README's [Steal from our agent](README.md#steal-from-our-agent) section is published **on purpose**. It belongs to a challenge agent whose mandate allows only small payments to one shop. Using it to make the vault pay anyone else, or more than the mandate allows, is exactly the finding we want to hear about. Its own tQDAY, which pays its gas, is fair game.

No other key in this repository is a secret: the keys in scripts and tests are Anvil's public development keys, used on the local chain (31337) only.

## Reporting a vulnerability

Please report it privately through GitHub: **Security → Report a vulnerability** on this repository. Include the transaction hash or a Foundry test that shows the problem. Please don't open a public issue for a vulnerability that could move money out of a vault. If that button isn't there, open an issue asking for a private contact, without the details.
