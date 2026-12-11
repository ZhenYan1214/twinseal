"use client";

import { links } from "@aevum-kit/aevum";
import { bytesToHex, hexToBytes, keygen, publicKeyToBlob65, sign } from "@twinseal/pq";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { encodePacked, erc20Abi, getAddress, hashTypedData, isAddress, keccak256, parseEventLogs, parseUnits, toBytes, toFunctionSelector, type Address, type Hex } from "viem";
import { useAccount, useConfig } from "wagmi";
import { readContract, signTypedData, simulateContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { explain } from "@/lib/errors";
import { twinSealOn, usd } from "@/lib/twinseal";
import { twinSealVaultAbi, mldsaVerifierAbi } from "@/lib/twinsealAbi";
import { useNetwork } from "@/lib/network";
import { short } from "@/lib/format";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { CheckIcon, CrossIcon } from "@/components/Icons";
import { MIN_PASSPHRASE, backupCheckedName, encryptBackup, openBackup, type BackupSecret } from "@/lib/pqBackup";
import { checkMandate, type MandateField } from "@/lib/mandateChecks";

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
    { name: "payees", type: "address[]" },
    { name: "perPaymentCap", type: "uint128" },
    { name: "dailyCap", type: "uint128" },
    { name: "totalCap", type: "uint128" },
    { name: "approvalThreshold", type: "uint128" },
    { name: "openCap", type: "uint128" },
    { name: "openDailyCap", type: "uint128" },
    { name: "openTrust", type: "uint32" },
    { name: "validUntil", type: "uint64" },
    { name: "nonce", type: "uint64" },
  ],
} as const;
const WITHDRAW_TYPES = {
  Withdraw: [
    { name: "owner", type: "address" },
    { name: "to", type: "address" },
    { name: "amount", type: "uint128" },
    { name: "nonce", type: "uint64" },
    { name: "deadline", type: "uint64" },
  ],
} as const;
const SET_PQ_KEY_TYPES = {
  SetPqKey: [
    { name: "owner", type: "address" },
    { name: "keyHash", type: "bytes32" },
    { name: "nonce", type: "uint64" },
  ],
} as const;

/**
 * The post-quantum key signs a digest this page computes itself. The vault's own digest is read too and must match:
 * a node that answered with a different digest (say, a withdrawal to someone else) would otherwise get it signed.
 */
async function checkedDigest(local: Hex, fromVault: Promise<Hex>): Promise<Hex> {
  if ((await fromVault).toLowerCase() !== local.toLowerCase())
    throw new Error("The vault's digest doesn't match the one computed in this browser, so nothing was signed. The network node may be faulty or tampered with.");
  return local;
}

