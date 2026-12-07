// Prints the addresses and balances of the wallets in the root .env (never the keys).
//   pnpm --filter @twinseal/pq check-wallets
import { ethers } from "ethers";
import { connect } from "./lib.mjs";

const TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483";
const { provider, chainId } = await connect();
const token = new ethers.Contract(TUSD8, ["function balanceOf(address) view returns (uint256)"], provider);
console.log(`chain ${chainId}`);
for (const name of ["DEPLOYER_PRIVATE_KEY", "DEMO_OWNER_PRIVATE_KEY", "AGENT_PRIVATE_KEY"]) {
  const k = process.env[name];
  if (!k) { console.log(`${name}: not set`); continue; }
  const addr = new ethers.Wallet(k).address;
  const gas = await provider.getBalance(addr);
  const usd = (await provider.getCode(TUSD8)) === "0x" ? 0n : await token.balanceOf(addr);
  console.log(`${name}: ${addr}  tQDAY ${ethers.formatEther(gas)}  tUSD8 ${ethers.formatUnits(usd, 6)}`);
}
