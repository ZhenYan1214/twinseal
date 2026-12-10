import type { Metadata } from "next";
import { Callout, DocHeader, H2 } from "@/components/docs/Doc";
import { REASONS, REASON_TEXT } from "@/lib/twinseal";

export const metadata: Metadata = { title: "Refusal reasons" };

export default function Refusals() {
  return (
    <>
      <DocHeader
        href="/docs/refusals"
        lead={
          <>
            A refused payment emits <code>Refused(reason)</code> in a transaction that succeeds. Attempts that aren&apos;t payments revert instead.
          </>
        }
      />

      <H2 id="reasons">Refusal reasons</H2>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Reason</th>
              <th>Meaning</th>
            </tr>
          </thead>
          <tbody>
            {REASONS.filter((r) => r !== "None").map((r) => (
              <tr key={r}>
                <th scope="row">
                  <code>{r}</code>
                </th>
                <td>{REASON_TEXT[r]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Callout kind="tip" title="Ask before you send">
        <code>check(mandateId, payee, amount, ref)</code> returns what the vault would do without sending anything: 0 pay, 1 hold for the owner, 2
        refuse, with the reason. <code>FlaggedPayee</code>, <code>OverOpenCap</code> and <code>OverOpenDailyCap</code> only come up for payees that
        aren&apos;t on the mandate&apos;s list: see <a href="/docs/shared-defense">Shared defense</a>.
      </Callout>

      <H2 id="reverts">Calls that revert</H2>
      <p>These aren&apos;t payments, so there is nothing to record: the call fails.</p>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Attempt</th>
              <th>Error</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>The agent approves its own held payment</td><td><code>NotOwner</code></td></tr>
            <tr><td>A mandate signed by the wrong wallet or post-quantum key</td><td><code>BadEcdsaSignature</code> · <code>BadPqSignature</code></td></tr>
            <tr><td>Withdrawing without a registered post-quantum key</td><td><code>NoPqKey</code></td></tr>
            <tr><td>A withdrawal signature used after its deadline</td><td><code>SignatureExpired</code></td></tr>
            <tr><td>Paying from a mandate with a key that isn&apos;t its agent</td><td><code>NotAgent</code></td></tr>
          </tbody>
        </table>
      </div>
    </>
  );
}
