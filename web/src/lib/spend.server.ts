// Server only. Keeps the public LLM demo inside a dollar budget, from the token counts the Claude API returns.
// Totals are kept in memory and in a small file in the OS temp folder, so a restart doesn't reset them.
// This is a guard, not a bill: the Console's usage page is the real number.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { envNumber } from "./envNumber";

const TOTAL_BUDGET = envNumber("LLM_BUDGET_USD", 40);
const DAILY_BUDGET = envNumber("LLM_DAILY_BUDGET_USD", 5);
const FILE = join(tmpdir(), "twinseal-llm-spend.json");

// $ per million tokens. claude-opus-5-5: $4 in, $20 out, cache writes $5, cache reads $0.20.
// Any other model (a server-side fallback) is priced at the higher Fable rates, to stay on the safe side.
const PRICES: Record<string, { input: number; output: number; cacheWrite: number; cacheRead: number }> = {
  opus: { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  other: { input: 8, output: 40, cacheWrite: 10, cacheRead: 0.2 },
};

interface State {
  total: number;
  day: string;
  today: number;
}

const today = () => new Date().toISOString().slice(0, 10);
let state: State | undefined;

function load(): State {
  if (!state) {
    try {
      state = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, "utf8")) as State) : undefined;
    } catch {
      state = undefined;
    }
    state ??= { total: 0, day: today(), today: 0 };
  }
  if (state.day !== today()) state = { ...state, day: today(), today: 0 };
  return state;
}

/** Why a new run can't start, or undefined if it can. */
export function overBudget(): string | undefined {
  const s = load();
  if (s.total >= TOTAL_BUDGET) return "The LLM agent has used its budget for this demo. Try the compromised-agent attacks.";
  if (s.today >= DAILY_BUDGET) return "The LLM agent has used today's budget. Try the compromised-agent attacks, or come back tomorrow.";
  return undefined;
}

interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

/** Adds one response's cost. Returns the cost in dollars. */
export function recordUsage(model: string, u: Usage): number {
  const p = model.includes("opus-5-5") ? PRICES.opus : PRICES.other;
  const cost =
    (u.input_tokens * p.input +
      u.output_tokens * p.output +
      (u.cache_creation_input_tokens ?? 0) * p.cacheWrite +
      (u.cache_read_input_tokens ?? 0) * p.cacheRead) /
    1e6;
  const s = load();
  s.total += cost;
  s.today += cost;
  try {
    writeFileSync(FILE, JSON.stringify(s));
  } catch {
    // read-only file system: the in-memory total still applies
  }
  return cost;
}

export function spent() {
  const s = load();
  return { total: s.total, today: s.today, totalBudget: TOTAL_BUDGET, dailyBudget: DAILY_BUDGET };
}
