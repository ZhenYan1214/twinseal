import type { Metadata } from "next";
import { Callout, DocHeader, Feature, Features, Figure, H2, Step, Steps } from "@/components/docs/Doc";
import sharedDefense from "@/assets/docs/shared-defense.png";

export const metadata: Metadata = { title: "Shared defense" };

export default function SharedDefense() {
  return (
    <>
      <DocHeader
        href="/docs/shared-defense"
        lead="A spending limit protects one wallet. A scam that fails against one owner is tried on the next. TwinSeal vaults share what their owners decide, on chain, so one owner's flag protects every owner's agent."
      />

      <Figure
        src={sharedDefense}
        preload
        alt="Shared defense: Alice's agent is told to pay a new address and the vault holds it. Alice rejects and flags it. The Sentinel records the flag. When the same address reaches Bob's agent, Bob's vault refuses it without asking him. A shop two owners vouch for is paid by an agent that was never given it."
      />

      <H2 id="sentinel">The Sentinel</H2>
      <p>
        A small contract the vault creates when it is deployed. Only the vault can write to it, and only from something an owner decided. Anyone can read
        it. For every payee it keeps how many owners vouch for it, how many flagged it, and for how many owners a payment to it was refused.
      </p>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>An owner does this</th>
              <th>The Sentinel records</th>
              <th>For every other owner</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Lists a payee in a mandate, or approves a held payment to an unlisted payee</td>
              <td>a <strong>vouch</strong></td>
              <td>Once enough owners vouch, their agents may pay it without asking, inside the open-spending cap</td>
            </tr>
            <tr>
              <td>Rejects a held payment and flags its payee</td>
              <td>a <strong>flag</strong></td>
              <td>Their vaults refuse it: <code>Refused(FlaggedPayee)</code>. Nobody is asked</td>
            </tr>
            <tr>
              <td>Nothing yet</td>
              <td>nothing</td>
              <td>Their vaults hold the payment for the owner. A fresh address is never paid unasked</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="fine">Each owner has one standing per payee, and the latest decision counts: a flag takes back that owner&apos;s earlier vouch.</p>

      <H2 id="open-spending">Open spending</H2>
      <p>
        Off by default: a mandate pays its listed payees and nobody else. An owner who wants the agent to also pay shops other owners vouch for signs three
        more fields into the mandate, with both keys.
      </p>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Field</th>
              <th>Meaning</th>
            </tr>
          </thead>
          <tbody>
            <tr><th scope="row"><code>openCap</code></th><td>The most one payment to an unlisted payee may be. 0 means the list only</td></tr>
            <tr><th scope="row"><code>openDailyCap</code></th><td>The most per day to unlisted payees, counted inside the mandate&apos;s daily cap</td></tr>
            <tr><th scope="row"><code>openTrust</code></th><td>How many owners must vouch before the agent pays without asking</td></tr>
          </tbody>
        </table>
      </div>

      <H2 id="order">What the vault does with an unlisted payee</H2>
      <Steps>
        <Step title="Flagged: refused">
          <p>
            At least as many flags as vouches. The payment is refused as <code>FlaggedPayee</code>, whatever the amount, and the owner is not asked.
          </p>
        </Step>
        <Step title="Over the open cap: refused">
          <p>
            More than <code>openCap</code> is refused as <code>OverOpenCap</code>.
          </p>
        </Step>
        <Step title="Vouched for: paid">
          <p>
            Nobody flagged it and at least <code>openTrust</code> owners vouch. It is paid, inside <code>openDailyCap</code> and the mandate&apos;s other
            caps.
          </p>
        </Step>
        <Step title="Anything else: held for the owner">
          <p>Unknown, too few vouches, or disputed. The owner approves (a vouch), rejects, or rejects and flags.</p>
        </Step>
      </Steps>

      <H2 id="properties">What the tests pin down</H2>
      <Features>
        <Feature tone="good" title="Your own list always wins">
          A flag never blocks a payee you listed with both keys. The Sentinel can make a vault stricter than the mandate, never looser than you signed.
        </Feature>
        <Feature tone="good" title="A new address gains nothing">
          An address nobody vouches for is never paid unasked. A flagged attacker who switches to a fresh address is back to being held. A blocklist alone
          can&apos;t do this.
        </Feature>
        <Feature tone="good" title="One approval doesn't open every vault">
          An owner who approves a payee vouches once. Another owner who asks for two vouches is still asked.
        </Feature>
        <Feature tone="good" title="An approval never overrides a flag">
          If a payee is flagged while a payment to it waits, approving that payment pays nothing.
        </Feature>
      </Features>

      <Callout kind="warn" title="What it doesn't solve">
        Vouches and flags count owner addresses, not people, so an attacker can make owners that vouch for their own address. That is why open spending has
        its own small caps, why one flag from any owner stops automatic payment everywhere, and why a mandate without open spending ignores vouches
        altogether. See <a href="/docs/limitations">Limitations</a>.
      </Callout>

      <H2 id="try">Try it</H2>
      <p>
        The <a href="/">Playground</a> opens with this scene: run Bob&apos;s agent, trick Alice&apos;s agent, answer as Alice, then send the same trick to
        Bob&apos;s agent. Each step is a real transaction; the recorded ones are under <a href="/docs/contracts#shared">Contracts on Aevum</a>. The{" "}
        <a href="/audit#sentinel">Audit log</a> shows the Sentinel&apos;s record of every payee.
      </p>
    </>
  );
}
