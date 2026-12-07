// ML-DSA-65 helpers for TwinSeal.
// The files in ./zknox are copied from ZKNoxHQ/ETHDILITHIUM (branch mldsa-65, js/), MIT, (c) ZKNoxHQ;
// see ./zknox/LICENSE. They produce FIPS 204 signatures with @noble/post-quantum and expand a public
// key into the two SSTORE2 halves the on-chain verifier reads.
export { keygen, sign, verify, publicKeyToBlob65, hexToBytes, bytesToHex } from "./zknox/mldsa65.js";
