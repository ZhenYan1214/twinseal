import type { Metadata } from "next";
import { DocHeader, Feature, Features, H2 } from "@/components/docs/Doc";

export const metadata: Metadata = { title: "Limitations" };

export default function Limitations() {
  return (
    <>
      <DocHeader href="/docs/limitations" lead="What a mandate doesn't do, what the owner has to look after, and what this demo leaves out." />

      <H2 id="mandate">What a mandate doesn&apos;t check</H2>
      <Features>
        <Feature tone="warn" title="Whether an order is the right one">
          The vault checks the payee, the amounts and the invoice id. Keep caps small and the approval line low for anything new.
        </Feature>
        <Feature tone="warn" title="Refs come from the agent">
          A second payment with the same ref to the same payee is refused. That stops a confused agent, not a stolen agent key: it can pay a listed payee
          again under a new ref, within the caps.
        </Feature>
        <Feature title="Days are UTC days">
          The daily cap resets by block time, so a burst around midnight can spend up to two days&apos; caps.
        </Feature>
        <Feature title="A ref is used once">
          By any payment that carried it, whatever the amount. If an agent pays the wrong amount against an invoice, the shop issues a new one.
        </Feature>
      </Features>

      <H2 id="shared">Shared defense</H2>
      <Features>
        <Feature tone="warn" title="Vouches and flags count addresses, not people">
          Anyone can become an owner, so an attacker can make owners that vouch for their own address, or that flag an honest shop. A vouched-for address
          is paid only inside the open-spending caps the owner signed, one flag from any owner stops automatic payment everywhere, and a mandate without
          open spending ignores vouches altogether. Weighting by deposit, age or identity is on the roadmap.
        </Feature>
        <Feature title="A false flag can't touch your list">
          It refuses open payments to that shop only for owners who didn&apos;t list it themselves. A made-up owner can flag an honest shop: that is the price of a flag that vouches can&apos;t outvote.
        </Feature>
        <Feature title="One Sentinel per vault">
          It records the decisions of this vault&apos;s owners. Other contracts can read it but not write to it.
        </Feature>
      </Features>

      <H2 id="keys">Keys and recovery</H2>
      <Features>
        <Feature tone="bad" title="The verifier isn't audited">
          The ML-DSA-65 verifier is experimental, upstream and in this port.
        </Feature>
        <Feature tone="warn" title="You keep the post-quantum key">
          Losing the browser copy and either the backup file or its passphrase blocks withdrawals and new mandates (revoking still works). While in use,
          the key sits unencrypted in browser storage; a real product would add hardware or split-key storage.
        </Feature>
        <Feature tone="warn" title="Losing the wallet locks the vault">
          Withdrawals and revokes come from the owner&apos;s own wallet, so without it the money stays put, and the agent stops when its mandate expires. A
          recovery that works with one key alone would undo the point of needing both.
        </Feature>
        <Feature title="The backup check lives in the page">
          The contract only refuses deposits for an owner with no post-quantum key.
        </Feature>
      </Features>

      <H2 id="demo">This demo</H2>
      <Features>
        <Feature title="Per server instance">
          Rate limits and DataShop&apos;s records live in memory, and the Claude budget in a temp file, per instance. The Anthropic key&apos;s own spend
          limit is the hard cap.
        </Feature>
        <Feature title="Counters count attempts">
          The refusal counters count requests, retries included: a record of attempts, not of separate attackers.
        </Feature>
        <Feature title="One token per vault">tUSD8.</Feature>
      </Features>
    </>
  );
}
