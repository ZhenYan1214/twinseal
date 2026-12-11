# Assurance: static analysis, coverage, mutation testing

Four independent checks. The first three are on the two contracts that are deployed and source-verified on Aevum:
`contracts/src/TwinSealVault.sol` and `contracts/src/Sentinel.sol`. None of them changed a byte of either file
(`git diff contracts/src` is empty); everything below was added around them (tests, a config, a script, a CI job).

| Check | Tool | Result |
|---|---|---|
| Static analysis | Slither 0.11.6 | 0 high, 1 medium, 9 low, 1 informational: 11 findings, all triaged, none a real issue |
| Coverage | `forge coverage` (Foundry 1.8.5) | TwinSealVault 100% lines, 99.7% statements, 98.7% branches, 100% functions; Sentinel 100% on all four |
| Mutation testing | `tools/mutation-test.mjs` (25 hand-written mutants) | 25 of 25 killed (100%); 22 of 25 (88%) before `Coverage.t.sol` was added |
| ML-DSA-65 vectors against the **deployed** verifier | `pnpm --filter @twinseal/pq nist-onchain` | 415 of 415 correct on Aevum (215 official, 200 through the vault's entry point): 203 valid signatures accepted, 212 invalid ones rejected |

The fourth is on the verifier itself, the contract the vault calls for every owner signature. See [section 4](#4-ml-dsa-65-vectors-against-the-deployed-verifier).

---

## 1. Static analysis (Slither)

- **Tool:** Slither 0.11.6 with crytic-compile 0.4.2, compiling through Foundry 1.8.5 (solc 0.8.24, EVM `shanghai`,
  optimizer 200 runs, the settings in `contracts/foundry.toml`). 102 detectors ran (Slither's full default set).
- **Scope:** `src/TwinSealVault.sol` and `src/Sentinel.sol`. `lib/` (OpenZeppelin, forge-std, the ML-DSA-65 verifier),
  `test/` and `src/mocks/` are filtered out.
- **Command** (from `contracts/`), the raw run with no exclusions:

  ```bash
  python -m pip install slither-analyzer==0.11.6
  slither . --filter-paths "lib/|test/|src/mocks/"
  ```

### Findings and triage

All 11 findings are in `TwinSealVault.sol`. `Sentinel.sol` has none.

| # | Detector | Severity / confidence | Where | Triage | Reason |
|---|---|---|---|---|---|
| 1 | `incorrect-equality` | Medium / High | `_check`, L586: `sameDay = s.day == block.timestamp / 1 days` | False positive | The detector targets `==` on balances an attacker can nudge. This compares two UTC day numbers; equality is exactly the intended "same day" test, and nobody can move `s.day` except `_pay` (L599-603). |
| 2 | `shadowing-local` | Low / High | `createMandate` parameter `payees` (L244) shadows the view `payees(bytes32)` (L517) | Accepted by design | Naming only. `createMandate` never calls the view; the parameter name matches the EIP-712 field `address[] payees` that wallets display. |
| 3 | `calls-loop` | Low / Medium | `createMandate` calls `sentinel.vouch` in a loop (L286) | Accepted by design | The callee is the vault's own `Sentinel`, created in the constructor (L215) and `immutable`. It never reverts for the vault (`onlyVault` passes, no external calls), and the loop is bounded by `MAX_PAYEES = 16` (L250). |
| 4 | `reentrancy-benign` | Low / Medium | `createMandate`: `isPayee` / `_payees` written after `sentinel.vouch` (L285-288) | False positive | `Sentinel.vouch` makes no external call and cannot re-enter. The mandate's state (nonce, caps, owner) is already written before the loop (L271-283). |
| 5 | `reentrancy-events` | Low / Medium | `createMandate`: `MandateCreated` emitted after `sentinel.vouch` (L289) | False positive | Same callee as #4: trusted, no callbacks, so event order cannot be manipulated. |
| 6 | `timestamp` | Low / Medium | `createMandate` L256: `m.validUntil <= block.timestamp` | Accepted by design | Mandate expiry is a wall-clock rule. A proposer's few seconds of skew are irrelevant for limits measured in days. |
| 7 | `timestamp` | Low / Medium | `withdraw` L300: `block.timestamp > deadline` | Accepted by design | Signature deadline; same reasoning. A few seconds of skew cannot extend a signature meaningfully. |
| 8 | `timestamp` | Low / Medium | `expire` L389: `block.timestamp <= s.validUntil` | Accepted by design | Closing a held request of an expired mandate; moves no money. |
| 9 | `timestamp` | Low / Medium | `_check` L573 (`> s.validUntil`) and L586 (day number) | Accepted by design | Expiry and the UTC daily window are the product's rules. Skew of seconds can at most shift which day a payment lands on at midnight; every cap is still enforced per day. |
| 10 | `timestamp` | Low / Medium | `_pay` L599: `s.day != today` | Accepted by design | Daily counter reset; same reasoning as #9. |
| 11 | `cyclomatic-complexity` | Informational / High | `createMandate` (complexity 17) | Accepted by design | It is a sequence of independent input checks (nonce, payee list order and hash, zero addresses, expiry, open-spending bounds, two signatures), each with its own test in `TwinSealVault.t.sol` and `OpenSpending.t.sol`. |

Notably absent: no `reentrancy-eth`/`reentrancy-no-eth` on `agentPay`, `approve`, `_pay` or `withdraw` (state is
written before `safeTransfer`), no `arbitrary-send`, no `unchecked-transfer` (SafeERC20 throughout), no
`uninitialized-*`, no `locked-ether`.

**Summary: 0 high, 1 medium, 9 low, 1 informational. All 11 triaged: 3 false positives, 8 accepted by design, 0 real
issues.**

### Configuration and CI

`contracts/slither.config.json` filters `lib/`, `test/` and `src/mocks/`, and excludes exactly the seven detectors
triaged above (`incorrect-equality`, `shadowing-local`, `calls-loop`, `reentrancy-benign`, `reentrancy-events`,
`timestamp`, `cyclomatic-complexity`). JSON allows no comments, so the justification for each exclusion is the table
above. The config sets `"fail_on": "pedantic"`: any finding from the remaining 95 detectors makes Slither exit
non-zero.

```bash
cd contracts && slither . --config-file slither.config.json   # 0 result(s) found, exit 0
```

The `slither` job in `.github/workflows/ci.yml` installs the pinned Slither and runs exactly that command, so a new
finding turns CI red. Trade-off, stated plainly: excluding a detector hides *future* findings of that kind too (say,
a new `reentrancy-benign` in another function). Anyone changing `src/` should rerun the raw command above and diff
it against the table. (For the deployed code `src/` does not change; a new contract would get a new deployment and
a new triage.)

Note: crytic-compile runs `forge clean` and a forced `forge build --skip test script` before analysing, so it
rebuilds `contracts/out/`.

---

## 2. Coverage

- **Command** (from `contracts/`; plain `forge coverage` hits stack-too-deep with the optimizer off, so
  `--ir-minimum` is needed):

  ```bash
  forge coverage --ir-minimum --report summary --no-match-coverage "(test|lib|mocks)"
  ```

- The figures are the same with and without `test/Campaign.t.sol`, so they come from the vault suites and
  `Coverage.t.sol` alone.
- The run includes the invariant suite (`TwinSealVault.invariant.t.sol`, 128 runs x depth 150), so it takes about
  4 minutes.

| File | Lines | Statements | Branches | Functions |
|---|---|---|---|---|
| `src/TwinSealVault.sol` (before `Coverage.t.sol`) | 94.87% (222/234) | 92.58% (287/310) | 81.82% (63/77) | 93.10% (27/29) |
| **`src/TwinSealVault.sol`** | **100.00% (234/234)** | **99.68% (309/310)** | **98.70% (76/77)** | **100.00% (29/29)** |
| **`src/Sentinel.sol`** | **100.00% (55/55)** | **100.00% (66/66)** | **100.00% (14/14)** | **100.00% (11/11)** |

Before the new file every branch of `_check`, `agentPay` (except the `UnknownMandate` guard), `approve`,
`rejectAndFlag` and `flagPayee` was already covered. What was missing were guards and views: the zero-address
reverts in the constructor, `deposit` and `withdraw`; `UnknownMandate` in `agentPay`, `revoke`, `check`, `preview`
and `previewRef`; `NoPqKey` in `createMandate`; `NotWaiting` in `expire`; the full-queue answer of `check`;
`preview` and `previewRef` themselves; and the `catch` of `_pqValid` (a verifier that reverts).
`contracts/test/Coverage.t.sol` adds tests for each.

The one branch left is `if (_mandates[mandateId].owner != address(0)) revert MandateExists();` (L269). It cannot be
reached: `mandateId` is the EIP-712 digest of a mandate that includes the owner's current `mandateNonce`, and the
nonce is incremented in the same transaction (L271), so the same id can never be created twice. It is a defensive
check and stays in the deployed code.

---

## 3. Mutation testing

Coverage says a line ran; mutation testing says a test would notice if the line were wrong.
`tools/mutation-test.mjs` (Node 22, no dependencies) applies 25 hand-written mutants, one at a time, each a
deliberate bug a reviewer would worry about, and runs the whole Foundry suite (unit, open-spending and invariant
tests) against each. A mutant is **killed** when at least one test fails.

```bash
node tools/mutation-test.mjs                # all 25 mutants, full suite (about 2.5 minutes when all are killed)
node tools/mutation-test.mjs --quick        # FOUNDRY_INVARIANT_RUNS=16
node tools/mutation-test.mjs --only M07,M21 # some mutants
node tools/mutation-test.mjs --without Coverage.t.sol   # measure what a test file adds
```

How it keeps the deployed source safe: each mutant is matched by an **exact source snippet** that must occur exactly
once (otherwise the script stops before running anything). The mutation is applied to a **temporary copy** of
`src/`, `test/` and `foundry.toml` (libraries are used in place via absolute remappings); the real `contracts/src`
is never written. The copy is restored in a `finally` after every mutant, and at the end the script checks the
SHA-256 of every file in the copy and in `contracts/src` against the values from before the run. It first runs the
unmutated suite and refuses to continue if that fails, and it reports a mutant that does not compile as `INVALID`
rather than as killed.

### Results

| Mutant | File | Mutation | Before `Coverage.t.sol` | Now | Killed by |
|---|---|---|---|---|---|
| M01 | Vault | per-payment cap off by one (`>` to `>=`) | killed | killed | `test_perPaymentCap_isInclusive` (new) |
| M02 | Vault | daily cap off by one | killed | killed | `test_dailyCap_isInclusive` (new) |
| M03 | Vault | total cap off by one | killed | killed | `test_refused_caps` |
| M04 | Vault | open (unlisted payee) per-payment cap off by one | killed | killed | `test_approve_doesNotOverrideAFlag` |
| M05 | Vault | open daily cap off by one | killed | killed | `test_open_capsApplyToUnlistedPayees` |
| M06 | Vault | a flagged unlisted payee is no longer refused (`flags != 0` dropped) | killed | killed | `test_approve_doesNotOverrideAFlag` |
| M07 | Vault | vouches can outvote a flag (`flags > vouches`) | killed | killed | `test_disputedPayee_isRefused_vouchesCantOutvoteAFlag` |
| M08 | Vault | `revokeAll` (epoch) no longer stops a mandate | killed | killed | `test_revokeAll_stopsEveryMandate` |
| M09 | Vault | `revoke` no longer stops a mandate | killed | killed | `test_revoke_stopsPayments` |
| M10 | Vault | expiry skipped | killed | killed | `test_validUntil_isTheLastSecond` |
| M11 | Vault | `DuplicateRef` check skipped: an invoice paid twice | killed | killed | `test_previews_matchAgentPay` (new) |
| M12 | Vault | `flagPayee` without `hasPaid` | killed | killed | `test_flagPayee_onlyAfterAPayment` |
| M13 | Vault | `approve` without the owner check | killed | killed | `test_aboveThreshold_waitsForOwner` |
| M14 | Vault | `approve` skips the re-check of the mandate | killed | killed | `test_approve_doesNotOverrideAFlag` |
| M15 | Vault | `createMandate` skips the ML-DSA-65 check | killed | killed | `test_create_needsBothSignatures` |
| M16 | Vault | `withdraw` skips the ML-DSA-65 check | killed | killed | `test_withdraw_needsPqSignature` |
| M17 | Vault | daily window measured in hours, not days | killed | killed | `test_approval_cannotWidenTheMandate` |
| M18 | Vault | approval threshold off by one (equal amount waits) | killed | killed | `test_threshold_isInclusive` |
| M19 | Vault | open-spending trust off by one | killed | killed | `test_open_capsApplyToUnlistedPayees` |
| M20 | Sentinel | flagging no longer takes back the same owner's vouch | killed | killed | `test_sentinel_status_tieBetweenFlagsAndVouchesIsFlagged` (new) |
| M21 | Vault | a verifier that **reverts** counts as a valid signature (fail open) | **survived** | killed | `test_pqVerifierThatReverts_countsAsABadSignature` (new) |
| M22 | Vault | `check()` view ignores a full approval queue | **survived** | killed | `test_check_reportsAFullQueueAsTooManyHeld` (new) |
| M23 | Vault | key rotation without the current ML-DSA-65 key | killed | killed | `test_rotateKey_needsCurrentKey` |
| M24 | Vault | `rejectAndFlag` may flag a payee on the owner's own list | killed | killed | `test_rejectAndFlag_onlyTheOwner_onlyUnlistedPayees` |
| M25 | Sentinel | `status()`: a flags/vouches tie reads as Disputed | **survived** | killed | `test_sentinel_status_tieBetweenFlagsAndVouchesIsFlagged` (new) |

**Kill rate: 22 of 25 (88%) with the original suite; 25 of 25 (100%) with `contracts/test/Coverage.t.sol`.**
"Before" was measured with `--without Coverage.t.sol,Campaign.t.sol` (the original three suites); "now" with every
file in `contracts/test/`.
The "killed by" column is from the latest run: the first failing test `forge test --fail-fast` reported. Suites run
in parallel, so it can name a different (also failing) test on another run; usually several tests fail per mutant.

The three survivors were real gaps in the tests, not in the contracts: the deployed code already did the right thing,
but no test would have noticed if it stopped doing it. M21 matters most: `_pqValid` must fail *closed* if the
ML-DSA-65 verifier reverts, and now a test proves it. None of the mutants is "equivalent" (a change with no
observable effect); mutants of that kind, such as removing the `sig.length != 3309` early return in `_pqValid`
(the verifier rejects other lengths anyway), were deliberately left out.

### New tests (`contracts/test/Coverage.t.sol`, 14 tests)

Same fixtures and helpers as `TwinSealVault.t.sol` (mock ML-DSA-65 verifier, MockUSD8, `vm.sign` for ECDSA).

- `test_constructor_rejectsZeroAddresses`, `test_zeroAddress_depositAndWithdraw`, `test_unknownMandate_reverts`
  (`agentPay`, `revoke`, `preview`, `previewRef`, `check`), `test_create_needsARegisteredPqKey`,
  `test_expire_onlyWaitingRequests`, `test_rejectAndFlag_needsAWaitingRequestAndTheOwner`
- `test_pqVerifierThatReverts_countsAsABadSignature` (kills M21)
- `test_previews_matchAgentPay`, `test_check_reportsAFullQueueAsTooManyHeld` (kills M22)
- `test_perPaymentCap_isInclusive`, `test_dailyCap_isInclusive`, `test_totalCap_isInclusive`,
  `test_dailyWindow_isAUtcDay_notAnHour`: each cap is checked exactly at its limit and one unit above, so M01-M03 and
  M17 each fail a test written for that rule, not only as a side effect of broader tests
- `test_sentinel_status_tieBetweenFlagsAndVouchesIsFlagged` (kills M25)

---

## 4. ML-DSA-65 vectors against the deployed verifier

The 26 verifier tests run in Foundry, against a fresh copy of the verifier. This check runs the official vectors through **the verifier deployed on Aevum testnet** ([`0x9A6a…274b`](https://explorer-test.qday.info/address/0x9A6a09191dDf21CB5a123101d26eA6273a3E274b?tab=contract), source-verified), with its Keccak helper, inside Aevum's zkEVM.

- **Command:** `pnpm --filter @twinseal/pq nist-onchain` ([`packages/pq/scripts/nist-onchain.mjs`](../packages/pq/scripts/nist-onchain.mjs)). Every call is an `eth_call`: no key, no gas, nothing written.
- **NIST ACVP sigVer, ML-DSA-65** (FIPS 204, external interface, no pre-hash, with a context string, the form TwinSeal uses): 15 cases. 3 valid signatures must verify; 12 must fail (modified message, commitment, response `z`, hint). Each must give exactly the expected answer.
- **pq-crystals reference KAT** (`PQCsignKAT_Dilithium3.rsp`, FIPS 204): 100 keys and signatures, each of which must verify; each is run again with one bit of the message flipped, which must not.
- **The vault's own entry point:** the sets above use the verifier's 4-argument `verify(pk, m, sig, ctx)`. The vault calls the 3-argument `verify(pk, bytes32 digest, sig)` (pure ML-DSA, empty context; both share `verifyInternal`). For each of the 100 KAT keys the script signs a 32-byte digest with that key's published secret key (checked off chain first) and calls the 3-argument function: it must return its selector, and `0xffffffff` once one bit of the digest is flipped.
- **How the keys get there:** the verifier reads a key from two SSTORE2 contracts that `setKey` writes. Uploading 115 keys would cost about 1 billion gas, so the call places each key's two halves at two unused addresses with `eth_call`'s state override, byte for byte what `setKey` would have written (`0x00` followed by the data). The verifier's code is the one on chain.

| Set | Cases | Expected | Result on Aevum |
|---|---|---|---|
| NIST ACVP sigVer | 15 | 3 accept, 12 reject | 15 of 15 correct |
| pq-crystals KAT, as published | 100 | accept | 100 of 100 accepted |
| pq-crystals KAT, message changed | 100 | reject | 100 of 100 rejected |
| Vault entry point, 100 KAT keys, signed digest | 100 | accept | 100 of 100 accepted |
| Vault entry point, digest changed | 100 | reject | 100 of 100 rejected |
| **Total** | **415** | 203 accept, 212 reject | **415 of 415 correct** |

Run on 11 December 2026 against block 5,386,981. The script exits 1 if any vector gives the wrong answer.