export default function MandatePage() {
  const { net } = useNetwork();
  const d = twinSealOn(net.key);
  const config = useConfig();
  const domainOf = () => ({ name: "TwinSealVault", version: "2", chainId: net.chain.id, verifyingContract: d!.vault }) as const;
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
    openCap: "0.02",
    openDaily: "0.20",
    openTrust: "2",
  });
  // open spending: off means the list only, as before
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<Hex | null>(null);
  // which wizard step is open; null follows the first unfinished one
  const [openStep, setOpenStep] = useState<number | null>(null);
  const [newPayee, setNewPayee] = useState("");
  const [payeeError, setPayeeError] = useState<string | null>(null);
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
      setOpenStep(null);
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
      const digest = await checkedDigest(
        hashTypedData({ domain: domainOf(), types: SET_PQ_KEY_TYPES, primaryType: "SetPqKey", message: { owner: address!, keyHash: keccak256(pointers), nonce } }),
        readContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: "setPqKeyDigest", args: [address!, keccak256(pointers), nonce], chainId: net.chain.id }),
      );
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
      const list = form.payees.split(/[\s,]+/).filter(Boolean);
      const problem = checkMandate({ ...form, payees: list }, { owner: address, vault: d.vault, open }).errors[0];
      if (problem) throw new Error(problem.text);
      const payees = [...new Set(list.map((a) => getAddress(a)))].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1)) as Address[];
      const [, nonce] = await readContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: "account", args: [address!], chainId: net.chain.id });
      const m = {
        owner: address!,
        agent: getAddress(form.agent.trim()),
        payeesHash: keccak256(encodePacked(["address[]"], [payees])),
        perPaymentCap: parseUnits(form.perPayment.trim(), 6),
        dailyCap: parseUnits(form.daily.trim(), 6),
        totalCap: parseUnits(form.total.trim(), 6),
        approvalThreshold: parseUnits(form.threshold.trim(), 6),
        openCap: open ? parseUnits(form.openCap.trim(), 6) : 0n,
        openDailyCap: open ? parseUnits(form.openDaily.trim(), 6) : 0n,
        openTrust: open ? Number(form.openTrust.trim()) : 0,
        validUntil: BigInt(Math.floor(Date.now() / 1000) + Math.round(Number(form.days) * 86400)),
        nonce,
      };
      setBusy("Sign the mandate in your wallet (ECDSA)");
      const { payeesHash: _, ...fields } = m;
      const typed = { domain: domainOf(), types: MANDATE_TYPES, primaryType: "Mandate", message: { ...fields, payees } } as const;
      const ecdsaSig = await signTypedData(config, typed);
      setBusy("Signing with ML-DSA-65 in this browser");
      const digest = await checkedDigest(
        hashTypedData(typed),
        readContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: "mandateDigest", args: [m], chainId: net.chain.id }),
      );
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
      // the signature stops working after 30 minutes if it is never used
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 30 * 60);
      const digest = await checkedDigest(
        hashTypedData({ domain: domainOf(), types: WITHDRAW_TYPES, primaryType: "Withdraw", message: { owner: address!, to: address!, amount: balance, nonce: withdrawNonce, deadline } }),
        readContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: "withdrawDigest", args: [address!, address!, balance, withdrawNonce, deadline], chainId: net.chain.id }),
      );
      const sig = bytesToHex(sign(toBytes(digest), hexToBytes(pq.secretKey)));
      await tx(await writeContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: "withdraw", args: [address!, balance, deadline, sig], chainId: net.chain.id, type: "legacy" }));
      return `Withdrew ${usd(balance)} tUSD8 to your wallet.`;
    });

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const funded = Boolean(acct.data && acct.data.balance > 0n);
  const done = [keyMatches && backupChecked, funded, Boolean(created), false];
  const current = Math.max(0, done.findIndex((x) => !x));
  // the open step follows the first unfinished one, unless the owner opened another
  const active = openStep ?? current;
  const stepCls = (i: number) => (done[i] ? "done" : i === current ? "now" : "");

  // payees: known demo shops are shown by name
  const shopName = new Map(Object.entries(d.demo.shops).map(([n, a]) => [a.toLowerCase(), n]));
  const payeeList = form.payees.split(/[\s,]+/).filter(Boolean);
  const checks = checkMandate({ ...form, payees: payeeList }, { owner: address, vault: d.vault, balance: acct.data?.balance, open });
  /** What the checks say about one field: errors in red, then warnings in yellow. */
  const issues = (field: MandateField) => (
    <>
      {checks.errors.filter((i) => i.field === field).map((i) => (
        <small key={i.text} className="field-hint bad" role="alert">{i.text}</small>
      ))}
      {checks.warnings.filter((i) => i.field === field).map((i) => (
        <small key={i.text} className="field-hint warn">{i.text}</small>
      ))}
    </>
  );
  const setPayees = (list: string[]) => setForm((f) => ({ ...f, payees: list.join("\n") }));
  const addPayee = () => {
    const a = newPayee.trim();
    if (!isAddress(a)) return setPayeeError("That isn't a 0x address.");
    if (payeeList.some((p) => p.toLowerCase() === a.toLowerCase())) return setPayeeError("Already on the list.");
    if (payeeList.length >= 16) return setPayeeError("Up to 16 payees.");
    setPayees([...payeeList, a]);
    setNewPayee("");
    setPayeeError(null);
  };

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
  const money = (k: keyof typeof form, label: string, hint: string, unit = "tUSD8") => (
    <label className="field" key={k}>
      <span>{label}</span>
      <div className="input-wrap">
        <input className="input num" inputMode="decimal" value={form[k]} onChange={set(k)} />
        <span className="suffix">{unit}</span>
      </div>
      <small className="field-hint">{hint}</small>
      {issues(k as MandateField)}
    </label>
  );

  /** One step of the wizard: only the open one shows its body; a finished one shows a one-line summary. */
  const wizardStep = (i: number, title: string, sub: string, summary: string | null, body: ReactNode) => {
    const open = i === active;
    return (
      <li className={`wz-step${open ? " open" : ""}${done[i] ? " done" : ""}`} key={title}>
        <div className="wz-head">
          <span className={`step-num ${stepCls(i)}`}>{done[i] ? <CheckIcon size={11} /> : i + 1}</span>
          <div className="wz-title">
            <h2>{title}</h2>
            {open ? <p>{sub}</p> : done[i] && summary ? <p className="wz-summary">{summary}</p> : <p className="wz-peek">{sub}</p>}
          </div>
          {!open && (
            <button type="button" className="wz-edit" onClick={() => setOpenStep(i)}>
              {done[i] ? "Edit" : i < current ? "Open" : "Look ahead"}
            </button>
          )}
        </div>
        {open && <div className="wz-body">{body}</div>}
      </li>
    );
  };

  const stepTitles = ["Make your post-quantum key", "Add money to the vault", "Set your agent's spending rules", "Take your money back"];

  return (
    <main className="container page narrow">
      <div className="page-head">
        <div>
          <h1>Your mandate</h1>
          <p>Give an AI agent a budget it can&apos;t break. Four steps; granting power takes two seals, taking it away takes one click.</p>
        </div>
        {address ? <span className="badge good"><span className="dot" /> {short(address)}</span> : <span className="badge">Wallet not connected</span>}
      </div>

      {!onChain && (
        <div className="notice" style={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
          <span style={{ flex: "1 1 320px" }}>
            Connect a wallet on {net.chain.name} to set up your own mandate. The Playground needs no wallet.
            {net.key === "aevum" && (
              <>
                {" "}
                Gas is paid in tQDAY, free from the{" "}
                <a href={links.faucetWeb} target="_blank" rel="noreferrer">
                  QDay faucet
                </a>
                ; the tUSD8 to deposit comes from the <code>/faucet</code> command in the{" "}
                <a href="https://discord.gg/bYPhjmrSfK" target="_blank" rel="noreferrer">
                  QDay Discord
                </a>
                .
              </>
            )}
          </span>
          <ConnectButton label="Connect wallet" showBalance={false} chainStatus="none" />
        </div>
      )}

      <div className="wz-progress" aria-label={`Step ${current + 1} of 4`}>
        {stepTitles.map((t, i) => (
          <span key={t} className={done[i] ? "done" : i === current ? "now" : ""} />
        ))}
        <span className="wz-progress-label">
          {done.slice(0, 3).every(Boolean) ? "All set up" : `Step ${current + 1} of 4 · ${stepTitles[current]}`}
        </span>
      </div>

      <ol className="wizard">
        {wizardStep(
          0,
          stepTitles[0],
          "A second key, made in this browser. Your wallet alone can't move money out of the vault, so a stolen wallet isn't enough.",
          "Registered on chain · backup checked",
          !acct.isSuccess || (hasChainKey && pq && match.isPending) ? (
            <p className="fine">{onChain ? "Reading your account from the chain…" : "Connect a wallet first."}</p>
          ) : hasChainKey ? (
            keyMatches ? (
              <div className="wz-stack">
                {backupChecked ? (
                  <div className="done-line"><span className="step-icon good"><CheckIcon size={12} /></span> Your key is registered, and your encrypted backup is checked.</div>
                ) : (
                  <div className="notice warn">
                    Your key is registered. Now back it up: without it you can still switch your agent off, but you can&apos;t take your money out. There is no
                    wallet-only recovery, on purpose.
                  </div>
                )}
                <div className="wz-sub">
                  <span className="label">{backupChecked ? "Make another backup" : "1 · Download a backup"}</span>
                  <div className="inline-form">
                    {passField("Passphrase", pass, setPass)}
                    {passField("Same passphrase again", pass2, setPass2)}
                    <button className={`btn ${backupChecked || downloaded ? "secondary" : ""}`} disabled={Boolean(busy) || pass.length < MIN_PASSPHRASE || pass !== pass2} onClick={downloadBackup}>
                      Download encrypted backup
                    </button>
                  </div>
                </div>
                <div className="wz-sub">
                  <span className="label">{backupChecked ? "Check a backup" : "2 · Check that it opens"}</span>
                  <label className={`btn ${downloaded && !backupChecked ? "" : "secondary"}`} style={{ alignSelf: "flex-start" }} aria-disabled={pass.length < MIN_PASSPHRASE}>
                    Pick the backup file
                    {fileInput(checkBackup)}
                  </label>
                </div>
                <p className="fine">
                  The file is encrypted with your passphrase (AES-256-GCM, PBKDF2-SHA256). Keep it offline and the passphrase somewhere else. The passphrase
                  isn&apos;t stored anywhere.
                </p>
              </div>
            ) : (
              <div className="wz-stack">
                <div className="notice warn">
                  {pq ? "The key in this browser isn't the one registered on chain." : "Your address has a key on chain, but this browser doesn't hold it."} Restore it
                  from your backup file.
                </div>
                <div className="inline-form">
                  {passField("Backup passphrase", pass, setPass)}
                  <label className="btn secondary">
                    Restore from backup
                    {fileInput(restore)}
                  </label>
                </div>
              </div>
            )
          ) : (
            <div className="wz-stack">
              <button className="btn lg" style={{ alignSelf: "flex-start" }} disabled={!onChain || Boolean(busy)} onClick={makeKey}>
                Create my key
              </button>
              <p className="fine">Two transactions, once (about 9M gas). Next you&apos;ll save an encrypted backup and check it.</p>
            </div>
          ),
        )}

        {wizardStep(
          1,
          stepTitles[1],
          "Only your spending rules can pay from it, and only you can take it out.",
          acct.data ? `${usd(acct.data.balance)} tUSD8 in the vault` : null,
          <div className="wz-stack">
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
              <p className="fine">This unlocks after step 1, so your money never sits in a vault you couldn&apos;t take it out of.</p>
            )}
          </div>,
        )}

        {wizardStep(
          2,
          stepTitles[2],
          "Who it may pay and how much. You sign with your wallet and your post-quantum key; the vault checks both.",
          created ? `Rules ${created.slice(0, 10)}… are live` : null,
          <div className="wz-stack">
            <label className="field">
              <span>Your agent&apos;s address</span>
              <input className="input mono" value={form.agent} onChange={set("agent")} spellCheck={false} />
              {form.agent.trim().toLowerCase() === d.demo.agent.toLowerCase() && <small className="field-hint">The demo agent, the one the Playground uses.</small>}
              {issues("agent")}
            </label>

            <div className="field">
              <span>It may pay only these</span>
              <ul className="payee-list">
                {payeeList.map((a) => (
                  <li key={a}>
                    <span className="dot" />
                    <b>{shopName.get(a.toLowerCase()) ?? "Payee"}</b>
                    <span className="addr">{short(a)}</span>
                    <button type="button" className="wz-edit" aria-label={`Remove ${a}`} onClick={() => setPayees(payeeList.filter((p) => p !== a))}>
                      Remove
                    </button>
                  </li>
                ))}
                {!payeeList.length && <li className="fine">{open ? "Nobody on the list: every payee goes through the rule below." : "Nobody yet. Add at least one."}</li>}
              </ul>
              <div className="inline-form">
                <input
                  className="input mono"
                  style={{ flex: "1 1 240px" }}
                  placeholder="0x… address to add"
                  value={newPayee}
                  spellCheck={false}
                  onChange={(e) => {
                    setNewPayee(e.target.value);
                    setPayeeError(null);
                  }}
                  onKeyDown={(e) => e.key === "Enter" && addPayee()}
                />
                <button type="button" className="btn secondary" onClick={addPayee} disabled={!newPayee.trim()}>
                  + Add
                </button>
              </div>
              {payeeError && <small className="field-hint bad">{payeeError}</small>}
              {issues("payees")}
            </div>

            <div className="form-grid">
              {money("perPayment", "Most per payment", "Anything bigger is blocked.")}
              {money("threshold", "Ask me above", "Bigger payments wait until you approve them.")}
              {money("daily", "Most per day", "Counted from midnight UTC.")}
              {money("total", "Most in total", "The most it can ever spend.")}
              {money("days", "Valid for", "After that the rules stop working.", "days")}
            </div>

            <div className="open-box">
              <label className="check">
                <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />
                <span>
                  <b>Also let it pay shops that other owners vouch for</b>
                  <small>
                    Small payments to addresses that aren&apos;t on your list, when enough other owners have listed or approved them and nobody has flagged
                    them. A flagged address is refused. Anyone else waits for you.
                  </small>
                </span>
              </label>
              {open && (
                <div className="form-grid">
                  {money("openCap", "Most per payment, off the list", "Keep it small: it is the most one bad shop could take.")}
                  {money("openDaily", "Most per day, off the list", "Counted inside your daily limit.")}
                  {money("openTrust", "Owners who must vouch", "Fewer than this, and the payment waits for you.", "owners")}
                </div>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <button className="btn lg" disabled={!onChain || !keyMatches || Boolean(busy) || checks.errors.length > 0} onClick={doMandate}>
                Sign with both keys
              </button>
              <span className="badge accent">Wallet</span>
              <span className="badge pq">Post-quantum key</span>
            </div>
            {checks.errors.length > 0 ? (
              <p className="field-hint bad">Fix {checks.errors.length === 1 ? "the field" : `the ${checks.errors.length} fields`} marked in red to sign.</p>
            ) : checks.warnings.length > 0 ? (
              <p className="field-hint warn">
                {checks.warnings.length === 1 ? "One thing" : `${checks.warnings.length} things`} above may not be what you meant. You can still sign.
              </p>
            ) : null}
            {!keyMatches && <p className="fine">Needs your post-quantum key from step 1.</p>}
            {created && (
              <div className="done-line">
                <span className="step-icon good"><CheckIcon size={12} /></span>
                Rules <span className="addr">{created.slice(0, 10)}…{created.slice(-4)}</span> are live.
              </div>
            )}
          </div>,
        )}

        {wizardStep(
          3,
          stepTitles[3],
          "Moves everything in the vault back to your wallet. It needs your post-quantum key, which a stolen agent key doesn't have.",
          null,
          <div className="wz-stack">
            <button className="btn secondary" style={{ alignSelf: "flex-start" }} disabled={!onChain || !keyMatches || Boolean(busy) || !acct.data?.balance} onClick={doWithdraw}>
              Withdraw {acct.data ? usd(acct.data.balance) : ""} tUSD8 to my wallet
            </button>
          </div>,
        )}
      </ol>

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
