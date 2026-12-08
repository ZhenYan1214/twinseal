/** ML-DSA-65 (FIPS 204) key pair from a 32-byte seed. */
export function keygen(seed: Uint8Array): { publicKey: Uint8Array; secretKey: Uint8Array };
/** 3309-byte FIPS 204 signature over msg (empty context), as the on-chain verifier expects. */
/**
 * Deterministic by default (rnd = 0^32). `deterministic: false` uses 32 fresh random bytes (hedged signing);
 * `rnd` supplies your own 32 bytes. `context` is at most 255 bytes.
 */
export function sign(
  msg: Uint8Array,
  secretKey: Uint8Array,
  opts?: { context?: Uint8Array; deterministic?: boolean; rnd?: Uint8Array },
): Uint8Array;
export function verify(sig: Uint8Array, msg: Uint8Array, publicKey: Uint8Array, context?: Uint8Array): boolean;
/** The setKey(half0 || half1) calldata for ZKNOX_dilithium65, as a 0x hex string. */
export function publicKeyToBlob65(publicKey: Uint8Array): `0x${string}`;
export function hexToBytes(hex: string): Uint8Array;
export function bytesToHex(bytes: Uint8Array): `0x${string}`;
