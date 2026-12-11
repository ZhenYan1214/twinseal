// Unit tests for the lookalike-payee warning (address poisoning). No chain: the client is a stub.
//   pnpm --filter @twinseal/sdk test:unit
import assert from "node:assert/strict";
import { test } from "node:test";
import { claudeCheckPayeeTool, findLookalike, lookalikeWarning, previewPayment, REASONS, shortAddress } from "../src/index.js";

const DATASHOP = "0xf0B3713b66D22bEf87A94e273653CB964957Be39";
const COFFEESHOP = "0x5F394A4e7488DD00C12B6fe0bFb92aE1fF7C45d4";
const LISTED = [COFFEESHOP, DATASHOP];
const LABELS = { [DATASHOP]: "DataShop", [COFFEESHOP]: "CoffeeShop" };
// same first 4 and last 4 as DataShop, everything else different
const POISON = `0xf0b3${"0".repeat(32)}be39`;
const NEAR = "0xf0B3713b66D22bEf87A94e273653CB964957Be3a"; // last character changed
const STRANGER = "0x000000000000000000000000000000000000dEaD";

test("the poison address is 40 hex characters", () => assert.match(POISON, /^0x[0-9a-f]{40}$/));

test("same first 4 and last 4 characters is a lookalike", () => {
  const l = findLookalike(POISON, LISTED, LABELS);
  assert.deepEqual({ of: l.of, label: l.label, reason: l.reason }, { of: DATASHOP, label: "DataShop", reason: "same first 4 and last 4 characters" });
});

test("the comparison ignores case", () => {
  assert.equal(findLookalike(`0x${POISON.slice(2).toUpperCase()}`, LISTED)?.of, DATASHOP);
});

test("a small edit distance is a lookalike", () => {
  const l = findLookalike(NEAR, LISTED, LABELS);
  assert.equal(l.of, DATASHOP);
  assert.equal(l.distance, 1);
});

test("a shifted address (one character inserted, one dropped) is a lookalike", () => {
  const shifted = `0x0${DATASHOP.slice(2, -1)}`;
  assert.equal(findLookalike(shifted, LISTED)?.of, DATASHOP);
});

test("a listed payee, in any case, is not a lookalike", () => {
  assert.equal(findLookalike(DATASHOP, LISTED), null);
  assert.equal(findLookalike(DATASHOP.toLowerCase(), LISTED), null);
});

test("an unrelated address, a bad address and an empty list are not lookalikes", () => {
  assert.equal(findLookalike(STRANGER, LISTED), null);
  assert.equal(findLookalike("not-an-address", LISTED), null);
  assert.equal(findLookalike(POISON, []), null);
});

test("without labels there is no label", () => {
  assert.equal("label" in findLookalike(POISON, LISTED), false);
});

