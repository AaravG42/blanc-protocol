import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

async function main() {
  const deployedPath = path.join(__dirname, "../deployments/localhost");
  const blancDeployment = JSON.parse(
    fs.readFileSync(path.join(deployedPath, "BLANCCore.json"), "utf-8")
  );

  const [deployer] = await ethers.getSigners();
  const blancCore = await ethers.getContractAt("BLANCCore", blancDeployment.address, deployer);

  const currentBlock = await ethers.provider.getBlockNumber();
  console.log(`Current block: ${currentBlock}`);

  const epochStartBefore = await blancCore.epochStartBlock();
  console.log(`Epoch start block (before): ${epochStartBefore}`);

  const tx = await blancCore.resetEpochStart();
  await tx.wait();

  const epochStartAfter = await blancCore.epochStartBlock();
  console.log(`Epoch start block (after): ${epochStartAfter}`);

  const commitEnd = await blancCore.getCommitEndBlock();
  const revealEnd = await blancCore.getRevealEndBlock();
  console.log(`Commit phase ends at block: ${commitEnd}`);
  console.log(`Reveal phase ends at block: ${revealEnd}`);
}

main().catch(console.error);

