import type { Metadata } from "next";
import { Callout, DocHeader, H2, Step, Steps } from "@/components/docs/Doc";
import { CodeBlock } from "@/components/docs/Code";

export const metadata: Metadata = { title: "Run it yourself" };

export default function Run() {
  return (
    <>
      <DocHeader href="/docs/run" lead="A local chain with Aevum's EVM rules, the contracts, the demo mandates and this site, in four commands. You need Node 22+, pnpm and Foundry." />

      <H2 id="local">On a local chain</H2>
      <Steps>
        <Step title="Install, build and test">
          <CodeBlock title="terminal" code="make install && make build && make test" />
        </Step>
        <Step title="Start a chain with Aevum's rules">
          <CodeBlock title="terminal 1" code="make anvil" />
        </Step>
        <Step title="Deploy and start the site">
          <CodeBlock title="terminal 2" code={`make deploy-local   # verifier, MockUSD8, TwinSealVault, demo mandates, web config\nmake dev            # http://localhost:3000`} />
        </Step>
      </Steps>

      <H2 id="checks">More checks</H2>
      <div className="table-wrap">
        <table className="table nowrap-first">
          <tbody>
            <tr><td><code>make e2e</code></td><td>The whole owner flow with real ML-DSA-65 signatures: mandate, withdrawal, key rotation, and the attempts that must fail</td></tr>
            <tr><td><code>make stress</code></td><td>20 visitors&apos; attacks at once, checked for wrong outcomes and shared transactions</td></tr>
            <tr><td><code>pnpm --filter @twinseal/sdk test</code></td><td>The SDK&apos;s 13 checks</td></tr>
          </tbody>
        </table>
      </div>

      <H2 id="testnet">On Aevum testnet</H2>
      <p>
        Copy <code>.env.example</code> to <code>.env</code> with two <strong>test</strong> wallets (<code>DEPLOYER_PRIVATE_KEY</code>,{" "}
        <code>AGENT_PRIVATE_KEY</code>), fund them from the{" "}
        <a href="https://faucet.qday.info/en" target="_blank" rel="noreferrer">QDay faucet</a>, then:
      </p>
      <CodeBlock title="terminal" code="make deploy-aevum" />
      <Callout kind="warn" title="Live Claude mode">
        It needs <code>ANTHROPIC_API_KEY</code> in <code>web/.env.local</code>. Set a spend limit on that key in the Anthropic Console as well: on a public
        site, that limit is the hard cap.
      </Callout>
    </>
  );
}
