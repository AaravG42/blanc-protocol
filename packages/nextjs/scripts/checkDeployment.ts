import { createPublicClient, http } from "viem";
import { hardhat } from "viem/chains";
import * as fs from "fs";
import * as path from "path";

async function checkDeployment() {
  const publicClient = createPublicClient({
    chain: hardhat,
    transport: http("http://127.0.0.1:8545"),
  });

  const deployedPath = path.join(__dirname, "../../hardhat/deployments/localhost");
  
  if (!fs.existsSync(deployedPath)) {
    console.log("❌ Deployments directory doesn't exist!");
    console.log("   Run: yarn deploy");
    return;
  }

  const files = fs.readdirSync(deployedPath).filter(f => f.endsWith(".json"));
  console.log(`\n✅ Found ${files.length} deployed contracts:\n`);

  for (const file of files) {
    const contractName = file.replace(".json", "");
    const deployment = JSON.parse(
      fs.readFileSync(path.join(deployedPath, file), "utf-8")
    );
    
    const address = deployment.address as `0x${string}`;
    
    try {
      const code = await publicClient.getBytecode({ address });
      if (code && code !== "0x") {
        console.log(`  ✅ ${contractName}: ${address} (has code)`);
      } else {
        console.log(`  ❌ ${contractName}: ${address} (NO CODE - not deployed!)`);
      }
    } catch (error) {
      console.log(`  ❌ ${contractName}: ${address} (error checking)`);
    }
  }

  console.log("\n📋 Network Info:");
  try {
    const chainId = await publicClient.getChainId();
    console.log(`   Chain ID: ${chainId} (should be 31337 for Hardhat)`);
    
    const blockNumber = await publicClient.getBlockNumber();
    console.log(`   Current Block: ${blockNumber}`);
  } catch (error) {
    console.log("   ❌ Cannot connect to chain! Is 'yarn chain' running?");
  }
}

checkDeployment().catch(console.error);

