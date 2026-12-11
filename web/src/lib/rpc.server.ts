import { http } from "viem";

/**
 * The HTTP transport for every server-side RPC call. Aevum's public node sometimes takes longer than viem's 10 s
 * default to answer from the server's region, and four such timeouts in a row failed a demo step. 20 s per try,
 * with 2 retries, keeps a slow answer working and still fits the shortest route limit (60 s for /api/log).
 * A retried eth_sendRawTransaction resends the same signed bytes, so it can't pay twice.
 */
export function rpc() {
  return http(undefined, { timeout: 20_000, retryCount: 2, retryDelay: 500 });
}
