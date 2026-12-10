import type { Metadata } from "next";
import { Callout, DocHeader, Figure, H2, Step, Steps } from "@/components/docs/Doc";
import architecture from "@/assets/docs/architecture.png";
import howItWorks from "@/assets/docs/how-it-works.png";

export const metadata: Metadata = { title: "How it works" };

export default function HowItWorks() {
  return (
    <>
      <DocHeader href="/docs/how-it-works" lead="The agent never holds the money. Every payment goes through the vault, which checks the mandate you signed, every time, whatever the agent was told." />

      <Figure
        src={howItWorks}
        preload
        alt="The agent calls agentPay(mandate, payee, amount, ref). The vault checks: mandate live, payee listed, within caps, invoice not already paid, above the approval line hold it. Result: Paid, Waits for you, or Refused with its reason on chain."
      />

      <H2 id="flow">Three steps</H2>
      <Steps>
        <Step title="The owner seals a mandate">
          <p>
            With their wallet (ECDSA) and their post-quantum key (ML-DSA-65): the agent&apos;s address, up to 16 allowed payees, caps per payment, per day
            and in total, an approval threshold and an expiry. Then they deposit tUSD8 into the vault.
          </p>
        </Step>
        <Step title="The agent asks the vault to pay">
          <p>
            With <code>agentPay(mandateId, payee, amount, ref)</code>, using its own key. The agent never holds the money.
          </p>
        </Step>
        <Step title="The vault checks every rule, on every payment">
          <p>
            Inside the mandate it pays at once. Above the approval threshold it holds the payment for the owner. Anything else is refused: no tokens move,
            and a <code>Refused</code> event records the attempt and the reason. For a payee that isn&apos;t on the list, the vault also reads what other
            owners decided about it: see <a href="/docs/shared-defense">Shared defense</a>.
          </p>
        </Step>
      </Steps>

      <H2 id="no-revert">Why refusals don&apos;t revert</H2>
      <p>
        On purpose. A reverted transaction keeps no event saying what was refused and why, while a refusal here is an event with its reason: evidence of
        every blocked attempt. The <a href="/audit">Audit log</a> reads them back.
      </p>
      <Callout kind="warn" title="If you integrate: a successful transaction is not a payment">
        A refused <code>agentPay</code> still succeeds on chain. Only a <code>Paid</code> event means money moved: check it (payee, amount and ref). A
        contract calling <code>agentPay</code> can also check the <code>status</code> it returns (0 paid, 1 held, 2 refused). Never treat{" "}
        <code>receipt.status</code> alone as a payment. The <a href="/docs/sdk">SDK</a> does this for you.
      </Callout>

      <H2 id="architecture">Architecture</H2>
      <p>
        One contract holds the money and checks every rule. Keys stay where they belong: the owner&apos;s in the browser, the agent&apos;s on its server. The
        ML-DSA-65 verifier runs only when power is added.
      </p>
      <Figure
        src={architecture}
        alt="Architecture: the owner in the browser seals a mandate with ECDSA and ML-DSA-65; the AI agent asks to pay with its agent key; the shop gets paid or refused. On chain, TwinSealVault checks mandate live, payee listed, within caps, invoice unpaid and the approval line, then pays, holds or refuses. Below it: the ML-DSA-65 verifier, the post-quantum key store, and tUSD8."
        caption="Click a diagram to open it full size."
      />
    </>
  );
}
