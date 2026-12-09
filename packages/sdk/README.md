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

`previewPayment(publicClient, req)` gives the vault's answer without a transaction (except `TooManyHeld`, which is only known when paying).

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

`pnpm --filter @twinseal/sdk test` runs 13 checks against the local demo deployment (`make anvil`, `make deploy-local`): a payment, a shop's check, a duplicate invoice, an attacker payee, a held payment, a wrong agent key, and the Claude tool with bad and injected input.
