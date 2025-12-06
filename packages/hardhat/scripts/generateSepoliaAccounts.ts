import { ethers } from "ethers";
import * as fs from "fs";
import * as path from "path";

async function main() {
  console.log("===================================");
  console.log("Generate Sepolia Test Accounts");
  console.log("===================================\n");

  const numAccounts = parseInt(process.argv[2]) || 4;
  const accounts: Array<{ address: string; privateKey: string }> = [];

  console.log(`Generating ${numAccounts} new accounts...\n`);

  for (let i = 0; i < numAccounts; i++) {
    const wallet = ethers.Wallet.createRandom();
    accounts.push({
      address: wallet.address,
      privateKey: wallet.privateKey,
    });
  }

  console.log("Generated Accounts:\n");
  console.log("Copy these to your .env file or export them:\n");

  accounts.forEach((acc, index) => {
    console.log(`# Account ${index + 1}`);
    console.log(`MAKER_${index}_PRIVATE_KEY=${acc.privateKey}`);
    console.log(`# Address: ${acc.address}\n`);
  });

  console.log("\nFor Oracle accounts:");
  accounts.slice(0, 4).forEach((acc, index) => {
    console.log(`ORACLE_${index}_PRIVATE_KEY=${acc.privateKey}`);
  });

  console.log("\nFor Batcher/Deployer:");
  console.log(`DEPLOYER_PRIVATE_KEY=${accounts[0].privateKey}`);

  console.log("\n===================================");
  console.log("⚠️  IMPORTANT NEXT STEPS:");
  console.log("===================================");
  console.log("1. Fund these accounts with Sepolia ETH:");
  console.log("   - Get Sepolia ETH from: https://sepoliafaucet.com/");
  console.log("   - Or use: https://faucet.quicknode.com/ethereum/sepolia");
  console.log("\n2. Save these private keys securely!");
  console.log("   - Never commit private keys to git");
  console.log("   - Add them to .env.local or .env file");
  console.log("\n3. After funding, run the mint script:");
  console.log("   yarn hardhat run scripts/mintTokensSepolia.ts --network sepolia");
  console.log("\n4. Set environment variables:");
  console.log("   export NETWORK=sepolia");
  accounts.forEach((acc, index) => {
    console.log(`   export MAKER_${index}_PRIVATE_KEY=${acc.privateKey}`);
  });
  console.log("");

  const outputFile = path.join(__dirname, "../sepolia-accounts.json");
  fs.writeFileSync(
    outputFile,
    JSON.stringify(
      accounts.map((acc, index) => ({
        index,
        address: acc.address,
        privateKey: acc.privateKey,
        envVar: `MAKER_${index}_PRIVATE_KEY`,
      })),
      null,
      2
    )
  );
  console.log(`\n✅ Account details saved to: ${outputFile}`);
  console.log("   (This file contains private keys - keep it secure!)\n");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

