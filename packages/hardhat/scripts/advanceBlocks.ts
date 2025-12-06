import { network } from "hardhat";

async function main() {
  const blocksEnv = process.env.BLOCKS;
  const args = process.argv.slice(2);
  const blocks = blocksEnv ? parseInt(blocksEnv) : (args.length > 0 ? parseInt(args[0]) : 10);
  const networkName = network.name;

  if (networkName === "sepolia" || networkName === "mainnet" || networkName.startsWith("arbitrum") || networkName.startsWith("optimism") || networkName.startsWith("base")) {
    console.log(`\n⚠️  Cannot mine blocks on ${networkName}. Waiting for ${blocks} blocks to be mined naturally...`);
    console.log(`This will take approximately ${blocks * 12} seconds (assuming 12s block time).`);
    
    const currentBlock = parseInt(await network.provider.send("eth_blockNumber"), 16);
    const targetBlock = currentBlock + blocks;
    
    console.log(`Current block: ${currentBlock}`);
    console.log(`Target block: ${targetBlock}`);
    console.log(`Waiting for blocks...`);
    
    while (true) {
      const latestBlock = parseInt(await network.provider.send("eth_blockNumber"), 16);
      if (latestBlock >= targetBlock) {
        console.log(`✅ Reached target block ${latestBlock}`);
        break;
      }
      const remaining = targetBlock - latestBlock;
      console.log(`  Block ${latestBlock}/${targetBlock} (${remaining} remaining)...`);
      await new Promise(resolve => setTimeout(resolve, 12000));
    }
  } else {
    console.log(`Mining ${blocks} blocks...`);

    for (let i = 0; i < blocks; i++) {
      await network.provider.send("evm_mine");
    }

    const blockNumber = await network.provider.send("eth_blockNumber");
    console.log(`Current block number: ${parseInt(blockNumber, 16)}`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });


