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

Nothing else changed. The Keccak helper bytecode was scanned and contains no Cancun or Osaka opcodes.

## Results after the port (local Shanghai EVM)

- `test/dilithium65KATS.t.sol`: NIST KAT count 0 verifies, 1,558,263 gas (upstream on Osaka: 1,544,360).
- `test/dilithium65_core_packed.t.sol`: 18/18 kernel, fuzz and boundary tests pass.
- `test/dilithium65_vectors.t.sol`: the NIST ACVP sigVer vectors and KAT counts pass
  (run with `--gas-limit 18446744073709551615`; the suite's total gas is above forge's default limit).
- Verifier runtime size: 24,479 bytes (EIP-170 limit: 24,576).

Removed from the copy to keep the repository small: `c-lowram/`, `c-ref/`, `dilizkium/`, `pythonref/`, `js/`
(the ML-DSA-65 JavaScript signer files now live in `packages/pq/src/zknox/`). Tests that call the Python
reference through `ffi` will not run here; the ML-DSA-65 tests above do not need it.
