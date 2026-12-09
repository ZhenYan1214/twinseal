import type { Metadata } from "next";
import { Callout, DocHeader, Feature, Features, H2 } from "@/components/docs/Doc";
import { AtomIcon, ClockIcon, KeyIcon, PowerIcon, ShieldIcon, BoltIcon } from "@/components/Icons";

export const metadata: Metadata = { title: "Post-quantum signing" };

export default function PostQuantum() {
  return (
    <>
      <DocHeader
        href="/docs/post-quantum"
        lead="QDay's roadmap moves from ECDSA to hybrid ECDSA + ML-DSA-65, where both signatures must be valid, then to native post-quantum signing. TwinSeal applies the hybrid rule to agent mandates today, and checks the ML-DSA-65 signature on chain."
      />

      <H2 id="why">Why a vault needs it</H2>
      <p>
        A quantum computer could derive an ECDSA key from its public key, which a wallet reveals with its first transaction. The keys worth that effort are
        long-lived ones guarding a lot, like the owner&apos;s wallet key, which creates mandates and withdraws the whole balance. NIST plans to deprecate
        ECDSA after 2030 and disallow it after 2035 (
        <a href="https://labs.cloudsecurityalliance.org/research/csa-research-note-nist-ir8547-pqc-transition-20261030-csa-st/" target="_blank" rel="noreferrer">
          IR 8547
        </a>
        ), and a vault deployed now holds funds into that window.
      </p>
      <Features>
        <Feature icon={<ShieldIcon size={16} />} tone="good" title="On the day ECDSA breaks">
          An attacker with the owner&apos;s wallet key still can&apos;t withdraw from the vault or give the agent more power.
        </Feature>
        <Feature icon={<BoltIcon size={16} />} tone="warn" title="What stays ECDSA">
          The agent&apos;s key and approvals. Payments to listed payees inside the caps would still be possible, which is why adding power, not paying, needs
          the second seal.
        </Feature>
      </Features>

      <H2 id="key">The owner&apos;s key</H2>
      <Features>
        <Feature icon={<KeyIcon size={16} />} tone="pq" title="Made in your browser">
          Derived from a 32-byte seed generated on the <a href="/mandate">Your mandate</a> page, and it signs there.
        </Feature>
        <Feature icon={<AtomIcon size={16} />} tone="pq" title="Backed up, encrypted">
          You download it encrypted with a passphrase (PBKDF2-SHA256, AES-256-GCM) and open it once; the page unlocks funding only after that check.
          Restoring it in another browser is checked against the key on chain.
        </Feature>
        <Feature icon={<PowerIcon size={14} />} title="If the key is lost">
          You can still revoke every mandate with the wallet alone, so the agent can be stopped. Withdrawing and sealing new mandates need the key, by design.
        </Feature>
        <Feature icon={<ClockIcon size={16} />} title="Why no wallet-only recovery">
          It would let a stolen or quantum-broken wallet take the vault, which is exactly what the second seal prevents.
        </Feature>
      </Features>

      <H2 id="cost">What it costs</H2>
      <p>Payments never run the post-quantum check. Measured on Aevum testnet, except the withdrawal, measured on a local chain with Aevum&apos;s EVM rules.</p>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Action</th>
              <th>Gas</th>
              <th>How often</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>Upload the ML-DSA-65 public key</td><td>8.87M</td><td>once per owner</td></tr>
            <tr><td>Register it with a proof of possession</td><td>1.72M</td><td>once per key</td></tr>
            <tr><td>Create a mandate (ECDSA + ML-DSA-65)</td><td>1.88M</td><td>per mandate</td></tr>
            <tr><td>Withdraw (wallet + ML-DSA-65)</td><td>~1.65M</td><td>per withdrawal</td></tr>
            <tr><td>Agent payment: paid · refused</td><td>141k · 37k</td><td>per payment</td></tr>
          </tbody>
        </table>
      </div>

      <H2 id="verifier">The verifier</H2>
      <p>
        ZKNox&apos;s ML-DSA-65 contract, ported to Aevum&apos;s Shanghai EVM (no <code>MCOPY</code>, and a constructor check that works with the
        zkEVM&apos;s <code>EXTCODEHASH</code>). It still passes the NIST test vectors, and key upload and verification fit Aevum&apos;s zkEVM limits.
      </p>
      <Callout kind="warn" title="Not audited">
        The verifier is experimental, upstream and in this port. See <a href="/docs/limitations">Limitations</a>.
      </Callout>
    </>
  );
}
