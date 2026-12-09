import type { Metadata } from "next";
import { links } from "@aevum-kit/aevum";
import { repoUrl } from "@/lib/env";
import { Card, Cards, DocHeader, H2 } from "@/components/docs/Doc";
import { AtomIcon, GitHubIcon, LayersIcon, BookIcon } from "@/components/Icons";

export const metadata: Metadata = { title: "Credits" };

export default function Credits() {
  return (
    <>
      <DocHeader href="/docs/credits" lead="TwinSeal is MIT licensed, and stands on open work." />

      <H2 id="built-on">Built on</H2>
      <Cards>
        <Card href="https://github.com/ZKNoxHQ/ETHDILITHIUM" icon={<AtomIcon size={17} />} title="ZKNoxHQ/ETHDILITHIUM">
          The ML-DSA-65 verifier and signer (MIT), ported here to Aevum&apos;s Shanghai EVM.
        </Card>
        <Card href="https://github.com/fireblocks-labs/evm-ml-dsa-verifier" icon={<LayersIcon size={17} />} title="fireblocks-labs/evm-ml-dsa-verifier">
          The Keccak helper contract (MIT).
        </Card>
        <Card href={links.docs} icon={<BookIcon size={17} />} title="Aevum Starter Kit">
          The starting point for this repository (MIT, © 2026 PQA Labs), and QDay&apos;s developer guide.
        </Card>
        <Card href={repoUrl} icon={<GitHubIcon size={16} />} title="TwinSeal on GitHub">
          Contracts, tests, this site and the SDK.
        </Card>
      </Cards>
    </>
  );
}
