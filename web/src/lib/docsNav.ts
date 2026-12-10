/** The docs' pages, in reading order. The sidebar, the page titles, search and prev/next all come from here. */
export interface DocPage {
  href: string;
  title: string;
  /** One line, for search results and the overview cards. */
  blurb: string;
  /** Extra words search should find this page by. */
  keywords?: string;
}

export interface DocGroup {
  label: string;
  pages: DocPage[];
}

export const docGroups: DocGroup[] = [
  {
    label: "Get started",
    pages: [
      { href: "/docs", title: "Overview", blurb: "What TwinSeal is, in one page, and where to go next." },
      { href: "/docs/why", title: "Why TwinSeal", blurb: "The incidents behind it, and what a mandate would have done.", keywords: "grok bankr lobstar incident prompt injection" },
      { href: "/docs/use-cases", title: "Who it's for", blurb: "Agents that pay vendors you already know. How it compares.", keywords: "fit compare safe base metamask leash competitors" },
    ],
  },
  {
    label: "Concepts",
    pages: [
      { href: "/docs/how-it-works", title: "How it works", blurb: "The agent asks, the vault decides: paid, held or refused.", keywords: "agentPay architecture flow vault" },
      { href: "/docs/shared-defense", title: "Shared defense", blurb: "One owner's flag protects every owner's agent. Vouches let an agent pay a shop it was never given.", keywords: "sentinel vouch flag reputation open spending FlaggedPayee network rejectAndFlag flagPayee report sybil" },
      { href: "/docs/permissions", title: "Who can do what", blurb: "Adding power takes two keys; removing it takes one.", keywords: "security model revoke approve withdraw eip-712 replay" },
      { href: "/docs/refusals", title: "Refusal reasons", blurb: "Every reason the vault can give, and the calls that revert.", keywords: "PayeeNotAllowed OverDailyCap DuplicateRef Expired Revoked FlaggedPayee OverOpenCap previewRef check" },
      { href: "/docs/post-quantum", title: "Post-quantum signing", blurb: "Why ML-DSA-65, where the key lives, what it costs.", keywords: "ml-dsa dilithium nist quantum backup verifier gas" },
    ],
  },
  {
    label: "Build",
    pages: [
      { href: "/docs/sdk", title: "SDK", blurb: "Pay from a mandate, check a payment, look up a payee, give Claude its tools, or serve them over MCP.", keywords: "javascript typescript claude tool payFromMandate verifyPayment payeeStatus check_payee mcp server" },
      { href: "/docs/contracts", title: "Contracts on Aevum", blurb: "Addresses, demo limits and real transactions.", keywords: "address vault sentinel verifier tUSD8 explorer" },
      { href: "/docs/api", title: "HTTP API", blurb: "The demo server's routes.", keywords: "route endpoint datashop 402 shared" },
      { href: "/docs/run", title: "Run it yourself", blurb: "A local chain with Aevum's rules, or your own testnet deploy.", keywords: "install anvil foundry deploy make" },
    ],
  },
  {
    label: "Reference",
    pages: [
      { href: "/docs/limitations", title: "Limitations", blurb: "What a mandate doesn't do, and what this demo leaves out." },
      { href: "/docs/credits", title: "Credits", blurb: "What TwinSeal is built on." },
    ],
  },
];

export const docPages: DocPage[] = docGroups.flatMap((g) => g.pages);

export function docByHref(href: string): { page: DocPage; group: DocGroup; index: number } | undefined {
  const clean = href.replace(/\/$/, "") || "/docs";
  const index = docPages.findIndex((p) => p.href === clean);
  if (index < 0) return undefined;
  const page = docPages[index];
  return { page, group: docGroups.find((g) => g.pages.includes(page))!, index };
}
