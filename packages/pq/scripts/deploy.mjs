// Deploys the Keccak-f[1600] helper, the ML-DSA-65 verifier (Shanghai port) and TwinSealVault (which creates its Sentinel).
// Writes deployments/<chainId>.json.
//
//   Local:  anvil --hardfork shanghai, then `pnpm --filter @twinseal/pq deploy:local`  (also deploys MockUSD8)
//   Aevum:  RPC_URL=https://rpc-test.qday.info and DEPLOYER_PRIVATE_KEY in the root .env (a TEST wallet),
//           then `pnpm --filter @twinseal/pq deploy`  (uses the real tUSD8)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ethers } from "ethers";
import { root, artifact, connect, txOpts, confirm, readDeployment, writeDeployment, explorerTx } from "./lib.mjs";

const TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483";
const F1600_CODEHASH = "0x4afb4435879cdf8e50474c7aab2bc3a679caed432550ad6dba64f509309a817b";

const { provider, chainId, local, deployerKey, wallet } = await connect();
const deployer = wallet(deployerKey);
const opts = txOpts(local);
const out = readDeployment(chainId);
out.chainId = Number(chainId);
out.txs = out.txs ?? {};
console.log(`chain ${chainId}, deployer ${await deployer.getAddress()}`);

async function deployContract(label, art, args) {
  const f = new ethers.ContractFactory(art.abi, art.bytecode.object ?? art.bytecode, deployer);
  const c = await f.deploy(...args, opts);
  const r = await confirm(c.deploymentTransaction(), label);
  out.txs[label] = r.hash;
  console.log(`${label}: ${r.contractAddress}  gas ${r.gasUsed}  ${explorerTx(chainId, r.hash)}`);
  return r.contractAddress;
}

// 1. Keccak helper (once per chain; reused if one with the right code hash is recorded)
if (!out.f1600Helper || (await provider.getCode(out.f1600Helper)) === "0x") {
  const runtime = readFileSync(join(root, "contracts/lib/ETHDILITHIUM/test/f1600_170.hex"), "utf8").trim().replace(/^0x/, "");
  const initCode = "0x61" + (runtime.length / 2).toString(16).padStart(4, "0") + "8061000b5f395ff3" + runtime;
  const tx = await deployer.sendTransaction({ data: initCode, ...opts });
  const r = await confirm(tx, "Keccak helper");
  out.f1600Helper = r.contractAddress;
  out.txs.f1600Helper = r.hash;
  console.log(`Keccak helper: ${r.contractAddress}  gas ${r.gasUsed}  ${explorerTx(chainId, r.hash)}`);
}
const codeHash = ethers.keccak256(await provider.getCode(out.f1600Helper));
if (codeHash !== F1600_CODEHASH) throw new Error(`helper code hash ${codeHash} != expected`);

// 2. ML-DSA-65 verifier
if (!out.pqVerifier || (await provider.getCode(out.pqVerifier)) === "0x") {
  out.pqVerifier = await deployContract(
    "pqVerifier",
    artifact("contracts/lib/ETHDILITHIUM/out/ZKNOX_dilithium65.sol/ZKNOX_dilithium65.json"),
    [out.f1600Helper],
  );
}

// 3. Token: real tUSD8 on Aevum and on the fork, MockUSD8 on an empty local chain
if (chainId === 44005n || chainId === 440050n) out.token = TUSD8;
else if (!out.token || (await provider.getCode(out.token)) === "0x")
  out.token = await deployContract("token", artifact("contracts/out/MockUSD8.sol/MockUSD8.json"), []);

// 4. TwinSealVault (always fresh). The transactions recorded for the vault before it go with it; its address is
//    kept, because an owner's balance in an old vault can still be withdrawn from it.
if (out.vault) out.previousVaults = [...new Set([...(out.previousVaults ?? []), out.vault])];
out.txs = Object.fromEntries(Object.entries(out.txs).filter(([label]) => label === "f1600Helper" || label === "pqVerifier"));
out.vault = await deployContract("vault", artifact("contracts/out/TwinSealVault.sol/TwinSealVault.json"), [out.token, out.pqVerifier]);
out.deployBlock = await provider.getBlockNumber();
// the vault creates its Sentinel (what owners decided about payees) in its constructor
out.sentinel = await new ethers.Contract(out.vault, ["function sentinel() view returns (address)"], provider).sentinel();
console.log(`sentinel: ${out.sentinel}`);
delete out.demo; // a new vault needs a new demo mandate
writeDeployment(chainId, out);
console.log(`\nwrote deployments/${chainId}.json`);
