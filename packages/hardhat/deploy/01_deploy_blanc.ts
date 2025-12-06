import { HardhatRuntimeEnvironment } from "hardhat/types";
import { DeployFunction } from "hardhat-deploy/types";
import { parseEther, parseUnits } from "ethers";

const deployBLANC: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  console.log("Deploying BLANC contracts with deployer:", deployer);

  const daoToken = await deploy("DAOToken", {
    contract: "MockERC20",
    from: deployer,
    args: ["DAO Token", "DAO", 18, parseUnits("100000000", 18)],
    log: true,
    autoMine: true,
  });

  const usdcMock = await deploy("USDCMock", {
    contract: "MockERC20",
    from: deployer,
    args: ["USD Coin Mock", "USDC", 6, parseUnits("10000000", 6)],
    log: true,
    autoMine: true,
  });

  const blancCore = await deploy("BLANCCore", {
    from: deployer,
    args: [],
    log: true,
    autoMine: true,
  });

  const escrowManager = await deploy("EscrowManager", {
    from: deployer,
    args: [],
    log: true,
    autoMine: true,
  });

  const oracleManager = await deploy("OracleManager", {
    from: deployer,
    args: [],
    log: true,
    autoMine: true,
  });

  const bondVault = await deploy("BondVault", {
    from: deployer,
    args: [],
    log: true,
    autoMine: true,
  });

  const disputeManager = await deploy("DisputeManager", {
    from: deployer,
    args: [],
    log: true,
    autoMine: true,
  });

  const blancCoreContract = await hre.ethers.getContractAt("BLANCCore", blancCore.address);
  const escrowManagerContract = await hre.ethers.getContractAt("EscrowManager", escrowManager.address);
  const oracleManagerContract = await hre.ethers.getContractAt("OracleManager", oracleManager.address);
  const bondVaultContract = await hre.ethers.getContractAt("BondVault", bondVault.address);
  const disputeManagerContract = await hre.ethers.getContractAt("DisputeManager", disputeManager.address);

  console.log("Wiring contracts together...");

  await blancCoreContract.setEscrowManager(escrowManager.address);
  await blancCoreContract.setDisputeManager(disputeManager.address);

  await escrowManagerContract.setBLANCCore(blancCore.address);

  await oracleManagerContract.setBondVault(bondVault.address);

  await bondVaultContract.setBLANCCore(blancCore.address);
  await bondVaultContract.setDisputeManager(disputeManager.address);
  await bondVaultContract.setOracleManager(oracleManager.address);

  await disputeManagerContract.setBLANCCore(blancCore.address);
  await disputeManagerContract.setOracleManager(oracleManager.address);
  await disputeManagerContract.setBondVault(bondVault.address);
  await disputeManagerContract.setBatcher(deployer);

  const signers = await hre.ethers.getSigners();
  const deployerSigner = signers[0];
  const daoTokenContract = await hre.ethers.getContractAt("MockERC20", daoToken.address);
  const usdcContract = await hre.ethers.getContractAt("MockERC20", usdcMock.address);

  console.log("Setting up deployer account...");
  const deployerDaoBalance = await daoTokenContract.balanceOf(deployer);
  const deployerUsdcBalance = await usdcContract.balanceOf(deployer);
  
  if (deployerDaoBalance < parseUnits("50000", 18)) {
    await daoTokenContract.mint(deployer, parseUnits("100000", 18));
    console.log(`  Minted 100,000 DAO to deployer`);
  }
  
  if (deployerUsdcBalance < parseUnits("25000", 6)) {
    await usdcContract.mint(deployer, parseUnits("50000", 6));
    console.log(`  Minted 50,000 USDC to deployer`);
  }

  try {
    await oracleManagerContract.registerOracle(deployer);
    await oracleManagerContract.bondOracle(deployer, { value: parseEther("1") });
    console.log(`  Registered deployer as oracle`);
  } catch (error: any) {
    if (!error.message?.includes("Already registered")) {
      console.log(`  Deployer oracle registration: ${error.message}`);
    }
  }

  console.log("Registering oracles and distributing tokens...");

  for (let i = 1; i < Math.min(signers.length, 6); i++) {
    const account = signers[i];
    
    const daoBalance = await daoTokenContract.balanceOf(account.address);
    const usdcBalance = await usdcContract.balanceOf(account.address);
    
    if (daoBalance < parseUnits("50000", 18)) {
      await daoTokenContract.connect(deployerSigner).mint(account.address, parseUnits("100000", 18));
      console.log(`  Minted 100,000 DAO to ${account.address}`);
    }
    
    if (usdcBalance < parseUnits("25000", 6)) {
      await usdcContract.connect(deployerSigner).mint(account.address, parseUnits("50000", 6));
      console.log(`  Minted 50,000 USDC to ${account.address}`);
    }

    try {
      await oracleManagerContract.connect(deployerSigner).registerOracle(account.address);
      await oracleManagerContract.connect(account).bondOracle(account.address, { value: parseEther("1") });
      console.log(`  Registered oracle: ${account.address}`);
    } catch (error: any) {
      if (error.message?.includes("Already registered")) {
        console.log(`  Oracle ${account.address} already registered`);
      } else {
        console.log(`  Oracle ${account.address} registration error: ${error.message}`);
      }
    }
  }

  console.log("Resetting epoch start to current block...");
  try {
    await blancCoreContract.resetEpochStart();
    console.log("Epoch start reset successfully.");
  } catch (error: any) {
    if (error.message?.includes("Epoch already has settlement") || error.message?.includes("Epoch already finalized")) {
      console.log("  ⚠️  Skipping epoch reset (epoch already has settlement or is finalized)");
    } else {
      console.log(`  ⚠️  Could not reset epoch: ${error.message}`);
    }
  }

  console.log("\n=== BLANC Deployment Summary ===");
  console.log("DAOToken:", daoToken.address);
  console.log("USDCMock:", usdcMock.address);
  console.log("BLANCCore:", blancCore.address);
  console.log("EscrowManager:", escrowManager.address);
  console.log("OracleManager:", oracleManager.address);
  console.log("BondVault:", bondVault.address);
  console.log("DisputeManager:", disputeManager.address);
  console.log("================================\n");
};

export default deployBLANC;

deployBLANC.tags = ["BLANC"];


