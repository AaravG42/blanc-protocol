import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  encodePacked,
  toHex,
} from "viem";
import { hardhat, sepolia } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import * as fs from "fs";
import * as path from "path";

const NETWORK = process.env.NETWORK || "localhost";

interface Order {
  maker: `0x${string}`;
  isBuy: boolean;
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
  amount: bigint;
  priceLimit: bigint;
  nonce: bigint;
  epoch: bigint;
}

interface StoredOrder {
  order: {
    maker: string;
    isBuy: boolean;
    tokenIn: string;
    tokenOut: string;
    amount: string;
    priceLimit: string;
    nonce: string;
    epoch: string;
  };
  salt: string;
  commitHash: string;
  revealed: boolean;
}

const HARDHAT_ACCOUNTS = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a",
  "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba",
];

function getNetworkConfig() {
  if (NETWORK === "sepolia") {
    return {
      chain: sepolia,
      rpcUrl: process.env.SEPOLIA_RPC_URL || `https://eth-sepolia.g.alchemy.com/v2/${process.env.ALCHEMY_API_KEY || "cR4WnXePioePZ5fFrnSiR"}`,
      deploymentPath: path.join(__dirname, "../../hardhat/deployments/sepolia"),
      getPrivateKey: (index: number) => {
        const envKeys = [
          process.env.MAKER_0_PRIVATE_KEY,
          process.env.MAKER_1_PRIVATE_KEY,
          process.env.MAKER_2_PRIVATE_KEY,
          process.env.MAKER_3_PRIVATE_KEY,
          process.env.MAKER_4_PRIVATE_KEY,
          process.env.MAKER_5_PRIVATE_KEY,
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

function loadBlancCoreAbi(deploymentPath: string) {
  const blancDeployment = JSON.parse(
    fs.readFileSync(path.join(deploymentPath, "BLANCCore.json"), "utf-8")
  );
  return blancDeployment.abi;
}

const LOCAL_ORDERS_FILE = path.join(__dirname, "localOrders.json");

function loadLocalOrders(): Record<string, StoredOrder[]> {
  if (fs.existsSync(LOCAL_ORDERS_FILE)) {
    return JSON.parse(fs.readFileSync(LOCAL_ORDERS_FILE, "utf-8"));
  }
  return {};
}

function saveLocalOrders(orders: Record<string, StoredOrder[]>) {
  fs.writeFileSync(LOCAL_ORDERS_FILE, JSON.stringify(orders, null, 2));
}

function generateSalt(): `0x${string}` {
  const randomBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    randomBytes[i] = Math.floor(Math.random() * 256);
  }
  return toHex(randomBytes) as `0x${string}`;
}

function hashOrder(order: Order, salt: `0x${string}`): `0x${string}` {
  return keccak256(
    encodePacked(
      [
        "address",
        "bool",
        "address",
        "address",
        "uint256",
        "uint256",
        "uint256",
        "uint256",
        "bytes32",
      ],
      [
        order.maker,
        order.isBuy,
        order.tokenIn,
        order.tokenOut,
        order.amount,
        order.priceLimit,
        order.nonce,
        order.epoch,
        salt,
      ]
    )
  );
}

async function checkCommit(epochId: number, makerIndex: number): Promise<boolean> {
  const networkConfig = getNetworkConfig();
  const blancCoreAbi = loadBlancCoreAbi(networkConfig.deploymentPath);

  const publicClient = createPublicClient({
    chain: networkConfig.chain,
    transport: http(networkConfig.rpcUrl),
  });

  const blancDeployment = JSON.parse(
    fs.readFileSync(path.join(networkConfig.deploymentPath, "BLANCCore.json"), "utf-8")
  );
  const blancAddress = blancDeployment.address as `0x${string}`;

  const privateKeyStr = networkConfig.getPrivateKey(makerIndex);
  if (!privateKeyStr) {
    throw new Error(`No private key found for maker index ${makerIndex}. Set MAKER_${makerIndex}_PRIVATE_KEY or DEPLOYER_PRIVATE_KEY env var.`);
  }
  const privateKey = privateKeyStr as `0x${string}`;
  const account = privateKeyToAccount(privateKey);

  try {
    const existingCommit = await publicClient.readContract({
      address: blancAddress,
      abi: blancCoreAbi,
      functionName: "commits",
      args: [epochId, account.address],
    }) as `0x${string}`;

    return existingCommit !== "0x0000000000000000000000000000000000000000000000000000000000000000";
  } catch (error) {
    return false;
  }
}

async function commitOrder(
  epochId: number,
  makerIndex: number,
  isBuy: boolean,
  amount: bigint,
  priceLimit: bigint
) {
  const networkConfig = getNetworkConfig();
  const blancCoreAbi = loadBlancCoreAbi(networkConfig.deploymentPath);

  const publicClient = createPublicClient({
    chain: networkConfig.chain,
    transport: http(networkConfig.rpcUrl),
  });

  const blancDeployment = JSON.parse(
    fs.readFileSync(path.join(networkConfig.deploymentPath, "BLANCCore.json"), "utf-8")
  );
  const daoTokenDeployment = JSON.parse(
    fs.readFileSync(path.join(networkConfig.deploymentPath, "DAOToken.json"), "utf-8")
  );
  const usdcDeployment = JSON.parse(
    fs.readFileSync(path.join(networkConfig.deploymentPath, "USDCMock.json"), "utf-8")
  );

  const blancAddress = blancDeployment.address as `0x${string}`;
  const daoTokenAddress = daoTokenDeployment.address as `0x${string}`;
  const usdcAddress = usdcDeployment.address as `0x${string}`;

  const privateKeyStr = networkConfig.getPrivateKey(makerIndex);
  if (!privateKeyStr) {
    throw new Error(`No private key found for maker index ${makerIndex}. Set MAKER_${makerIndex}_PRIVATE_KEY or DEPLOYER_PRIVATE_KEY env var.`);
  }
  const privateKey = privateKeyStr as `0x${string}`;
  const account = privateKeyToAccount(privateKey);

  const nonce = BigInt(Date.now() * 1000 + Math.floor(Math.random() * 1000));

  const order: Order = {
    maker: account.address as `0x${string}`,
    isBuy,
    tokenIn: isBuy ? usdcAddress : daoTokenAddress,
    tokenOut: isBuy ? daoTokenAddress : usdcAddress,
    amount,
    priceLimit,
    nonce,
    epoch: BigInt(epochId),
  };

  const salt = generateSalt();
  const commitHash = hashOrder(order, salt);

  console.log(`\n=== Commit Order ===`);
  console.log(`Maker: ${account.address}`);
  console.log(`Side: ${isBuy ? "BUY" : "SELL"}`);
  console.log(`Amount: ${amount}`);
  console.log(`Price Limit: ${priceLimit}`);
  console.log(`Commit Hash: ${commitHash}`);

  const walletClient = createWalletClient({
    account,
    chain: networkConfig.chain,
    transport: http(networkConfig.rpcUrl),
  });

  try {
    const existingCommit = await publicClient.readContract({
      address: blancAddress,
      abi: blancCoreAbi,
      functionName: "commits",
      args: [epochId, account.address],
    }) as `0x${string}`;

    if (existingCommit !== "0x0000000000000000000000000000000000000000000000000000000000000000") {
      console.log(`⚠️  Already committed for this epoch. Existing commit: ${existingCommit}`);
      console.log(`   To commit a new order, wait for next epoch or use a different account.`);
      
      const localOrders = loadLocalOrders();
      const key = `${epochId}-${account.address}`;
      const existingOrders = localOrders[key] || [];
      const matchingOrder = existingOrders.find(o => o.commitHash === existingCommit);
      
      if (!matchingOrder) {
        console.log(`\n   ⚠️  WARNING: Commit exists on-chain but not in localOrders.json!`);
        console.log(`   This means you won't be able to reveal without the salt.`);
        console.log(`   The order details (salt) are needed to reveal.`);
        console.log(`\n   If you have the salt elsewhere, you can manually add it to localOrders.json.`);
        console.log(`   Otherwise, you'll need to wait for the next epoch to commit a new order.`);
      } else {
        console.log(`   ✓ Order found in localOrders.json - you can reveal it.`);
      }
      
      return;
    }
  } catch (error) {
    console.log("⚠️  Could not check existing commit, proceeding...");
  }

  try {
    const hash = await walletClient.writeContract({
      address: blancAddress,
      abi: blancCoreAbi,
      functionName: "commitOrder",
      args: [epochId, commitHash],
    });

    console.log(`Transaction hash: ${hash}`);

    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    console.log(`✅ Confirmed in block ${receipt.blockNumber}`);
  } catch (error: any) {
    if (error.message?.includes("Already committed") || error.reason === "Already committed") {
      console.log(`\n⚠️  Already committed for this epoch!`);
      console.log(`   Each maker can only commit once per epoch.`);
      console.log(`   Solutions:`);
      console.log(`   1. Wait for next epoch`);
      console.log(`   2. Use a different maker account (different MAKER_X_PRIVATE_KEY)`);
      console.log(`   3. Reset epoch start (if you're the owner)`);
      return;
    }
    throw error;
  }

  const localOrders = loadLocalOrders();
  const key = `${epochId}-${account.address}`;

  if (!localOrders[key]) {
    localOrders[key] = [];
  }

  localOrders[key].push({
    order: {
      maker: order.maker,
      isBuy: order.isBuy,
      tokenIn: order.tokenIn,
      tokenOut: order.tokenOut,
      amount: order.amount.toString(),
      priceLimit: order.priceLimit.toString(),
      nonce: order.nonce.toString(),
      epoch: order.epoch.toString(),
    },
    salt,
    commitHash,
    revealed: false,
  });

  saveLocalOrders(localOrders);
  console.log(`Order saved to ${LOCAL_ORDERS_FILE}`);
}

async function revealOrder(epochId: number, makerIndex: number) {
  const networkConfig = getNetworkConfig();
  const blancCoreAbi = loadBlancCoreAbi(networkConfig.deploymentPath);

  const publicClient = createPublicClient({
    chain: networkConfig.chain,
    transport: http(networkConfig.rpcUrl),
  });

  const blancDeployment = JSON.parse(
    fs.readFileSync(path.join(networkConfig.deploymentPath, "BLANCCore.json"), "utf-8")
  );
  const daoTokenDeployment = JSON.parse(
    fs.readFileSync(path.join(networkConfig.deploymentPath, "DAOToken.json"), "utf-8")
  );
  const usdcDeployment = JSON.parse(
    fs.readFileSync(path.join(networkConfig.deploymentPath, "USDCMock.json"), "utf-8")
  );

  const blancAddress = blancDeployment.address as `0x${string}`;
  const daoTokenAddress = daoTokenDeployment.address as `0x${string}`;
  const usdcAddress = usdcDeployment.address as `0x${string}`;

  const privateKeyStr = networkConfig.getPrivateKey(makerIndex);
  if (!privateKeyStr) {
    throw new Error(`No private key found for maker index ${makerIndex}. Set MAKER_${makerIndex}_PRIVATE_KEY or DEPLOYER_PRIVATE_KEY env var.`);
  }
  const privateKey = privateKeyStr as `0x${string}`;
  const account = privateKeyToAccount(privateKey);

  const localOrders = loadLocalOrders();
  const key = `${epochId}-${account.address}`;

  if (!localOrders[key] || localOrders[key].length === 0) {
    console.log(`No orders found for epoch ${epochId} and maker ${account.address}`);
    return;
  }

  const commitCount = await publicClient.readContract({
    address: blancAddress,
    abi: blancCoreAbi,
    functionName: "getCommitCount",
    args: [epochId, account.address],
  }) as bigint;

  if (commitCount === 0n) {
    console.log(`\n❌ ERROR: No commits found on-chain for this address and epoch.`);
    console.log(`   You need to commit first before revealing.`);
    return;
  }

  const onChainCommitHashes: `0x${string}`[] = [];
  for (let i = 0; i < Number(commitCount); i++) {
    const commitHash = await publicClient.readContract({
      address: blancAddress,
      abi: blancCoreAbi,
      functionName: "commits",
      args: [epochId, account.address, i],
    }) as `0x${string}`;
    onChainCommitHashes.push(commitHash);
  }

  let storedOrder: StoredOrder | undefined;
  let commitIndex = -1;
  
  for (let i = 0; i < onChainCommitHashes.length; i++) {
    const onChainCommitHash = onChainCommitHashes[i];
    
    for (const o of localOrders[key]) {
      if (o.revealed) continue;
      if (o.commitHash === onChainCommitHash) {
        storedOrder = o;
        commitIndex = i;
        break;
      }
    }
    
    if (!storedOrder) {
      for (const o of localOrders[key]) {
        if (o.revealed) continue;
        const isBuy = o.order.isBuy;
        const testOrder: Order = {
          maker: account.address as `0x${string}`,
          isBuy: isBuy,
          tokenIn: isBuy ? usdcAddress : daoTokenAddress,
          tokenOut: isBuy ? daoTokenAddress : usdcAddress,
          amount: BigInt(o.order.amount),
          priceLimit: BigInt(o.order.priceLimit),
          nonce: BigInt(o.order.nonce),
          epoch: BigInt(o.order.epoch),
        };
        const computedHash = hashOrder(testOrder, o.salt as `0x${string}`);
        if (computedHash === onChainCommitHash) {
          storedOrder = o;
          storedOrder.order.tokenIn = testOrder.tokenIn;
          storedOrder.order.tokenOut = testOrder.tokenOut;
          storedOrder.commitHash = computedHash;
          commitIndex = i;
          saveLocalOrders(localOrders);
          break;
        }
      }
    }
    
    if (storedOrder) break;
  }

  if (!storedOrder || commitIndex === -1) {
    console.log(`\n❌ ERROR: No local order matches any on-chain commit hash!`);
    console.log(`   On-chain hashes: ${onChainCommitHashes.join(", ")}`);
    console.log(`   Epoch: ${epochId}, Maker: ${account.address}`);
    console.log(`\n   This means:`);
    console.log(`   - The order was committed on-chain, but the salt/order details are not in localOrders.json`);
    console.log(`   - This happens if you committed in a previous run or deleted localOrders.json`);
    console.log(`\n   ⚠️  IMPORTANT: You CANNOT reveal without the salt!`);
    console.log(`   The salt is needed to prove you know the order details.`);
    console.log(`\n   Solutions:`);
    console.log(`   1. If you have the salt elsewhere, add it to localOrders.json manually`);
    console.log(`   2. If you don't have the salt, you must recommit the order in a new epoch`);
    console.log(`   3. For testing: Delete localOrders.json and recommit: rm packages/nextjs/scripts/localOrders.json`);
    return;
  }

  if (storedOrder.revealed) {
    console.log(`This order has already been revealed.`);
    return;
  }

  const isBuy = storedOrder.order.isBuy;
  const order: Order = {
    maker: account.address as `0x${string}`,
    isBuy: isBuy,
    tokenIn: storedOrder.order.tokenIn as `0x${string}`,
    tokenOut: storedOrder.order.tokenOut as `0x${string}`,
    amount: BigInt(storedOrder.order.amount),
    priceLimit: BigInt(storedOrder.order.priceLimit),
    nonce: BigInt(storedOrder.order.nonce),
    epoch: BigInt(storedOrder.order.epoch),
  };

  console.log(`\n=== Reveal Order ===`);
  console.log(`Maker: ${order.maker}`);
  console.log(`Side: ${order.isBuy ? "BUY" : "SELL"}`);
  console.log(`Amount: ${order.amount}`);
  console.log(`Price Limit: ${order.priceLimit}`);

  const walletClient = createWalletClient({
    account,
    chain: networkConfig.chain,
    transport: http(networkConfig.rpcUrl),
  });

  const orderTuple = {
    maker: order.maker,
    isBuy: order.isBuy,
    tokenIn: order.tokenIn,
    tokenOut: order.tokenOut,
    amount: order.amount,
    priceLimit: order.priceLimit,
    nonce: order.nonce,
    epoch: order.epoch,
  };

  const hash = await walletClient.writeContract({
    address: blancAddress,
    abi: blancCoreAbi,
    functionName: "revealOrder",
    args: [epochId, orderTuple, storedOrder.salt as `0x${string}`, commitIndex],
  });

  console.log(`Transaction hash: ${hash}`);

  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  console.log(`Confirmed in block ${receipt.blockNumber}`);

  storedOrder.revealed = true;
  saveLocalOrders(localOrders);
  console.log(`Order marked as revealed`);
}

async function listOrders(epochId?: number) {
  const localOrders = loadLocalOrders();

  console.log(`\n=== Stored Orders ===`);

  for (const [key, orders] of Object.entries(localOrders)) {
    if (epochId && !key.startsWith(`${epochId}-`)) continue;

    console.log(`\nKey: ${key}`);
    for (const order of orders) {
      console.log(`  Side: ${order.order.isBuy ? "BUY" : "SELL"}`);
      console.log(`  Amount: ${order.order.amount}`);
      console.log(`  Price: ${order.order.priceLimit}`);
      console.log(`  Revealed: ${order.revealed}`);
      console.log(`  ---`);
    }
  }
}

const args = process.argv.slice(2);
let action = "commit";
let epochId = 1;
let makerIndex = 1;
let isBuy = false;
let amount = 1000n;
let priceLimit = 1000000n;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--action" && args[i + 1]) {
    action = args[i + 1];
  }
  if (args[i] === "--epoch" && args[i + 1]) {
    epochId = parseInt(args[i + 1]);
  }
  if (args[i] === "--maker" && args[i + 1]) {
    makerIndex = parseInt(args[i + 1]);
  }
  if (args[i] === "--side" && args[i + 1]) {
    isBuy = args[i + 1].toUpperCase() === "BUY";
  }
  if (args[i] === "--amount" && args[i + 1]) {
    amount = BigInt(args[i + 1]);
  }
  if (args[i] === "--price" && args[i + 1]) {
    priceLimit = BigInt(args[i + 1]);
  }
}

if (action === "commit") {
  commitOrder(epochId, makerIndex, isBuy, amount, priceLimit).catch(console.error);
} else if (action === "reveal") {
  revealOrder(epochId, makerIndex).catch(console.error);
} else if (action === "list") {
  listOrders(epochId).catch(console.error);
} else if (action === "check-commit") {
  checkCommit(epochId, makerIndex).then(committed => {
    if (committed) {
      console.log("Already committed");
      process.exit(1);
    } else {
      console.log("Not committed");
      process.exit(0);
    }
  }).catch(console.error);
} else {
  console.log("Unknown action. Use --action commit|reveal|list|check-commit");
}


