import type { Metadata } from "next";
import { Card, Cards, DocHeader, Figure, H2, Stats } from "@/components/docs/Doc";
import { AtomIcon, BookIcon, BotIcon, CodeIcon, KeyIcon, LayersIcon, PlayIcon, ShieldIcon } from "@/components/Icons";
import howItWorks from "@/assets/docs/how-it-works.png";

export const metadata: Metadata = { title: "Docs" };

export default function DocsHome() {
  return (
    <>
      <DocHeader
        href="/docs"
        title="TwinSeal docs"
        lead={
          <>
            Spending mandates for AI agents. A vault on QDay Aevum holds the money and pays only inside the rules you sealed with your wallet and a
            post-quantum key. The agent asks; the vault decides, on chain, every time.
          </>
        }
      />

      <Stats
        items={[
          { value: "2 seals", label: "to give an agent power: your wallet and an ML-DSA-65 key" },
          { value: "1 click", label: "to take it away: revoke with the wallet alone" },
          { value: "~141k gas", label: "per payment on Aevum; the post-quantum check runs only when power is added" },
          { value: "Every refusal", label: "stays on chain as an event, with its reason" },
        ]}
      />

      <Figure
        src={howItWorks}
        preload
        alt="How it works: the AI agent asks to pay with agentPay(mandate, payee, amount, ref). The TwinSealVault checks the mandate is live, the payee is listed, the caps, that the invoice isn't paid yet, and the approval line. The result is Paid, Waits for you, or Refused with the reason on chain."
      />

      <H2 id="start">Start here</H2>
      <Cards>
        <Card href="/" icon={<PlayIcon size={17} />} title="Try the Playground">
          Trick the demo agent eleven ways, or watch a live Claude agent fall for a hacked shop page. No wallet needed.
        </Card>
        <Card href="/mandate" icon={<KeyIcon size={17} />} title="Seal your own mandate">
          Make a post-quantum key in your browser, fund the vault, and set an agent&apos;s payees and caps.
        </Card>
        <Card href="/docs/sdk" icon={<CodeIcon size={17} />} title="Integrate with the SDK">
          Pay from a mandate, check a payment in a shop, or hand Claude a ready <code>pay</code> tool.
        </Card>
        <Card href="/docs/contracts" icon={<LayersIcon size={17} />} title="Contracts on Aevum">
          Addresses, the demo&apos;s limits, and real transactions to check on the explorer.
        </Card>
      </Cards>

      <H2 id="learn">Learn how it works</H2>
      <Cards>
        <Card href="/docs/why" icon={<BookIcon size={17} />} title="Why TwinSeal">
          A Morse-code message drained Grok&apos;s wallet. What a mandate would have done.
        </Card>
        <Card href="/docs/how-it-works" icon={<BotIcon size={17} />} title="How it works">
          Every payment goes through the vault: paid, held for you, or refused.
        </Card>
        <Card href="/docs/permissions" icon={<ShieldIcon size={17} />} title="Who can do what">
          Adding power takes two keys. Removing it takes one.
        </Card>
        <Card href="/docs/post-quantum" icon={<AtomIcon size={17} />} title="Post-quantum signing">
          Why the owner&apos;s grants carry an ML-DSA-65 signature, checked by a contract.
        </Card>
      </Cards>
    </>
  );
}
