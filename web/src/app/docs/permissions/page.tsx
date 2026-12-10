import type { Metadata } from "next";
import { DocHeader, Figure, H2 } from "@/components/docs/Doc";
import security from "@/assets/docs/security.png";

export const metadata: Metadata = { title: "Who can do what" };

export default function Permissions() {
  return (
    <>
      <DocHeader href="/docs/permissions" lead="Adding power takes two keys. Removing power takes one, so it's fast. Nothing the agent can do, and nothing anyone sends it, widens what it may spend." />

      <Figure
        src={security}
        preload
        alt="Security model: creating a mandate, withdrawing and changing the post-quantum key need the owner's wallet and ML-DSA-65 key. Revoking and approving or rejecting a held payment need the wallet only. Paying inside the mandate needs the agent key. Sending the vault a gift grants nothing. Every signature is single-use, each bill is paid once, no deposit without a post-quantum key, no back door."
      />

      <H2 id="table">Every action</H2>
      <div className="table-wrap">
        <table className="table nowrap-first">
          <thead>
            <tr>
              <th>Action</th>
              <th>Who</th>
              <th>Needs</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>Create a mandate, with or without open spending</td><td>owner</td><td>ECDSA <strong>and</strong> ML-DSA-65 signatures over the same EIP-712 digest</td></tr>
            <tr><td>Withdraw from the vault</td><td>owner</td><td>the owner&apos;s wallet <strong>and</strong> an ML-DSA-65 signature, with a deadline</td></tr>
            <tr><td>Replace the post-quantum key</td><td>owner</td><td>signatures by the current <strong>and</strong> the new ML-DSA-65 key</td></tr>
            <tr><td>Revoke one mandate, or all</td><td>owner</td><td>the wallet only. <code>revokeAll</code> also cancels mandates you signed but haven&apos;t submitted; held payments can then no longer be approved, and anyone can close them with <code>expire</code></td></tr>
            <tr><td>Approve or reject a held payment</td><td>owner</td><td>the wallet only. Approval releases that one request (same payee, amount and invoice), once, and only if every rule still holds at that moment</td></tr>
            <tr><td>Reject a held payment and flag its payee</td><td>owner</td><td>the wallet only (<code>rejectAndFlag</code>). It only removes power: nothing is paid, and every other owner&apos;s vault now refuses that payee. See <a href="/docs/shared-defense">Shared defense</a></td></tr>
            <tr><td>Flag a payee the vault already paid</td><td>owner</td><td>the wallet only (<code>flagPayee</code>). Only for an address one of the owner&apos;s mandates paid: every other owner&apos;s vault refuses it unless they listed it</td></tr>
            <tr><td>Pay inside the mandate</td><td>agent</td><td>the agent&apos;s key</td></tr>
            <tr><td>Withdraw its own held payment</td><td>agent</td><td>the agent&apos;s key (<code>cancel</code>). It only removes power: nothing moves, and the invoice ref is freed</td></tr>
            <tr><td>Fund the vault, send tokens or NFTs</td><td>anyone</td><td>grants no power</td></tr>
          </tbody>
        </table>
      </div>

      <H2 id="signatures">What a signature covers</H2>
      <p>
        Both signatures cover the same EIP-712 digest: the action type, every field of the mandate, the owner&apos;s nonce, the chain and the vault&apos;s
        address. A signature works once, on one chain, for one vault. The page computes that digest in the browser and checks it against the vault&apos;s
        before asking you to sign, so a faulty RPC node can&apos;t get you to sign something else.
      </p>
      <p>There is no upgrade function and no wallet-only recovery: nothing lets one key change the rules.</p>
    </>
  );
}
