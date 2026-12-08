// The owner's post-quantum key backup. The 32-byte seed rebuilds the ML-DSA-65 key, so the file is treated as a
// private key: it is always encrypted with a passphrase (PBKDF2-SHA256 → AES-256-GCM, WebCrypto only), and the
// owner, chain and vault are bound into the ciphertext so a file can't be passed off for another account.
import type { Address, Hex } from "viem";
import { bytesToHex, hexToBytes } from "viem";

export const BACKUP_TYPE = "twinseal-pq-key";
export const MIN_PASSPHRASE = 10;
const ITERATIONS = 600_000; // OWASP's 2023 figure for PBKDF2-HMAC-SHA256

export interface BackupHeader {
  type: typeof BACKUP_TYPE;
  version: 2;
  chainId: number;
  vault: Address;
  owner: Address;
}

export interface EncryptedBackup extends BackupHeader {
  note: string;
  kdf: { name: "PBKDF2-SHA256"; iterations: number; salt: Hex };
  cipher: { name: "AES-256-GCM"; iv: Hex; data: Hex };
}

/** What the ciphertext holds: the seed, or for keys made before seeds the raw key pair. */
export interface BackupSecret {
  seed?: Hex;
  secretKey?: Hex;
  publicKey?: Hex;
}

const enc = new TextEncoder();
const aad = (h: BackupHeader) => enc.encode(`${h.type}:${h.version}:${h.chainId}:${h.vault.toLowerCase()}:${h.owner.toLowerCase()}`);
const buf = (u: Uint8Array) => u.slice().buffer as ArrayBuffer;

async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number) {
  const base = await crypto.subtle.importKey("raw", enc.encode(passphrase.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: buf(salt), iterations },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptBackup(header: Omit<BackupHeader, "type" | "version">, secret: BackupSecret, passphrase: string): Promise<EncryptedBackup> {
  if (passphrase.length < MIN_PASSPHRASE) throw new Error(`Use a passphrase of at least ${MIN_PASSPHRASE} characters.`);
  const h: BackupHeader = { type: BACKUP_TYPE, version: 2, ...header };
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, ITERATIONS);
  const data = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: buf(iv), additionalData: buf(aad(h)) }, key, enc.encode(JSON.stringify(secret))),
  );
  return {
    ...h,
    note: "TwinSeal post-quantum key, encrypted. Treat this file like a private key: with the passphrase it can withdraw from your vault together with your wallet.",
    kdf: { name: "PBKDF2-SHA256", iterations: ITERATIONS, salt: bytesToHex(salt) },
    cipher: { name: "AES-256-GCM", iv: bytesToHex(iv), data: bytesToHex(data) },
  };
}

/** Reads a backup file's JSON. Version 1 files (plaintext, from before encryption) are still accepted. */
export async function openBackup(raw: unknown, passphrase: string): Promise<{ header: BackupHeader | (Omit<BackupHeader, "version"> & { version: 1 }); secret: BackupSecret }> {
  const b = raw as Omit<Partial<EncryptedBackup>, "version"> & BackupSecret & { version?: number };
  if (!b || b.type !== BACKUP_TYPE) throw new Error("That isn't a TwinSeal key backup.");
  if (b.version === 1) {
    const { seed, secretKey, publicKey } = b;
    return { header: { type: BACKUP_TYPE, version: 1, chainId: b.chainId!, vault: b.vault!, owner: b.owner! }, secret: { seed, secretKey, publicKey } };
  }
  if (b.version !== 2 || !b.kdf || !b.cipher) throw new Error("This backup's format isn't supported.");
  const h: BackupHeader = { type: BACKUP_TYPE, version: 2, chainId: b.chainId!, vault: b.vault!, owner: b.owner! };
  const it = Number(b.kdf.iterations);
  if (!Number.isInteger(it) || it < 100_000 || it > 2_000_000) throw new Error("This backup's settings aren't ones TwinSeal writes.");
  const key = await deriveKey(passphrase, hexToBytes(b.kdf.salt), it);
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: buf(hexToBytes(b.cipher.iv)), additionalData: buf(aad(h)) },
      key,
      buf(hexToBytes(b.cipher.data)),
    );
  } catch {
    throw new Error("Wrong passphrase, or the file was changed.");
  }
  return { header: h, secret: JSON.parse(new TextDecoder().decode(plain)) as BackupSecret };
}

/** localStorage name of the "this browser's key has a checked backup" marker. */
export const backupCheckedName = (keyName: string) => `${keyName}:backup-checked`;
