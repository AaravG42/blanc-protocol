import { ethers, deployments } from "hardhat";
import { parseUnits, parseEther } from "ethers";

async function main() {
  const signers = await ethers.getSigners();
  
  console.log("=== Account Seed Script ===\n");
  console.log("Available accounts:");
  
  for (let i = 0; i < Math.min(signers.length, 10); i++) {
    const signer = signers[i];
    const balance = await ethers.provider.getBalance(signer.address);
    console.log(`  [${i}] ${signer.address} - ${ethers.formatEther(balance)} ETH`);
  }

  const daoTokenDeployment = await deployments.get("DAOToken");
  const usdcDeployment = await deployments.get("USDCMock");
  const blancCoreDeployment = await deployments.get("BLANCCore");
  const escrowDeployment = await deployments.get("EscrowManager");
  const oracleDeployment = await deployments.get("OracleManager");

  const daoToken = await ethers.getContractAt("MockERC20", daoTokenDeployment.address);
  const usdc = await ethers.getContractAt("MockERC20", usdcDeployment.address);
  const oracleManager = await ethers.getContractAt("OracleManager", oracleDeployment.address);

  console.log("\n=== Contract Addresses ===");
  console.log("DAOToken:", daoTokenDeployment.address);
  console.log("USDC:", usdcDeployment.address);
  console.log("BLANCCore:", blancCoreDeployment.address);
  console.log("EscrowManager:", escrowDeployment.address);
  console.log("OracleManager:", oracleDeployment.address);

  const deployer = signers[0];
  
  console.log("\n=== Registering Additional Oracles ===");
  for (let i = 1; i < Math.min(signers.length, 4); i++) {
    const oracle = signers[i];
    try {
      await oracleManager.connect(deployer).registerOracle(oracle.address);
      await oracleManager.connect(oracle).bondOracle(oracle.address, { value: parseEther("1") });
      console.log(`  Registered oracle: ${oracle.address}`);
    } catch {
      console.log(`  Oracle ${oracle.address} already registered or error`);
    }
  }

  console.log("\n=== Minting Additional Tokens ===");
  for (let i = 1; i < Math.min(signers.length, 6); i++) {
    const account = signers[i];
    
    const daoBalance = await daoToken.balanceOf(account.address);
    const usdcBalance = await usdc.balanceOf(account.address);
    
    if (daoBalance < parseUnits("50000", 18)) {
      await daoToken.connect(deployer).mint(account.address, parseUnits("100000", 18));
      console.log(`  Minted 100,000 DAO to ${account.address}`);
    }
    
    if (usdcBalance < parseUnits("25000", 6)) {
      await usdc.connect(deployer).mint(account.address, parseUnits("50000", 6));
      console.log(`  Minted 50,000 USDC to ${account.address}`);
    }
  }

  console.log("\n=== Final Token Balances ===");
  for (let i = 0; i < Math.min(signers.length, 6); i++) {
    const account = signers[i];
    const daoBalance = await daoToken.balanceOf(account.address);
    const usdcBalance = await usdc.balanceOf(account.address);
    console.log(`  [${i}] ${account.address}`);
    console.log(`      DAO: ${ethers.formatUnits(daoBalance, 18)}`);
    console.log(`      USDC: ${ethers.formatUnits(usdcBalance, 6)}`);
  }

  console.log("\n=== Seed Complete ===");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });


