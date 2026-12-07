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

  if (!d) return <main className="shell"><div className="notice warn">TwinSeal isn&apos;t deployed on {net.label}.</div></main>;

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
  return (
    <main className="shell">
      <div className="page-head">
        <div>
          <p className="eyebrow">TwinSeal · {net.label}</p>
          <h1>Your mandate</h1>
          <p className="lede">
            Give an agent a budget of your own. Granting power takes two signatures: your wallet&apos;s ECDSA and a post-quantum ML-DSA-65 key
            made in this browser. Taking power away takes one click on the Audit log page.
          </p>
        </div>
      </div>

      {!onChain && <div className="notice warn">Connect a wallet on {net.chain.name} to set up a mandate.</div>}
      {busy && <div className="notice">{busy}…</div>}
      {msg && <div className={`notice ${msg.tone}`}>{msg.text}</div>}

      <div className="stack">
        <section className="card">
          <h2>1 · Post-quantum key</h2>
          <p className="sub">
            Generated in this browser and kept in its local storage. That is fine for a test wallet and a demo, and not how you would keep a
            real key.
          </p>
          {hasChainKey ? (
            keyMatches ? (
              <p className="check-detail">Registered on chain, and this browser holds the secret key.</p>
            ) : (
              <div className="notice warn">Your address has a key on chain, but not from this browser. Use the browser that made it.</div>
            )
          ) : (
            <button className="btn" disabled={!onChain || Boolean(busy)} onClick={makeKey}>
              Create and register my ML-DSA-65 key
            </button>
          )}
        </section>

        <section className="card">
          <h2>2 · Fund the vault</h2>
          <p className="sub">
            In the vault {acct.data ? `${usd(acct.data.balance)} tUSD8` : "…"} · in your wallet {acct.data ? `${usd(acct.data.wallet)} tUSD8` : "…"}
            {net.key === "local" && " · on the local chain test tokens are minted for you"}
          </p>
          <div className="row">
            <input className="inp" value={deposit} onChange={(e) => setDeposit(e.target.value)} aria-label="Amount in tUSD8" />
            <button className="btn" disabled={!onChain || Boolean(busy)} onClick={doDeposit}>
              Deposit
            </button>
          </div>
        </section>

        <section className="card">
          <h2>3 · Sign a mandate</h2>
          <p className="sub">The default agent is this site&apos;s demo agent, so you can watch your own limits hold on the Try page&apos;s audit trail.</p>
          <div className="form">
            <label>
              Agent address
              <input className="inp" value={form.agent} onChange={set("agent")} />
            </label>
            <label>
              Payees (one per line, max 16)
              <textarea className="inj" value={form.payees} onChange={set("payees")} />
            </label>
            <div className="row">
              <label>
                Per payment
                <input className="inp" value={form.perPayment} onChange={set("perPayment")} />
              </label>
              <label>
                Per day
                <input className="inp" value={form.daily} onChange={set("daily")} />
              </label>
              <label>
                Total
                <input className="inp" value={form.total} onChange={set("total")} />
              </label>
              <label>
                You approve above
                <input className="inp" value={form.threshold} onChange={set("threshold")} />
              </label>
              <label>
                Valid for (days)
                <input className="inp" value={form.days} onChange={set("days")} />
              </label>
            </div>
          </div>
          <button className="btn" disabled={!onChain || !keyMatches || Boolean(busy)} onClick={doMandate}>
            Sign with both keys and create
          </button>
          {created && <p className="check-detail num">Mandate {created}</p>}
        </section>

        <section className="card">
          <h2>4 · Withdraw everything</h2>
          <p className="sub">
            Needs your address and your post-quantum signature. A stolen agent key has neither{address ? ` (you are ${short(address)})` : ""}.
          </p>
          <button className="btn secondary" disabled={!onChain || !keyMatches || Boolean(busy) || !acct.data?.balance} onClick={doWithdraw}>
            Withdraw to my wallet
          </button>
        </section>
      </div>
    </main>
  );
}
