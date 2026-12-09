# Vendored ML-DSA-65 verifier: Shanghai port

This folder is a copy of [ZKNoxHQ/ETHDILITHIUM](https://github.com/ZKNoxHQ/ETHDILITHIUM), branch `mldsa-65`,
commit `4c370bb5ff90d98e1ce8fb96f867126f0fbb9046`, MIT license (see `LICENSE`, © ZKNoxHQ).
The Keccak-f[1600] helper bytecode in `test/f1600_170.hex` comes from
[fireblocks-labs/evm-ml-dsa-verifier](https://github.com/fireblocks-labs/evm-ml-dsa-verifier) (MIT).

Upstream says: **experimental, not audited, do not use in production.** That applies here too.

## What was changed for QDay Aevum (Shanghai EVM)

Aevum runs the Shanghai EVM, which has no `MCOPY`. Upstream compiles for Osaka.

1. `foundry.toml`: `evm_version = "shanghai"` in both profiles.
2. `src/ZKNOX_dilithium_utils.sol` (`slice`) and `src/ZKNOX_shake_fast.sol` (SHAKE256 last block):
   the two inline `mcopy` calls are replaced by a word-by-word copy loop plus a byte loop for the tail.
   The functions stay `pure`.
3. `src/ZKNOX_dilithium65.sol`, the helper binding. Upstream compares `helper.codehash` (EXTCODEHASH) with a
   keccak256 constant, in the constructor and on every `verify`. Aevum is a zkEVM (cdk-erigon, fork ID 12): it
   hashes contract code with Poseidon, so EXTCODEHASH never equals the keccak256 of the code there, and the
   verifier could not be deployed (`BadHelper`). Now the constructor checks `keccak256(helper.code)` against the
   same constant (equal on every chain) and stores the helper's EXTCODEHASH as an immutable; `verify` compares
   with that. Same binding, same runtime size. `test/dilithium65_helper.t.sol` covers it.

Nothing else changed. The Keccak helper bytecode was scanned and contains no Cancun or Osaka opcodes.
The other parameter sets (`ZKNOX_dilithium.sol`, ML-DSA-44) still use upstream's check; they aren't deployed.

## Results after the port (local Shanghai EVM)

- `test/dilithium65KATS.t.sol`: NIST KAT count 0 verifies, 1,558,263 gas (upstream on Osaka: 1,544,360).
- `test/dilithium65_core_packed.t.sol`: 18/18 kernel, fuzz and boundary tests pass.
- `test/dilithium65_vectors.t.sol`: the NIST ACVP sigVer vectors and KAT counts pass
  (run with `--gas-limit 18446744073709551615`; the suite's total gas is above forge's default limit).
- `test/dilithium65_helper.t.sol`: the helper binding (wrong code, no code, code changed after deployment).
- Verifier runtime size: 24,479 bytes (EIP-170 limit: 24,576).

## Checked on Aevum testnet (simulated with `eth_call`, nothing deployed)

- Aevum enforces the 24,576-byte limit exactly (24,577 bytes is refused); the verifier fits.
- Deploying the helper and the verifier, `setKey` and `verify` all run on Aevum's EVM: a real signature returns
  the selector, a tampered one `0xFFFFFFFF`. `setKey` uses 8.47M gas of execution (8.87M as a whole transaction, with its ~40 KB of calldata), `verify` 1.55M (the block limit is 30M).
- zkEVM counters (steps, Keccak, Poseidon) also cap a transaction, apart from gas, and the public RPC's
  `zkevm_estimateCounters` fails, so only real transactions could tell. They fit: on Aevum testnet, `setKey`
  ([8.87M gas](https://explorer-test.qday.info/tx/0x7c2a656f67673a9d2e2f431eab69a27a9a821d7db37fe021f3792d74bef0c588)), a proof of possession
  with one `verify` ([1.72M](https://explorer-test.qday.info/tx/0x4c35ac6f7c37283501628df7e1d25df9842b6f132b47cc36e2011c04ebf9ba1f)) and a mandate
  with ECDSA + `verify` ([1.88M](https://explorer-test.qday.info/tx/0x1060a18a674259df6f054e5c69d6d1e456438d4a733973829dfa7b5c9672ef59)) all went through.

Removed from the copy to keep the repository small: `c-lowram/`, `c-ref/`, `dilizkium/`, `pythonref/`, `js/`
(the ML-DSA-65 JavaScript signer files now live in `packages/pq/src/zknox/`). Tests that call the Python
reference through `ffi` will not run here; the ML-DSA-65 tests above do not need it.
