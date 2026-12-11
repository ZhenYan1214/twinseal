# TwinSeal against the judging criteria

The challenge's seven criteria, in its own order, each with where to see it. Every transaction linked from the README and [DETAILS.md](DETAILS.md) is re-checked from Aevum by `node tools/verify-claims.mjs` (Node 22, no install).

## 1. User experience and presentation

| The criterion asks for | Where to see it |
|---|---|
| First-time users complete actions quickly | The home page opens with a three-step [shared-defense scene](https://twinseal.vercel.app): no wallet, one button per step, each answered by a real Aevum transaction with its explorer link |
| Clear status feedback, plain-language errors | Every vault answer is shown as paid, held or refused, in words ("that address isn't on your list"); reverts are reported by their error name. The [audit log](https://twinseal.vercel.app/audit) and [challenge](https://twinseal.vercel.app/challenge) pages say "reading the chain…" until their counts are complete |
| Onboarding | [Your mandate](https://twinseal.vercel.app/mandate) generates the post-quantum key in the browser, has the owner download it encrypted and open it again before any money goes in, then signs the mandate with the wallet |
| Concise pitch | Video (2:40): [youtu.be/3_GXAVRfYuE](https://youtu.be/3_GXAVRfYuE). Headline: one agent gets tricked, every agent is protected |

## 2. Demo clear and well-structured

| The criterion asks for | Where to see it |
|---|---|
| Core flow, agent actions, edge cases on testnet | Shared defense in 7 transactions; one control case and ten attacks; the post-quantum path; each with its transaction in the [README](../README.md#demo) |
| A live agent | **Hack the shop page** runs a real Claude agent with `fetch_page` and `pay` tools; the vault refuses what it was fooled into |
| Anyone can test it | The [public challenge](../README.md#steal-from-our-agent): an agent whose private key is published, with a scoreboard |
| Verifiable on-chain activity | 22 transactions linked in the README, each with what it should show; `node tools/verify-claims.mjs` fails if any outcome differs. Contracts source-verified on the explorer |

## 3. Comprehensive documentation

| The criterion asks for | Where to see it |
|---|---|
| README with architecture flowcharts | [README](../README.md#how-it-works): how it works, system architecture, security model, comparison |
| Environment variables, testnet addresses | [Configuration](DETAILS.md#configuration) lists every variable; addresses in the README and [`deployments/44005.json`](../deployments/44005.json) |
| Step-by-step reproduction | [Quick start](../README.md#quick-start): `make install && make build && make test`, then `make anvil`, `make deploy-local`, `make dev` |
| How each platform technology is integrated, with API examples | [Technical quality](DETAILS.md#technical-quality) and [Platform integration](DETAILS.md#platform-integration); the [HTTP API](DETAILS.md#api) with requests and responses; the [SDK](../packages/sdk/README.md), [MCP server](../packages/mcp/README.md) and [Agent Skill](../skills/twinseal-payments/SKILL.md); for discovery, [`llms.txt`](https://twinseal.vercel.app/llms.txt) and an [agent card](https://twinseal.vercel.app/.well-known/agent-card.json); [verifier port](../contracts/lib/ETHDILITHIUM/PORTING.md) |
| Known constraints and roadmap | [Assumptions and limitations](DETAILS.md#assumptions-and-limitations) and [Roadmap](DETAILS.md#roadmap) |

## 4. Innovation and originality

| The criterion asks for | Where to see it |
|---|---|
| A non-derivative approach | **Shared defense**: vaults share what their owners decide. One owner's flag makes every other owner's vault refuse that address, checked inside `agentPay`, where the agent can't skip it. We found no other agent spending limit, among the 196 builds or in production, that does this |
| Novel agentic payment primitives | **Vouches**: an agent can pay a shop its owner never listed once enough other owners vouch for it, inside a small cap its owner signed. An address nobody vouches for is held, so a flagged scammer gains nothing from a fresh address |
| Evidence it matters | [Scam campaigns](campaign-results.md), simulated on the real contracts with 100 owners: 1 owner asked instead of 100, 0 of 90 agents pay a taken-over shop after one report |
| Post-quantum, without a precompile | ML-DSA-65 verified in Solidity on Aevum for every grant of power ([why](DETAILS.md#why-post-quantum)) |

## 5. Technical quality and platform integration

| The criterion asks for | Where to see it |
|---|---|
| Scoped session keys, spending limits | Each mandate is a scoped session for one agent key: at most 16 payees, caps per payment, per day and in total, an approval line and an expiry, sealed by the owner's wallet and ML-DSA-65 key. Revoked in one transaction |
| Native platform tooling | Aevum's real tUSD8; a `402 Payment Required` shop that serves data once the vault's `Paid` event carries its invoice; the zkEVM specifics in [Technical quality](DETAILS.md#technical-quality): `EXTCODEHASH` is Poseidon on Aevum, no `MCOPY`, the 24,576-byte limit (verifier: 24,479), legacy transactions, 1,000-block log windows |
| Tested code | 82 Foundry tests, 8 invariants over random call sequences, 26 verifier tests (NIST vectors); 415 of 415 ML-DSA-65 vectors correct on the verifier deployed on Aevum, including the entry point the vault calls; 100% line coverage; 25 of 25 planted bugs caught; Slither in CI with every finding triaged: [assurance](assurance.md) |
| Retries and asynchronous confirmations | The API simulates every call before sending it and reports reverts by name; RPC calls time out after 20 s and retry twice; sends retry when two server instances pick the same nonce; an invoice `ref` is paid once, so a retried payment is refused (`DuplicateRef`); refusals are events in successful transactions, so every client reads `Paid`, not the receipt status |
| Security best practices | State written before every transfer; OpenZeppelin EIP-712 with nonces and deadlines; post-quantum checks fail closed; no admin, no upgrade function |

## 6. Real-world utility and market potential

| The criterion asks for | Where to see it |
|---|---|
| A defined audience with demand | Agents that pay on their own for APIs, data, compute and a team's tools. May 2026: Grok's wallet agent was talked into sending about $150–200k. [Would it have helped?](DETAILS.md#would-it-have-helped) |
| Fits real merchant and agent operations | Merchants need nothing new: they receive tUSD8 with a `ref` that matches the order. Agents get the [SDK](../packages/sdk/README.md), an [MCP server](../packages/mcp/README.md) and an [Agent Skill](../skills/twinseal-payments/SKILL.md) |
| Business model, path to mainnet | [Real-world utility](DETAILS.md#real-world-utility): the contract stays open source; wallets and agent platforms pay per active mandate for alerts, one-tap approval, the audit dashboard and the Sentinel feed. Every new owner makes every other owner's agent safer, which is the reason to share one vault |

## 7. Safety, trust and controls

| The criterion asks for | Where to see it |
|---|---|
| Least privilege, against compromised keys | [What each key can do](DETAILS.md#what-each-key-can-do), and the worst case if it is stolen. The agent's key can only ask; taking money out or widening a mandate needs the owner's wallet and post-quantum key together |
| Session expiry, spend caps, prompt injection | Every mandate expires; caps are checked on every payment; three Claude models were fooled by a hacked shop page 24 of 24 times and the vault refused all 24 ([benchmark](llm-benchmark.md)) |
| Review and approval steps | Payments above the owner's line, and to payees too few owners vouch for, wait for approval; the rules are checked again when the owner approves |
| Instant revocation | `revoke(mandateId)`, or `revokeAll()` as a kill switch. Both need the wallet alone, so the kill switch never waits on a post-quantum signature |
| Verifiable audit trail | Every `Paid`, `Refused` (with its reason), `ApprovalRequested` and flag is an on-chain event; the [audit log](https://twinseal.vercel.app/audit) reads them back |
| User data privacy | The post-quantum key is generated in the owner's browser and leaves it only as a passphrase-encrypted backup. The site has no accounts and stores no personal data; its rate limits count requests per IP in memory only |
