import { ethers, network } from "hardhat";
import { parseEther, Wallet } from "ethers";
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
  const deploymentDir = networkName === "sepolia" ? "sepolia" : "localhost";
  const deployedPath = path.join(__dirname, "../deployments", deploymentDir);
  const blancDeployment = JSON.parse(
    fs.readFileSync(path.join(deployedPath, "BLANCCore.json"), "utf-8")
  );

  const deployer = await getDeployerAccount();
  const blancCore = await ethers.getContractAt("BLANCCore", blancDeployment.address, deployer);

  const currentEpoch = await blancCore.currentEpoch();
  console.log(`Current epoch: ${currentEpoch}`);

  const epochData = await blancCore.getEpochData(currentEpoch);
  const isFinalized = epochData.finalized;

  console.log(`Is finalized: ${isFinalized}`);

  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`Deployer balance: ${ethers.formatEther(balance)} ETH`);

  if (balance < ethers.parseEther("0.001")) {
    console.log("⚠️  WARNING: Low balance! Transaction may fail.");
    console.log("   Get Sepolia ETH from: https://sepoliafaucet.com/");
  }

  try {
    if (isFinalized) {
      console.log("\n✅ Current epoch is finalized. Advancing to next epoch...");
      const tx = await blancCore.advanceEpoch();
      await tx.wait();
      
      const newEpoch = await blancCore.currentEpoch();
      console.log(`✅ Advanced to epoch ${newEpoch}`);
    } else {
      console.log("\n⚠️  Current epoch is not finalized. Resetting epoch start block...");
      const tx = await blancCore.resetEpochStart();
      await tx.wait();
      console.log(`✅ Reset epoch ${currentEpoch} start block`);
    }

    const epochStartBlock = await blancCore.epochStartBlock();
    const commitEnd = await blancCore.getCommitEndBlock();
    const revealEnd = await blancCore.getRevealEndBlock();
    
    console.log(`\nEpoch start block: ${epochStartBlock}`);
    console.log(`Commit phase ends at block: ${commitEnd}`);
    console.log(`Reveal phase ends at block: ${revealEnd}`);
    
  } catch (error: any) {
    if (error.message?.includes("insufficient funds")) {
      console.log("\n❌ ERROR: Insufficient funds for gas!");
      console.log(`   Deployer: ${deployer.address}`);
      console.log(`   Balance: ${ethers.formatEther(balance)} ETH`);
      console.log("\n   Solution:");
      console.log("   1. Get Sepolia ETH from: https://sepoliafaucet.com/");
      console.log("   2. Send ETH to:", deployer.address);
      console.log("   3. Try again");
    } else {
      throw error;
    }
  }
}

main().catch(console.error);

