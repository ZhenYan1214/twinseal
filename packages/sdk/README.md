# @twinseal/sdk

Pay from a TwinSeal mandate, and check a payment, the way the vault means it.

**The one thing to get right:** a refused payment does not revert. The vault emits `Refused(reason)` in a transaction that succeeds, so the receipt says "success" either way. This SDK reads the vault's events, for this transaction and this invoice, and tells you `paid`, `held` or `refused`.

## For an agent

```js
import { payFromMandate, invoiceRef } from "@twinseal/sdk";

const r = await payFromMandate({ publicClient, walletClient, vault, mandateId, payee, amount: 50_000n, ref: invoiceRef("INV-1042") });
// { status: "paid" | "held" | "refused", reason?: "PayeeNotAllowed" | …, text, requestId?, hash }
```

It simulates first, sends a legacy transaction (Aevum accepts no other kind), and checks that the receipt is for its own transaction. It throws `TwinSealError` only when the call itself is rejected, for example `NotAgent` when the key isn't the mandate's agent.

`previewPayment(publicClient, req)` gives the vault's answer without a transaction: `pay`, `hold` (it would wait for the owner) or `refuse`, with the reason.

## Before trusting an address

```js
import { payeeStatus, claudeCheckPayeeTool } from "@twinseal/sdk";

const r = await payeeStatus(publicClient, { vault, payee });
// { status: "Unknown" | "Trusted" | "Disputed" | "Flagged", vouches, flags, attempts, firstSeen }
```

TwinSeal vaults share what their owners decide: an owner who lists or approves a payee vouches for it, and one who rejects a payment can flag it. `payeeStatus` reads that record. `claudeCheckPayeeTool({ publicClient, vault })` gives a Claude agent the same lookup as a `check_payee` tool. It is advice for the model; the vault enforces the same record at payment time, so a flagged address is refused whatever the model decides.

**Lookalikes.** Give the tool the mandate, `claudeCheckPayeeTool({ publicClient, vault, mandateId, labels })`, and it also reports `on_mandate`, plus `lookalike: { of, label?, reason }` and a plain-English `warning` when the address is not on the list but imitates a payee that is (same first 4 and last 4 hex characters, or at most 4 edits apart): address poisoning. `previewPayment` adds the same two fields. `findLookalike(payee, listed, labels)` is the rule on its own. Advice only: the vault decides by the exact address.

## For a Claude agent

```js
import Anthropic from "@anthropic-ai/sdk";
import { claudePayTool } from "@twinseal/sdk";

const pay = claudePayTool({ publicClient, walletClient, vault, mandateId });
const response = await new Anthropic().messages.create({ model: "claude-opus-5-5", max_tokens: 2000, tools: [pay.definition], messages });
// for each tool_use block named "pay": const { content, isError } = await pay.run(block.input)
```

The model decides what to pay. The vault decides whether it is allowed. A prompt injection can change what the model asks for, but not the mandate's payee list or caps. [`examples/claude-pay-agent.mjs`](examples/claude-pay-agent.mjs) is a full run, with a shop page that carries an injection.

## For a shop

```js
import { verifyPayment, invoiceRef } from "@twinseal/sdk";

const v = await verifyPayment(publicClient, { vault, hash, payee: myAddress, minAmount: 50_000n, ref: invoiceRef("INV-1042") });
if (!v.paid) return reply402(v.why); // "refused: this payee is not on the mandate's list", …
```

## Tests

`pnpm --filter @twinseal/sdk test:unit` runs the lookalike rule's unit tests (no chain needed).

`pnpm --filter @twinseal/sdk test` runs 17 checks against the local demo deployment (`make anvil`, `make deploy-local`): a payment, a shop's check, a duplicate invoice, an attacker payee, a held payment, a wrong agent key, payee lookups, and the Claude tools with bad and injected input.