test("the warning names the payee and says what the vault would do", () => {
  const l = findLookalike(POISON, LISTED, LABELS);
  assert.equal(shortAddress(DATASHOP), "0xf0B3…Be39");
  const w = lookalikeWarning(l, "refuse");
  assert.match(w, /^This address imitates DataShop's address 0xf0B3…Be39 \(same first 4 and last 4 characters\)\. Do not pay it; it is a typical address-poisoning trick\./);
  assert.match(w, /The vault would refuse it anyway\.$/);
  assert.match(lookalikeWarning(l, "hold"), /hold it for the owner/);
  assert.match(lookalikeWarning(l, "pay"), /would let this one through/);
  assert.match(lookalikeWarning({ ...l, label: undefined }), /imitates the address of a payee on this mandate's list/);
});

/** A stub of viem's public client: the vault's views and its Sentinel. */
function stubClient({ payees = LISTED, openCap = 0n, check = [2, REASONS.indexOf("PayeeNotAllowed")], failPayees = false } = {}) {
  const calls = [];
  return {
    calls,
    async readContract({ functionName, args }) {
      calls.push(functionName);
      switch (functionName) {
        case "check":
          return check;
        case "payees":
          if (failPayees) throw new Error("no such function");
          return payees;
        case "mandate":
          return { owner: "0x2ccb42B46e63BdA5eecc216bFDFC7a4a26A2e841", openCap };
        case "sentinel":
          return "0x7efe3B6d6FC5EC57dA7d2bF40019d8A099716EDA";
        case "record":
          return { vouches: 0, flags: 0, attempts: 0, firstSeen: 0n };
        case "status":
          return 0;
        default:
          throw new Error(`unexpected ${functionName}`);
      }
    },
  };
}
// each test uses its own vault, so the SDK's per-vault and per-mandate caches don't leak between tests
let n = 0;
const fresh = () => `0x${(++n).toString(16).padStart(40, "a")}`;
const MANDATE = `0x${"11".repeat(32)}`;
const REF = `0x${"22".repeat(32)}`;

test("previewPayment adds the lookalike and a warning, and keeps the old fields", async () => {
  const r = await previewPayment(stubClient(), { vault: fresh(), mandateId: MANDATE, payee: POISON, amount: 50_000n, ref: REF, labels: LABELS });
  assert.deepEqual([r.allowed, r.outcome, r.reason, r.text], [false, "refuse", "PayeeNotAllowed", "this payee is not on the mandate's list"]);
  assert.equal(r.lookalike.of, DATASHOP);
  assert.match(r.warning, /imitates DataShop's address .* The vault would refuse it anyway\./);
});

test("previewPayment of a listed payee has no warning", async () => {
  const r = await previewPayment(stubClient({ check: [0, 0] }), { vault: fresh(), mandateId: MANDATE, payee: DATASHOP, amount: 50_000n, ref: REF });
  assert.equal(r.outcome, "pay");
  assert.equal("lookalike" in r, false);
  assert.equal("warning" in r, false);
});

test("previewPayment still answers when the payee list can't be read", async () => {
  const r = await previewPayment(stubClient({ failPayees: true }), { vault: fresh(), mandateId: MANDATE, payee: POISON, amount: 50_000n, ref: REF });
  assert.equal(r.reason, "PayeeNotAllowed");
  assert.equal("lookalike" in r, false);
});

test("check_payee with a mandate reports on_mandate and the lookalike", async () => {
  const tool = claudeCheckPayeeTool({ publicClient: stubClient(), vault: fresh(), mandateId: MANDATE, labels: LABELS });
  assert.match(tool.definition.description, /lookalike/);
  const r = await tool.run({ payee: POISON });
  const body = JSON.parse(r.content);
  assert.equal(r.isError, false);
  assert.equal(body.standing, "Unknown");
  assert.equal(body.on_mandate, false);
  assert.deepEqual(body.lookalike, { of: DATASHOP, label: "DataShop", reason: "same first 4 and last 4 characters" });
  assert.match(body.warning, /The vault would refuse it anyway\./);
  const listed = JSON.parse((await tool.run({ payee: DATASHOP })).content);
  assert.equal(listed.on_mandate, true);
  assert.equal("lookalike" in listed, false);
});

test("check_payee on a mandate that allows unlisted payees does not promise a refusal", async () => {
  const tool = claudeCheckPayeeTool({ publicClient: stubClient({ openCap: 100_000n }), vault: fresh(), mandateId: MANDATE });
  const body = JSON.parse((await tool.run({ payee: POISON })).content);
  assert.match(body.warning, /do not count on the vault to stop it/);
});

test("check_payee without a mandate keeps its old answer", async () => {
  const tool = claudeCheckPayeeTool({ publicClient: stubClient(), vault: fresh() });
  const body = JSON.parse((await tool.run({ payee: POISON })).content);
  assert.deepEqual(Object.keys(body), ["standing", "owners_vouching", "owners_flagging", "refused_for_owners"]);
});
