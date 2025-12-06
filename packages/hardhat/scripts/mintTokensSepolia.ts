import { ethers, network } from "hardhat";
import { parseUnits, parseEther, Wallet } from "ethers";
import * as fs from "fs";
import * as path from "path";
import * as dotenv from "dotenv";
import password from "@inquirer/password";

dotenv.config();

async function getDeployerAccount() {
  const networkName = network.name;

  if (networkName === "localhost" || networkName === "hardhat") {
    const signers = await ethers.getSigners();
    return signers[0];
  }

  const runtimeKey = process.env.__RUNTIME_DEPLOYER_PRIVATE_KEY;
  if (runtimeKey) {
    return new Wallet(runtimeKey, ethers.provider);
  }

  const encryptedKey = process.env.DEPLOYER_PRIVATE_KEY_ENCRYPTED;
  if (encryptedKey) {
    const pass = await password({ message: "Enter password to decrypt deployer private key:" });
    const wallet = await Wallet.fromEncryptedJson(encryptedKey, pass);
    return new Wallet(wallet.privateKey, ethers.provider);
  }

  const plainKey = process.env.DEPLOYER_PRIVATE_KEY;
  if (plainKey) {
    return new Wallet(plainKey, ethers.provider);
  }

  const signers = await ethers.getSigners();
  return signers[0];
}

async function main() {
  const networkName = network.name;

  if (networkName !== "sepolia") {
    console.log("⚠️  This script is designed for Sepolia. Use seedAccounts.ts for localhost.");
    console.log("   Run with: yarn hardhat run scripts/mintTokensSepolia.ts --network sepolia");
    return;
  }

  console.log("===================================");
  console.log("Mint Tokens to Accounts - Sepolia");
  console.log("===================================\n");

  const deployer = await getDeployerAccount();

  console.log(`Deployer: ${deployer.address}`);
  const deployerBalance = await ethers.provider.getBalance(deployer.address);
  console.log(`Balance: ${ethers.formatEther(deployerBalance)} ETH\n`);

  if (deployerBalance < parseEther("0.01")) {
    console.log("⚠️  WARNING: Deployer has low ETH balance!");
    console.log("   You need ETH for gas fees. Get Sepolia ETH from a faucet.\n");
  }

  const deploymentDir = "sepolia";
  const deployedPath = path.join(__dirname, "../deployments", deploymentDir);

  if (!fs.existsSync(deployedPath)) {
    console.log("❌ ERROR: Contracts not deployed to Sepolia!");
    console.log("   Run: yarn deploy --network sepolia");
    return;
  }

  const daoTokenDeployment = JSON.parse(
    fs.readFileSync(path.join(deployedPath, "DAOToken.json"), "utf-8")
  );
  const usdcDeployment = JSON.parse(
    fs.readFileSync(path.join(deployedPath, "USDCMock.json"), "utf-8")
  );
  const oracleManagerDeployment = JSON.parse(
    fs.readFileSync(path.join(deployedPath, "OracleManager.json"), "utf-8")
  );

  const daoToken = await ethers.getContractAt("MockERC20", daoTokenDeployment.address, deployer);
  const usdc = await ethers.getContractAt("MockERC20", usdcDeployment.address, deployer);
  const oracleManager = await ethers.getContractAt("OracleManager", oracleManagerDeployment.address, deployer);

  console.log("Contract Addresses:");
  console.log(`  DAOToken: ${daoTokenDeployment.address}`);
  console.log(`  USDCMock: ${usdcDeployment.address}`);
  console.log(`  OracleManager: ${oracleManagerDeployment.address}\n`);

  const accountsToFund: string[] = [];

  const accountsFile = path.join(__dirname, "../sepolia-accounts.json");
  if (fs.existsSync(accountsFile)) {
    console.log("📄 Found sepolia-accounts.json, using those accounts...\n");
    const accounts = JSON.parse(fs.readFileSync(accountsFile, "utf-8"));
    accounts.forEach((acc: any) => {
      accountsToFund.push(acc.address);
    });
  } else {
    console.log("📝 No sepolia-accounts.json found.");
    console.log("   Using accounts from environment variables or manual input.\n");
    console.log("   To use generated accounts, run:");
    console.log("   yarn hardhat run scripts/generateSepoliaAccounts.ts\n");

    const manualAccounts = process.env.MINT_TO_ADDRESSES;
    if (manualAccounts) {
      accountsToFund.push(...manualAccounts.split(",").map((a) => a.trim()));
    } else {
      console.log("⚠️  Set MINT_TO_ADDRESSES env var with comma-separated addresses,");
      console.log("   or create sepolia-accounts.json first.\n");
      return;
    }
  }

  if (accountsToFund.length === 0) {
    console.log("❌ No accounts to fund!");
    return;
  }

  console.log(`Funding ${accountsToFund.length} accounts...\n`);

  for (let i = 0; i < accountsToFund.length; i++) {
    const address = accountsToFund[i];
    console.log(`[${i + 1}/${accountsToFund.length}] ${address}`);

    try {
      const daoBalance = await daoToken.balanceOf(address);
      const usdcBalance = await usdc.balanceOf(address);

      const daoAmount = parseUnits("100000", 18);
      const usdcAmount = parseUnits("50000", 6);

      if (daoBalance < parseUnits("50000", 18)) {
        console.log(`  Minting 100,000 DAO...`);
        const tx1 = await daoToken.mint(address, daoAmount);
        await tx1.wait();
        console.log(`  ✅ Minted DAO (tx: ${tx1.hash})`);
      } else {
        console.log(`  ⏭️  Already has ${ethers.formatUnits(daoBalance, 18)} DAO`);
      }

      if (usdcBalance < parseUnits("25000", 6)) {
        console.log(`  Minting 50,000 USDC...`);
        const tx2 = await usdc.mint(address, usdcAmount);
        await tx2.wait();
        console.log(`  ✅ Minted USDC (tx: ${tx2.hash})`);
      } else {
        console.log(`  ⏭️  Already has ${ethers.formatUnits(usdcBalance, 6)} USDC`);
      }

      try {
        console.log(`  Registering as oracle...`);
        const tx3 = await oracleManager.registerOracle(address);
        await tx3.wait();
        console.log(`  ✅ Registered oracle (tx: ${tx3.hash})`);
        console.log(`  ⚠️  Note: Account needs to bond 1 ETH to become active oracle`);
      } catch (error: any) {
        if (error.message?.includes("Already registered") || error.message?.includes("already registered")) {
          console.log(`  ⏭️  Already registered as oracle`);
        } else {
          console.log(`  ⚠️  Oracle registration: ${error.message}`);
        }
      }
    } catch (error: any) {
      console.log(`  ❌ Error: ${error.message}`);
    }

    console.log("");
  }

  console.log("===================================");
  console.log("✅ Minting Complete!");
  console.log("===================================\n");

  console.log("Final balances:");
  for (let i = 0; i < accountsToFund.length; i++) {
    const address = accountsToFund[i];
    const daoBalance = await daoToken.balanceOf(address);
    const usdcBalance = await usdc.balanceOf(address);
    console.log(`  [${i + 1}] ${address}`);
    console.log(`      DAO: ${ethers.formatUnits(daoBalance, 18)}`);
    console.log(`      USDC: ${ethers.formatUnits(usdcBalance, 6)}`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

