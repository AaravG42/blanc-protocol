import { ethers, network } from "hardhat";
import * as fs from "fs";
import * as path from "path";

async function main() {
  const networkName = network.name;
  const deploymentDir = networkName === "sepolia" ? "sepolia" : "localhost";
  const deployedPath = path.join(__dirname, "../deployments", deploymentDir);
  const blancDeployment = JSON.parse(
    fs.readFileSync(path.join(deployedPath, "BLANCCore.json"), "utf-8")
  );

  const blancCore = await ethers.getContractAt("BLANCCore", blancDeployment.address);
  const currentEpoch = await blancCore.currentEpoch();
  
  console.log(currentEpoch.toString());
}

main().catch(console.error);

