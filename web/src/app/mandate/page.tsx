"use client";

import { bytesToHex, hexToBytes, keygen, publicKeyToBlob65, sign } from "@twinseal/pq";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { encodePacked, erc20Abi, getAddress, isAddress, keccak256, parseEventLogs, parseUnits, toBytes, toFunctionSelector, type Address, type Hex } from "viem";
import { useAccount, useConfig } from "wagmi";
import { readContract, signTypedData, simulateContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { explain } from "@/lib/errors";
import { twinSealOn, usd } from "@/lib/twinseal";
import { twinSealVaultAbi, mldsaVerifierAbi } from "@/lib/twinsealAbi";
import { useNetwork } from "@/lib/network";
import { short } from "@/lib/format";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { AtomIcon, CheckIcon, CrossIcon, KeyIcon } from "@/components/Icons";
import { MIN_PASSPHRASE, backupCheckedName, encryptBackup, openBackup, type BackupSecret } from "@/lib/pqBackup";

interface PqKey {
  /** The 32-byte seed the key pair is derived from. Keys made before backups existed don't have one. */
  seed?: Hex;
  publicKey: Hex;
  secretKey: Hex;
}

/** Rebuilds the key from a backup's secret: the seed alone is enough. */
function keyFromSecret(b: BackupSecret): PqKey {
  if (b.seed) {
    const k = keygen(hexToBytes(b.seed));
    return { seed: b.seed, publicKey: bytesToHex(k.publicKey), secretKey: bytesToHex(k.secretKey) };
  }
  if (b.secretKey && b.publicKey) return { publicKey: b.publicKey, secretKey: b.secretKey };
  throw new Error("This file holds no key.");
}

const keyName = (chainId: number, vault: string, owner: string) => `twinseal:pq:${chainId}:${vault.toLowerCase()}:${owner.toLowerCase()}`;
function loadKey(name: string): PqKey | null {
  try {
    const raw = localStorage.getItem(name);
    return raw ? (JSON.parse(raw) as PqKey) : null;
  } catch {
    return null;
  }
}

const MANDATE_TYPES = {
  Mandate: [
    { name: "owner", type: "address" },
    { name: "agent", type: "address" },
    { name: "payeesHash", type: "bytes32" },
    { name: "perPaymentCap", type: "uint128" },
    { name: "dailyCap", type: "uint128" },
    { name: "totalCap", type: "uint128" },
    { name: "approvalThreshold", type: "uint128" },
    { name: "validUntil", type: "uint64" },
    { name: "nonce", type: "uint64" },
  ],
} as const;

export default function MandatePage() {
  const { net } = useNetwork();
  const d = twinSealOn(net.key);
  const config = useConfig();
  const { address, isConnected, chainId } = useAccount();
  const onChain = isConnected && chainId === net.chain.id;
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "good" | "bad" | "warn"; text: string } | null>(null);
  const [pq, setPq] = useState<PqKey | null>(null);
  const [deposit, setDeposit] = useState("1.00");
  const [form, setForm] = useState({
    agent: "",
    payees: "",
    perPayment: "0.20",
    daily: "0.50",
    total: "1.50",
    threshold: "0.10",
    days: "7",
  });
  const [created, setCreated] = useState<Hex | null>(null);
  // backup passphrase (never stored) and whether this browser's key has a backup the owner checked
  const [pass, setPass] = useState("");
  const [pass2, setPass2] = useState("");
  const [backupChecked, setBackupChecked] = useState(false);
  const [downloaded, setDownloaded] = useState(false);

  // fill in the demo agent and shops once per vault; clearing a field afterwards must not refill the other one
  const [filledFor, setFilledFor] = useState<string | null>(null);
  useEffect(() => {
    if (!d || filledFor === d.vault) return;
    setFilledFor(d.vault);
    setForm((f) => ({ ...f, agent: d.demo.agent, payees: Object.values(d.demo.shops).join("\n") }));
  }, [d, filledFor]);
  // true when the key in `pq` was only found under `:pending`: registration may have been mined after the page lost track
  const [fromPending, setFromPending] = useState(false);
  useEffect(() => {
    const name = d && address ? keyName(net.chain.id, d.vault, address) : null;
    const saved = name ? loadKey(name) : null;
    const pending = name && !saved ? loadKey(`${name}:pending`) : null;
    const key = saved ?? pending;
    setPq(key);
    setFromPending(Boolean(pending));
    setBackupChecked(Boolean(name && key && localStorage.getItem(backupCheckedName(name)) === keccak256(key.publicKey)));
  }, [d, address, net.chain.id]);

  const acct = useQuery({
    queryKey: ["twinseal-account", net.chain.id, d?.vault, address],
    enabled: Boolean(d && address),
    queryFn: async () => {
      const [balance, mandateNonce, withdrawNonce, epoch, pqKey] = await readContract(config, {
        address: d!.vault,
        abi: twinSealVaultAbi,
        functionName: "account",
        args: [address!],
        chainId: net.chain.id,
      });
      const wallet = await readContract(config, { address: d!.token, abi: erc20Abi, functionName: "balanceOf", args: [address!], chainId: net.chain.id });
      return { balance, mandateNonce, withdrawNonce, epoch, pqKey, wallet };
    },
  });

  const match = useQuery({
    queryKey: ["pq-match", net.chain.id, d?.vault, address, acct.data?.pqKey, pq?.publicKey],
    enabled: Boolean(d && pq && acct.data && acct.data.pqKey !== "0x"),
    staleTime: Infinity,
    queryFn: async () => {
      const probe = keccak256(crypto.getRandomValues(new Uint8Array(32)));
      const sig = bytesToHex(sign(toBytes(probe), hexToBytes(pq!.secretKey)));
      const ok = await readContract(config, { address: d!.verifier, abi: mldsaVerifierAbi, functionName: "verify", args: [acct.data!.pqKey, probe, sig], chainId: net.chain.id });
      return ok === toFunctionSelector("verify(bytes,bytes32,bytes)");
    },
  });

  // A key saved under `:pending` that the verifier confirms is the one on chain: the registration went through, so
  // keep it as this browser's key. Otherwise the owner would hold a registered key that no page could use or back up.
  useEffect(() => {
    if (!fromPending || !pq || !d || !address || match.data !== true) return;
    const name = keyName(net.chain.id, d.vault, address);
    localStorage.setItem(name, JSON.stringify(pq));
    localStorage.removeItem(`${name}:pending`);
    setFromPending(false);
  }, [fromPending, pq, d, address, net.chain.id, match.data]);

  async function step(label: string, fn: () => Promise<string | void>) {
    setBusy(label);
    setMsg(null);
    try {
      const done = await fn();
      setMsg({ tone: "good", text: done || `${label}: done.` });
    } catch (e) {
      console.error(label, e);
      setMsg({ tone: "bad", text: `${label}: ${explain(e)}` });
    } finally {
      setBusy(null);
      void acct.refetch();
    }
  }
  const tx = async (hash: Hex) => {
    const r = await waitForTransactionReceipt(config, { hash, chainId: net.chain.id });
    if (r.status !== "success") throw new Error("The transaction reverted.");
    return r;
  };

  if (!d)
    return (
      <main className="container page">
        <div className="notice warn">TwinSeal isn&apos;t deployed on {net.label} yet.</div>
      </main>
    );

  const hasChainKey = Boolean(acct.data && acct.data.pqKey !== "0x");
  // the key in this browser counts only if it is the one registered on chain (a probe signature, checked by the verifier)
  const keyMatches = hasChainKey && pq !== null && match.data === true;

  // 1. Post-quantum key: generated here, uploaded to the verifier, registered with a proof of possession
  const makeKey = () =>
    step("Post-quantum key", async () => {
      // never replace a registered key from here: that needs the current key, and would strand this browser's copy
      const [, , , , onChainKey] = await readContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: "account", args: [address!], chainId: net.chain.id });
      if (onChainKey !== "0x") throw new Error("This address already has a post-quantum key on chain. Restore it from your backup instead.");
      const seed = crypto.getRandomValues(new Uint8Array(32));
      const k = keygen(seed);
      const key: PqKey = { seed: bytesToHex(seed), publicKey: bytesToHex(k.publicKey), secretKey: bytesToHex(k.secretKey) };
      const blob = publicKeyToBlob65(k.publicKey);
      setBusy("Uploading the public key (about 9M gas, the biggest step)");
      const sim = await simulateContract(config, { address: d.verifier, abi: mldsaVerifierAbi, functionName: "setKey", args: [blob], chainId: net.chain.id, account: address });
      const pointers = sim.result as Hex;
      await tx(await writeContract(config, { address: d.verifier, abi: mldsaVerifierAbi, functionName: "setKey", args: [blob], chainId: net.chain.id, type: "legacy" }));
      // kept aside until the vault accepts it, so a failed registration never overwrites a working key
      const name = keyName(net.chain.id, d.vault, address!);
      localStorage.setItem(`${name}:pending`, JSON.stringify(key));
      setBusy("Registering it with a proof of possession");
      const [, nonce] = await readContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: "account", args: [address!], chainId: net.chain.id });
      const digest = await readContract(config, {
        address: d.vault,
        abi: twinSealVaultAbi,
        functionName: "setPqKeyDigest",
        args: [address!, keccak256(pointers), nonce],
        chainId: net.chain.id,
      });
      const sig = bytesToHex(sign(toBytes(digest), hexToBytes(key.secretKey)));
      await tx(await writeContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: "setPqKey", args: [pointers, sig, "0x"], chainId: net.chain.id, type: "legacy" }));
      localStorage.setItem(name, JSON.stringify(key));
      localStorage.removeItem(`${name}:pending`);
      setPq(key);
      setFromPending(false);
      setBackupChecked(false);
      return "Your ML-DSA-65 key is registered. Now back it up: choose a passphrase, download the encrypted file and check it. Funding unlocks after that.";
    });

  // Backup and restore. There is deliberately no wallet-only way to replace a lost post-quantum key (that would
  // make the wallet alone enough to take over the vault), so the backup file is the recovery path. The file is
  // encrypted with a passphrase, and funding stays locked in this page until the owner has opened a backup with it.
  const markChecked = (key: PqKey) => {
    localStorage.setItem(backupCheckedName(keyName(net.chain.id, d.vault, address!)), keccak256(key.publicKey));
    setBackupChecked(true);
  };
  const readBackup = async (file: File) => {
    let raw: unknown;
    try {
      raw = JSON.parse(await file.text());
    } catch {
      throw new Error("That file isn't a TwinSeal key backup.");
    }
    const { header, secret } = await openBackup(raw, pass);
    if (header.owner?.toLowerCase() !== address?.toLowerCase()) throw new Error(`This backup belongs to ${short(header.owner ?? "")}, not the connected wallet.`);
    if (header.chainId !== net.chain.id || header.vault?.toLowerCase() !== d.vault.toLowerCase()) throw new Error("This backup is for another network or vault.");
    return keyFromSecret(secret);
  };

  const downloadBackup = () =>
    step("Backup", async () => {
      if (!pq || !address) return;
      if (pass !== pass2) throw new Error("The two passphrases don't match.");
      const file = await encryptBackup(
        { chainId: net.chain.id, vault: d.vault, owner: address },
        pq.seed ? { seed: pq.seed } : { secretKey: pq.secretKey, publicKey: pq.publicKey },
        pass,
      );
      const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `twinseal-pq-key-${address.slice(2, 8).toLowerCase()}-${net.chain.id}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000); // revoking at once can cancel the download in some browsers
      setDownloaded(true);
      return "Encrypted backup downloaded. Now check it: pick the file below, with the same passphrase.";
    });

  const checkBackup = (file: File) =>
    step("Check backup", async () => {
      const key = await readBackup(file);
      if (!pq || key.publicKey !== pq.publicKey) throw new Error("This backup holds a different key from the one in this browser.");
      markChecked(key);
      setPass2("");
      return "Backup checked: it opens with your passphrase and holds the key registered on chain. You can fund the vault now.";
    });

  const restore = (file: File) =>
    step("Restore key", async () => {
      const key = await readBackup(file);
      // prove it's the key registered on chain: sign a throwaway digest and ask the verifier contract
      const probe = keccak256(crypto.getRandomValues(new Uint8Array(32)));
      const sig = bytesToHex(sign(toBytes(probe), hexToBytes(key.secretKey)));
      const ok = await readContract(config, { address: d.verifier, abi: mldsaVerifierAbi, functionName: "verify", args: [acct.data!.pqKey, probe, sig], chainId: net.chain.id });
      if (ok !== toFunctionSelector("verify(bytes,bytes32,bytes)")) throw new Error("This key doesn't match the one registered on chain.");
      localStorage.setItem(keyName(net.chain.id, d.vault, address!), JSON.stringify(key));
      setPq(key);
      markChecked(key);
      return "Key restored and checked against the chain. You can withdraw and seal mandates from this browser.";
    });

  // 2. Deposit
  const doDeposit = () =>
    step("Deposit", async () => {
      const amount = parseUnits(deposit, 6);
      if (net.key === "local" && (acct.data?.wallet ?? 0n) < amount) {
        await tx(
          await writeContract(config, {
            address: d.token,
            abi: [{ type: "function", name: "mint", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "amount", type: "uint256" }], outputs: [] }] as const,
            functionName: "mint",
            args: [address!, amount],
            chainId: net.chain.id,
            type: "legacy",
          }),
        );
      }
      await tx(await writeContract(config, { address: d.token, abi: erc20Abi, functionName: "approve", args: [d.vault, amount], chainId: net.chain.id, type: "legacy" }));
      await tx(await writeContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: "deposit", args: [address!, amount], chainId: net.chain.id, type: "legacy" }));
      return `Deposited ${deposit} tUSD8. Only a mandate can spend it, and only you can withdraw it.`;
    });

  // 3. Mandate: the wallet signs EIP-712 (ECDSA), this browser signs the same digest with ML-DSA-65
  const doMandate = () =>
    step("Mandate", async () => {
      if (!pq) throw new Error("This browser doesn't hold your post-quantum key.");
      if (!isAddress(form.agent)) throw new Error("The agent must be a 0x address.");
      const list = form.payees.split(/[\s,]+/).filter(Boolean);
      if (!list.length || list.length > 16 || !list.every((a) => isAddress(a))) throw new Error("Payees: 1 to 16 0x addresses.");
      const payees = [...new Set(list.map((a) => getAddress(a)))].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1)) as Address[];
      const [, nonce] = await readContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: "account", args: [address!], chainId: net.chain.id });
      const m = {
        owner: address!,
        agent: getAddress(form.agent),
        payeesHash: keccak256(encodePacked(["address[]"], [payees])),
        perPaymentCap: parseUnits(form.perPayment, 6),
        dailyCap: parseUnits(form.daily, 6),
        totalCap: parseUnits(form.total, 6),
        approvalThreshold: parseUnits(form.threshold, 6),
        validUntil: BigInt(Math.floor(Date.now() / 1000) + Math.round(Number(form.days) * 86400)),
        nonce,
      };
      setBusy("Sign the mandate in your wallet (ECDSA)");
      const ecdsaSig = await signTypedData(config, {
        domain: { name: "TwinSealVault", version: "1", chainId: net.chain.id, verifyingContract: d.vault },
        types: MANDATE_TYPES,
        primaryType: "Mandate",
        message: m,
      });
      setBusy("Signing with ML-DSA-65 in this browser");
      const digest = await readContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: "mandateDigest", args: [m], chainId: net.chain.id });
      const pqSig = bytesToHex(sign(toBytes(digest), hexToBytes(pq.secretKey)));
      setBusy("Submitting the mandate (the vault checks both signatures)");
      const r = await tx(
        await writeContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: "createMandate", args: [m, payees, ecdsaSig, pqSig], chainId: net.chain.id, type: "legacy" }),
      );
      const ev = parseEventLogs({ abi: twinSealVaultAbi, logs: r.logs, eventName: "MandateCreated" })[0];
      setCreated(ev?.args.mandateId ?? null);
      return `Mandate created. Both signatures were checked on chain, the ML-DSA-65 one by the post-quantum verifier contract.`;
    });

  // 4. Withdraw: only the owner, and only with the post-quantum key
  const doWithdraw = () =>
    step("Withdraw", async () => {
      if (!pq) throw new Error("This browser doesn't hold your post-quantum key.");
      const [balance, , withdrawNonce] = await readContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: "account", args: [address!], chainId: net.chain.id });
      const digest = await readContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: "withdrawDigest", args: [address!, address!, balance, withdrawNonce], chainId: net.chain.id });
      const sig = bytesToHex(sign(toBytes(digest), hexToBytes(pq.secretKey)));
      await tx(await writeContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: "withdraw", args: [address!, balance, sig], chainId: net.chain.id, type: "legacy" }));
      return `Withdrew ${usd(balance)} tUSD8 to your wallet.`;
    });

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const funded = Boolean(acct.data && acct.data.balance > 0n);
  const done = [keyMatches && backupChecked, funded, Boolean(created), false];
  const current = done.findIndex((x) => !x);
  const stepCls = (i: number) => (done[i] ? "done" : i === current ? "now" : "");
  const stepNames = ["Post-quantum key", "Fund the vault", "Seal a mandate", "Withdraw"];

  // Plain functions, not components: a component defined here would remount and drop focus on every keystroke.
  const passField = (label: string, value: string, setValue: (v: string) => void) => (
    <label className="field" key={label}>
      <span>{label}</span>
      <input className="input" type="password" autoComplete="new-password" minLength={MIN_PASSPHRASE} value={value} onChange={(e) => setValue(e.target.value)} placeholder={`${MIN_PASSPHRASE}+ characters`} />
    </label>
  );
  const fileInput = (run: (f: File) => void) => (
    <input
      type="file"
      accept="application/json,.json"
      hidden
      disabled={!onChain || Boolean(busy) || pass.length < MIN_PASSPHRASE}
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) run(f);
        e.target.value = "";
      }}
    />
  );
  const money = (k: keyof typeof form, label: string) => (
    <label className="field" key={k}>
      <span>{label}</span>
      <div className="input-wrap">
        <input className="input num" inputMode="decimal" value={form[k]} onChange={set(k)} />
        <span className="suffix">tUSD8</span>
      </div>
    </label>
  );

  return (
    <main className="container page">
      <div className="page-head">
        <div>
          <h1>Your mandate</h1>
          <p>Give an agent a budget. Granting power takes two seals; taking it away takes one click.</p>
        </div>
        {address ? <span className="badge good"><span className="dot" /> {short(address)}</span> : <span className="badge">Wallet not connected</span>}
      </div>

      {!onChain && (
        <div className="notice" style={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
          <span>Connect a wallet on {net.chain.name} to set up your own mandate. The Playground needs no wallet.</span>
          <ConnectButton label="Connect wallet" showBalance={false} chainStatus="none" />
        </div>
      )}

      <div className="stepper">
        <nav className="stepper-nav" aria-label="Steps">
          {stepNames.map((n, i) => (
            <a key={n} href={`#step-${i + 1}`}>
              <span className={`step-num ${stepCls(i)}`}>{done[i] ? <CheckIcon size={11} /> : i + 1}</span>
              {n}
            </a>
          ))}
        </nav>

        <div className="stepper-body">
          <section className="panel" id="step-1">
            <div className="panel-head">
              <div className="panel-title">
                <span className={`step-num ${stepCls(0)}`}>{done[0] ? <CheckIcon size={11} /> : 1}</span>
                <div>
                  <h2>Post-quantum key</h2>
                  <p>An ML-DSA-65 key made in this browser. Its public half is registered on chain.</p>
                </div>
              </div>
              <span className="seal-icon pq"><AtomIcon size={15} /></span>
            </div>
            <div className="panel-body">
              {!acct.isSuccess || (hasChainKey && pq && match.isPending) ? (
                <p className="fine">{onChain ? "Reading your account from the chain…" : "Connect a wallet to see your key."}</p>
              ) : hasChainKey ? (
                keyMatches ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    {backupChecked ? (
                      <div className="done-line"><span className="step-icon good"><CheckIcon size={12} /></span> Registered on chain, and your encrypted backup is checked.</div>
                    ) : (
                      <div className="notice warn">Registered on chain. Back the key up before you fund the vault: without the key you can still revoke, but not withdraw. No wallet-only recovery exists, on purpose.</div>
                    )}
                    <details open={!backupChecked}>
                      <summary className="fine" style={{ cursor: "pointer" }}>{backupChecked ? "Make another backup" : "Back up the key"}</summary>
                      <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 12 }}>
                        <div className="inline-form">
                          {passField("Passphrase", pass, setPass)}
                          {passField("Same passphrase again", pass2, setPass2)}
                          <button className={`btn sm ${backupChecked || downloaded ? "secondary" : ""}`} disabled={Boolean(busy) || pass.length < MIN_PASSPHRASE || pass !== pass2} onClick={downloadBackup}>
                            Download encrypted backup
                          </button>
                        </div>
                        <label className={`btn sm ${downloaded && !backupChecked ? "" : "secondary"}`} style={{ alignSelf: "flex-start" }} aria-disabled={pass.length < MIN_PASSPHRASE}>
                          Check the backup file
                          {fileInput(checkBackup)}
                        </label>
                        <span className="fine">
                          The file holds your post-quantum key, encrypted with this passphrase (AES-256-GCM, key from PBKDF2-SHA256). Treat it like a private key: keep it offline, and the passphrase somewhere else. The passphrase isn&apos;t stored anywhere.
                        </span>
                      </div>
                    </details>
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    <div className="notice warn">{pq ? "The key in this browser isn't the one registered on chain." : "This address has a key on chain, but this browser doesn't hold it."} Restore it from your backup file.</div>
                    <div className="inline-form">
                      {passField("Backup passphrase", pass, setPass)}
                      <label className="btn sm secondary">
                        Restore from backup
                        {fileInput(restore)}
                      </label>
                    </div>
                  </div>
                )
              ) : (
                <>
                  <button className="btn" disabled={!onChain || Boolean(busy)} onClick={makeKey}>
                    <KeyIcon size={14} /> Create and register key
                  </button>
                  <p className="fine" style={{ marginTop: 10 }}>About 9M gas, once. The key is made from a 32-byte seed in this browser. Next you back it up to a passphrase-encrypted file and check that file before funding.</p>
                </>
              )}
            </div>
          </section>

          <section className="panel" id="step-2">
            <div className="panel-head">
              <div className="panel-title">
                <span className={`step-num ${stepCls(1)}`}>{done[1] ? <CheckIcon size={11} /> : 2}</span>
                <div>
                  <h2>Fund the vault</h2>
                  <p>Only a mandate can spend it. Only you can withdraw it.</p>
                </div>
              </div>
            </div>
            <div className="panel-body">
              <div className="balances">
                <div className="balance">
                  <span className="label">In the vault</span>
                  <div className="kpi-value num">{acct.data ? usd(acct.data.balance) : "—"}<small>tUSD8</small></div>
                </div>
                <div className="balance">
                  <span className="label">In your wallet</span>
                  <div className="kpi-value num">{acct.data ? usd(acct.data.wallet) : "—"}<small>tUSD8</small></div>
                </div>
              </div>
              <div className="inline-form">
                <label className="field">
                  <span>Amount{net.key === "local" ? " · test tokens are minted for you" : ""}</span>
                  <div className="input-wrap">
                    <input className="input num" inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} />
                    <span className="suffix">tUSD8</span>
                  </div>
                </label>
                <button className="btn" disabled={!onChain || Boolean(busy) || !keyMatches || !backupChecked} onClick={doDeposit}>
                  Deposit
                </button>
              </div>
              {onChain && !(keyMatches && backupChecked) && (
                <p className="fine" style={{ marginTop: 10 }}>Funding unlocks once your post-quantum key is registered and its backup is checked (step 1), so money never sits in a vault you couldn&apos;t withdraw from.</p>
              )}
            </div>
          </section>

          <section className="panel" id="step-3">
            <div className="panel-head">
              <div className="panel-title">
                <span className={`step-num ${stepCls(2)}`}>{done[2] ? <CheckIcon size={11} /> : 3}</span>
                <div>
                  <h2>Seal a mandate</h2>
                  <p>Signed by your wallet (ECDSA) and this browser (ML-DSA-65). The vault checks both.</p>
                </div>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <span className="badge accent">ECDSA</span>
                <span className="badge pq">ML-DSA-65</span>
              </div>
            </div>
            <div className="panel-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <label className="field">
                <span>Agent</span>
                <input className="input mono" value={form.agent} onChange={set("agent")} spellCheck={false} />
              </label>
              <label className="field">
                <span>Allowed payees · one per line, up to 16</span>
                <textarea className="input mono" value={form.payees} onChange={set("payees")} spellCheck={false} />
              </label>
              <div className="form-grid">
                {money("perPayment", "Per payment")}
                {money("daily", "Per day")}
                {money("total", "In total")}
                {money("threshold", "You approve above")}
                <label className="field">
                  <span>Valid for</span>
                  <div className="input-wrap">
                    <input className="input num" inputMode="numeric" value={form.days} onChange={set("days")} />
                    <span className="suffix">days</span>
                  </div>
                </label>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <button className="btn" disabled={!onChain || !keyMatches || Boolean(busy)} onClick={doMandate}>
                  Sign with both keys
                </button>
                {!keyMatches && <span className="fine">Needs the post-quantum key from step 1.</span>}
              </div>
              {created && (
                <div className="done-line">
                  <span className="step-icon good"><CheckIcon size={12} /></span>
                  Mandate <span className="addr">{created.slice(0, 10)}…{created.slice(-4)}</span> is live.
                </div>
              )}
            </div>
          </section>

          <section className="panel" id="step-4">
            <div className="panel-head">
              <div className="panel-title">
                <span className="step-num">4</span>
                <div>
                  <h2>Withdraw everything</h2>
                  <p>Needs your address and your post-quantum signature. A stolen agent key has neither.</p>
                </div>
              </div>
            </div>
            <div className="panel-body">
              <button className="btn secondary" disabled={!onChain || !keyMatches || Boolean(busy) || !acct.data?.balance} onClick={doWithdraw}>
                Withdraw to my wallet
              </button>
            </div>
          </section>
        </div>
      </div>

      {(busy || msg) && (
        <div className="toast-stack">
          <div className={`toast ${msg?.tone === "good" ? "good" : msg?.tone === "bad" ? "bad" : ""}`} role="status">
            {busy ? <span className="spinner" /> : msg?.tone === "good" ? <CheckIcon /> : <CrossIcon />}
            <span>{busy ? `${busy}…` : msg?.text}</span>
            {!busy && (
              <button className="close" aria-label="Dismiss" onClick={() => setMsg(null)}>
                ×
              </button>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
