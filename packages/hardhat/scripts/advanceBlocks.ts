import { network } from "hardhat";

async function main() {
  const blocksEnv = process.env.BLOCKS;
  const args = process.argv.slice(2);
  const blocks = blocksEnv ? parseInt(blocksEnv) : (args.length > 0 ? parseInt(args[0]) : 10);

  console.log(`Mining ${blocks} blocks...`);

  for (let i = 0; i < blocks; i++) {
    await network.provider.send("evm_mine");
  }

  const blockNumber = await network.provider.send("eth_blockNumber");
  console.log(`Current block number: ${parseInt(blockNumber, 16)}`);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });


