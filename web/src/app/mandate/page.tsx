"use client";

import { bytesToHex, hexToBytes, keygen, publicKeyToBlob65, sign } from "@twinseal/pq";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { encodePacked, erc20Abi, getAddress, isAddress, keccak256, parseEventLogs, parseUnits, toBytes, type Address, type Hex } from "viem";
import { useAccount, useConfig } from "wagmi";
import { readContract, signTypedData, simulateContract, waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { explain } from "@/lib/errors";
import { twinSealOn, usd } from "@/lib/twinseal";
import { twinSealVaultAbi, mldsaVerifierAbi } from "@/lib/twinsealAbi";
import { useNetwork } from "@/lib/network";
import { short } from "@/lib/order";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { AtomIcon, CheckIcon, CrossIcon, KeyIcon } from "@/components/Icons";

interface PqKey {
  publicKey: Hex;
  secretKey: Hex;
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

  useEffect(() => {
    if (d && !form.agent) setForm((f) => ({ ...f, agent: d.demo.agent, payees: Object.values(d.demo.shops).join("\n") }));
  }, [d, form.agent]);
  useEffect(() => {
    setPq(d && address ? loadKey(keyName(net.chain.id, d.vault, address)) : null);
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
  const keyMatches = hasChainKey && pq !== null;

  // 1. Post-quantum key: generated here, uploaded to the verifier, registered with a proof of possession
  const makeKey = () =>
    step("Post-quantum key", async () => {
      const k = keygen(crypto.getRandomValues(new Uint8Array(32)));
      const key: PqKey = { publicKey: bytesToHex(k.publicKey), secretKey: bytesToHex(k.secretKey) };
      const blob = publicKeyToBlob65(k.publicKey);
      setBusy("Uploading the public key (about 9M gas, the biggest step)");
      const sim = await simulateContract(config, { address: d.verifier, abi: mldsaVerifierAbi, functionName: "setKey", args: [blob], chainId: net.chain.id, account: address });
      const pointers = sim.result as Hex;
      await tx(await writeContract(config, { address: d.verifier, abi: mldsaVerifierAbi, functionName: "setKey", args: [blob], chainId: net.chain.id, type: "legacy" }));
      localStorage.setItem(keyName(net.chain.id, d.vault, address!), JSON.stringify(key));
      setPq(key);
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
      return "Your ML-DSA-65 key is registered. The secret part stays in this browser.";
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
  const done = [keyMatches, funded, Boolean(created), false];
  const current = done.findIndex((x) => !x);
  const stepCls = (i: number) => (done[i] ? "done" : i === current ? "now" : "");
  const stepNames = ["Post-quantum key", "Fund the vault", "Seal a mandate", "Withdraw"];

  // A plain function, not a component: a component defined here would remount and drop focus on every keystroke.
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
              {hasChainKey ? (
                keyMatches ? (
                  <div className="done-line"><span className="step-icon good"><CheckIcon size={12} /></span> Registered on chain. The secret key stays in this browser.</div>
                ) : (
                  <div className="notice warn">This address has a key on chain, but from another browser. Use the browser that made it.</div>
                )
              ) : (
                <>
                  <button className="btn" disabled={!onChain || Boolean(busy)} onClick={makeKey}>
                    <KeyIcon size={14} /> Create and register key
                  </button>
                  <p className="fine" style={{ marginTop: 10 }}>About 9M gas, once. Kept in browser storage: fine for a demo, not for real funds.</p>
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
                <button className="btn" disabled={!onChain || Boolean(busy)} onClick={doDeposit}>
                  Deposit
                </button>
              </div>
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
