import { createPublicClient, createWalletClient, http } from "viem";
import { hardhat, sepolia } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import * as fs from "fs";
import * as path from "path";

const NETWORK = process.env.NETWORK || "localhost";

const HARDHAT_ACCOUNTS = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
];

function getNetworkConfig() {
  if (NETWORK === "sepolia") {
    return {
      chain: sepolia,
      rpcUrl: process.env.SEPOLIA_RPC_URL || `https://eth-sepolia.g.alchemy.com/v2/${process.env.ALCHEMY_API_KEY || "cR4WnXePioePZ5fFrnSiR"}`,
      deploymentPath: path.join(__dirname, "../../hardhat/deployments/sepolia"),
      getPrivateKey: (index: number) => {
        const envKeys = [
          process.env.ORACLE_0_PRIVATE_KEY,
          process.env.ORACLE_1_PRIVATE_KEY,
          process.env.ORACLE_2_PRIVATE_KEY,
          process.env.ORACLE_3_PRIVATE_KEY,
        ];
        return envKeys[index] || process.env.DEPLOYER_PRIVATE_KEY || "";
      },
    };
  } else {
    return {
      chain: hardhat,
      rpcUrl: "http://127.0.0.1:8545",
      deploymentPath: path.join(__dirname, "../../hardhat/deployments/localhost"),
      getPrivateKey: (index: number) => HARDHAT_ACCOUNTS[index] || HARDHAT_ACCOUNTS[0],
    };
  }
}

function loadAbi(contractName: string, deploymentPath: string) {
  const deployment = JSON.parse(
    fs.readFileSync(path.join(deploymentPath, `${contractName}.json`), "utf-8")
  );
  return deployment.abi;
}

async function submitOraclePrice(epochId: number, price: bigint, oracleIndex: number = 0) {
  const networkConfig = getNetworkConfig();
  const oracleManagerAbi = loadAbi("OracleManager", networkConfig.deploymentPath);

  const publicClient = createPublicClient({
    chain: networkConfig.chain,
    transport: http(networkConfig.rpcUrl),
  });

  const oracleDeployment = JSON.parse(
    fs.readFileSync(path.join(networkConfig.deploymentPath, "OracleManager.json"), "utf-8")
  );
  const oracleAddress = oracleDeployment.address as `0x${string}`;

  const privateKeyStr = networkConfig.getPrivateKey(oracleIndex);
  if (!privateKeyStr) {
    throw new Error(`No private key found for oracle index ${oracleIndex}. Set ORACLE_${oracleIndex}_PRIVATE_KEY or DEPLOYER_PRIVATE_KEY env var.`);
  }
  const privateKey = privateKeyStr as `0x${string}`;
  const account = privateKeyToAccount(privateKey);

  console.log(`\n=== Oracle Price Submission ===`);
  console.log(`Network: ${NETWORK}`);
  console.log(`Oracle: ${account.address}`);
  console.log(`Epoch: ${epochId}`);
  console.log(`Price: ${price}`);
  console.log(`Contract: ${oracleAddress}`);

  const isBonded = await publicClient.readContract({
    address: oracleAddress,
    abi: oracleManagerAbi,
    functionName: "isOracleBonded",
    args: [account.address],
  });

  if (!isBonded) {
    console.log("⚠️  Warning: Oracle is not bonded. Transaction may fail.");
  }

  const walletClient = createWalletClient({
    account,
    chain: networkConfig.chain,
    transport: http(networkConfig.rpcUrl),
  });

  try {
    const hasReported = await publicClient.readContract({
      address: oracleAddress,
      abi: oracleManagerAbi,
      functionName: "hasReported",
      args: [epochId, account.address],
    });

    if (hasReported) {
      console.log("ℹ️  Oracle has already reported for this epoch. Skipping...");
      return;
    }

    const hash = await walletClient.writeContract({
      address: oracleAddress,
      abi: oracleManagerAbi,
      functionName: "submitReport",
      args: [epochId, price],
    });

    console.log(`Transaction hash: ${hash}`);

    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    console.log(`✅ Confirmed in block ${receipt.blockNumber}`);

    const reportCount = await publicClient.readContract({
      address: oracleAddress,
      abi: oracleManagerAbi,
      functionName: "getReportCount",
      args: [epochId],
    });

    const medianPrice = await publicClient.readContract({
      address: oracleAddress,
      abi: oracleManagerAbi,
      functionName: "getEpochPrice",
      args: [epochId],
    });

    console.log(`Total reports for epoch: ${reportCount}`);
    console.log(`Current median price: ${medianPrice}`);
  } catch (error: any) {
    if (error.message?.includes("Already reported")) {
      console.log("ℹ️  Oracle has already reported for this epoch.");
    } else {
      console.error("❌ Error submitting oracle report:", error.message || error);
    }
  }
}

async function submitBulkPrices(epochId: number, prices: bigint[]) {
  console.log(`\n=== Bulk Oracle Price Submission ===`);
  console.log(`Epoch: ${epochId}`);
  console.log(`Prices: ${prices.map((p) => p.toString()).join(", ")}`);

  const maxOracles = NETWORK === "sepolia" ? 4 : HARDHAT_ACCOUNTS.length;
  for (let i = 0; i < prices.length && i < maxOracles; i++) {
    await submitOraclePrice(epochId, prices[i], i);
  }
}

const args = process.argv.slice(2);
let epochId = 1;
let price = 1000000n;
let oracleIndex = 0;
let bulk = false;
const prices: bigint[] = [];

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--epoch" && args[i + 1]) {
    epochId = parseInt(args[i + 1]);
  }
  if (args[i] === "--price" && args[i + 1]) {
    price = BigInt(args[i + 1]);
  }
  if (args[i] === "--oracle" && args[i + 1]) {
    oracleIndex = parseInt(args[i + 1]);
  }
  if (args[i] === "--bulk") {
    bulk = true;
  }
  if (args[i] === "--prices" && args[i + 1]) {
    const priceList = args[i + 1].replace(/[\[\]]/g, "").split(",");
    priceList.forEach((p) => prices.push(BigInt(p.trim())));
  }
}

if (bulk && prices.length > 0) {
  submitBulkPrices(epochId, prices).catch(console.error);
} else {
  submitOraclePrice(epochId, price, oracleIndex).catch(console.error);
}
