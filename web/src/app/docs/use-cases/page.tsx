import type { Metadata } from "next";
import { Callout, DocHeader, Feature, Features, Figure, H2 } from "@/components/docs/Doc";
import { ClockIcon, CrossIcon, ListIcon, PenIcon } from "@/components/Icons";
import compare from "@/assets/docs/compare.png";

export const metadata: Metadata = { title: "Who it's for" };

export default function UseCases() {
  return (
    <>
      <DocHeader
        href="/docs/use-cases"
        lead={
          <>
            TwinSeal limits <em>where</em> an agent&apos;s money can go and <em>how much</em>. It can&apos;t tell whether a purchase inside those limits was
            the one you wanted. So it fits agents that pay <strong>vendors you already know, again and again</strong>.
          </>
        }
      />

      <H2 id="fit">A good fit</H2>
      <p>
        API and data subscriptions, compute, a team&apos;s recurring tools. You confirm the vendor once; after that the agent pays on its own, within
        budget.
      </p>
      <Features>
        <Feature icon={<ListIcon size={16} />} tone="good" title="The payee list comes from you">
          Never from a page the agent reads. In the demo it&apos;s written into the mandate at setup, so a hacked shop page can change what the agent{" "}
          <em>tries</em> to pay, but not where money can go.
        </Feature>
        <Feature icon={<PenIcon size={16} />} tone="good" title="Each bill is paid once">
          The agent passes the invoice id as <code>ref</code>. The vault tracks it per owner and payee, across all of the owner&apos;s mandates, and refuses a
          second payment as <code>DuplicateRef</code>.
        </Feature>
        <Feature icon={<ClockIcon size={16} />} tone="warn" title="Big payments wait for you">
          Above the approval threshold a payment is held until you approve it, and small caps bound what a wrong order can cost.
        </Feature>
        <Feature icon={<CrossIcon size={16} />} tone="bad" title="Not the goal: shopping anywhere">
          An agent that buys on any website needs merchant checks and order checks this project doesn&apos;t claim to solve.
        </Feature>
      </Features>
      <Callout title="About DuplicateRef">
        It guards against a confused agent, such as a retry, not against a stolen agent key: the agent picks the ref, so that key can send a new one, within
        the caps. The shop also keeps its own list of settled invoices.
      </Callout>

      <H2 id="compare">How it compares</H2>
      <p>
        Spending caps already exist: Safe has a daily-allowance module with an AI-agent example, and Base and MetaMask have spend permissions. What TwinSeal
        adds is the hybrid rule. Granting power, withdrawing and changing keys all need an ECDSA <em>and</em> an ML-DSA-65 signature, checked by a
        contract, and every refused payment stays on chain with its reason.
      </p>
      <Figure
        src={compare}
        alt="Comparison with Base Spend Permissions, Safe Allowance Module, MetaMask ERC-7715, Circle and Turnkey server policies, and Leash on Arc. All have spending limits; TwinSeal is the one that needs a post-quantum signature to grant power without a precompile, in plain Solidity, and keeps every refusal on chain with its reason."
        caption="From each project's public docs, December 2026."
      />
      <p className="fine">
        Aevum&apos;s own post-quantum accounts and precompiles come in a later phase; until then the ML-DSA-65 check runs in a Solidity contract.
      </p>
    </>
  );
}
