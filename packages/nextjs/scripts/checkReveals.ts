import { createPublicClient, http } from "viem";
import { sepolia } from "viem/chains";
import * as fs from "fs";
import * as path from "path";

const NETWORK = process.env.NETWORK || "localhost";

function getNetworkConfig() {
  if (NETWORK === "sepolia") {
    return {
      chain: sepolia,
      rpcUrl: process.env.SEPOLIA_RPC_URL || `https://eth-sepolia.g.alchemy.com/v2/${process.env.ALCHEMY_API_KEY || "cR4WnXePioePZ5fFrnSiR"}`,
      deploymentPath: path.join(__dirname, "../../hardhat/deployments/sepolia"),
    };
  } else {
    return {
      chain: sepolia,
      rpcUrl: "http://127.0.0.1:8545",
      deploymentPath: path.join(__dirname, "../../hardhat/deployments/localhost"),
    };
  }
}

async function checkReveals(epochId: number) {
  const networkConfig = getNetworkConfig();
  
  const blancCoreDeployment = JSON.parse(
    fs.readFileSync(path.join(networkConfig.deploymentPath, "BLANCCore.json"), "utf-8")
  );
  
  const blancCoreAbi = JSON.parse(
    fs.readFileSync(path.join(networkConfig.deploymentPath, "BLANCCore.json"), "utf-8")
  ).abi;

  const publicClient = createPublicClient({
    chain: networkConfig.chain,
    transport: http(networkConfig.rpcUrl),
  });

  const blancCoreAddress = blancCoreDeployment.address as `0x${string}`;

  console.log(`\n=== Checking Reveals for Epoch ${epochId} ===\n`);

  const currentEpoch = await publicClient.readContract({
    address: blancCoreAddress,
    abi: blancCoreAbi,
    functionName: "currentEpoch",
    args: [],
  }) as bigint;

  const currentPhase = await publicClient.readContract({
    address: blancCoreAddress,
    abi: blancCoreAbi,
    functionName: "currentPhase",
    args: [epochId],
  }) as number;

  const epochStartBlock = await publicClient.readContract({
    address: blancCoreAddress,
    abi: blancCoreAbi,
    functionName: "epochStartBlock",
    args: [],
  }) as bigint;

  const currentBlock = await publicClient.getBlockNumber();

  console.log(`Current epoch: ${currentEpoch}`);
  console.log(`Current phase for epoch ${epochId}: ${phaseNames[currentPhase] || currentPhase}`);
  console.log(`Epoch start block: ${epochStartBlock}`);
  console.log(`Current block: ${currentBlock}`);

  const commitEvents = await publicClient.getLogs({
    address: blancCoreAddress,
    event: {
      type: "event",
      name: "OrderCommitted",
      inputs: [
        { type: "uint32", name: "epochId", indexed: true },
        { type: "address", name: "maker", indexed: true },
        { type: "bytes32", name: "commitHash", indexed: false },
      ],
    },
    args: {
      epochId: epochId,
    },
    fromBlock: epochStartBlock > 0n ? epochStartBlock - 2n : 0n,
    toBlock: "latest",
  });

  console.log(`\nCommits for epoch ${epochId}: ${commitEvents.length}`);
  commitEvents.forEach((event, i) => {
    console.log(`  ${i + 1}. Maker: ${event.args.maker}, Hash: ${event.args.commitHash}`);
  });

  const revealEvents = await publicClient.getLogs({
    address: blancCoreAddress,
    event: {
      type: "event",
      name: "OrderRevealed",
      inputs: [
        { type: "uint32", name: "epochId", indexed: true },
        { type: "address", name: "maker", indexed: true },
      ],
    },
    args: {
      epochId: epochId,
    },
    fromBlock: epochStartBlock > 0n ? epochStartBlock - 2n : 0n,
    toBlock: "latest",
  });

  console.log(`\nReveals for epoch ${epochId}: ${revealEvents.length}`);
  revealEvents.forEach((event, i) => {
    console.log(`  ${i + 1}. Maker: ${event.args.maker}`);
  });

  if (commitEvents.length > 0 && revealEvents.length === 0) {
    console.log(`\n⚠️  WARNING: ${commitEvents.length} commits found but 0 reveals!`);
    console.log(`\nTo reveal orders, run:`);
    console.log(`  yarn exec tsx scripts/orderbook_sim.ts --action reveal --epoch ${epochId} --maker X`);
    console.log(`\nWhere X is the maker index. Check localOrders.json to see which makers have orders.`);
  } else if (commitEvents.length === revealEvents.length) {
    console.log(`\n✅ All commits have been revealed!`);
  } else if (revealEvents.length < commitEvents.length) {
    console.log(`\n⚠️  Only ${revealEvents.length} of ${commitEvents.length} commits have been revealed.`);
    const revealedMakers = new Set(revealEvents.map(e => e.args.maker.toLowerCase()));
    const unrevealed = commitEvents.filter(e => !revealedMakers.has(e.args.maker.toLowerCase()));
    console.log(`\nUnrevealed makers:`);
    unrevealed.forEach((event, i) => {
      console.log(`  ${i + 1}. ${event.args.maker}`);
    });
  }
}

const phaseNames = ["Commit", "Reveal", "Published", "Challenge", "Disputed", "RecomputeRequired", "Finalized"];

const args = process.argv.slice(2);
let epochId = 1;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--epoch" && args[i + 1]) {
    epochId = parseInt(args[i + 1]);
  }
}

checkReveals(epochId).catch(console.error);

