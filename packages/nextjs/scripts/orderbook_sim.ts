import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  encodePacked,
  toHex,
} from "viem";
import { hardhat } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import * as fs from "fs";
import * as path from "path";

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

function loadBlancCoreAbi() {
  const deployedPath = path.join(__dirname, "../../hardhat/deployments/localhost");
  const blancDeployment = JSON.parse(
    fs.readFileSync(path.join(deployedPath, "BLANCCore.json"), "utf-8")
  );
  return blancDeployment.abi;
}

const blancCoreAbi = loadBlancCoreAbi();

const HARDHAT_ACCOUNTS = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a",
  "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba",
];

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

async function commitOrder(
  epochId: number,
  makerIndex: number,
  isBuy: boolean,
  amount: bigint,
  priceLimit: bigint
) {
  const publicClient = createPublicClient({
    chain: hardhat,
    transport: http("http://127.0.0.1:8545"),
  });

  const deployedPath = path.join(__dirname, "../../hardhat/deployments/localhost");
  const blancDeployment = JSON.parse(
    fs.readFileSync(path.join(deployedPath, "BLANCCore.json"), "utf-8")
  );
  const daoTokenDeployment = JSON.parse(
    fs.readFileSync(path.join(deployedPath, "DAOToken.json"), "utf-8")
  );
  const usdcDeployment = JSON.parse(
    fs.readFileSync(path.join(deployedPath, "USDCMock.json"), "utf-8")
  );

  const blancAddress = blancDeployment.address as `0x${string}`;
  const daoTokenAddress = daoTokenDeployment.address as `0x${string}`;
  const usdcAddress = usdcDeployment.address as `0x${string}`;

  const privateKey = HARDHAT_ACCOUNTS[makerIndex] as `0x${string}`;
  const account = privateKeyToAccount(privateKey);

  const nonce = BigInt(Date.now());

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
    chain: hardhat,
    transport: http("http://127.0.0.1:8545"),
  });

  const hash = await walletClient.writeContract({
    address: blancAddress,
    abi: blancCoreAbi,
    functionName: "commitOrder",
    args: [epochId, commitHash],
  });

  console.log(`Transaction hash: ${hash}`);

  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  console.log(`Confirmed in block ${receipt.blockNumber}`);

  const localOrders = loadLocalOrders();
  const key = `${epochId}-${account.address}`;

  localOrders[key] = [{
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
  }];

  saveLocalOrders(localOrders);
  console.log(`Order saved to ${LOCAL_ORDERS_FILE}`);
}

async function revealOrder(epochId: number, makerIndex: number) {
  const publicClient = createPublicClient({
    chain: hardhat,
    transport: http("http://127.0.0.1:8545"),
  });

  const deployedPath = path.join(__dirname, "../../hardhat/deployments/localhost");
  const blancDeployment = JSON.parse(
    fs.readFileSync(path.join(deployedPath, "BLANCCore.json"), "utf-8")
  );
  const daoTokenDeployment = JSON.parse(
    fs.readFileSync(path.join(deployedPath, "DAOToken.json"), "utf-8")
  );
  const usdcDeployment = JSON.parse(
    fs.readFileSync(path.join(deployedPath, "USDCMock.json"), "utf-8")
  );

  const blancAddress = blancDeployment.address as `0x${string}`;
  const daoTokenAddress = daoTokenDeployment.address as `0x${string}`;
  const usdcAddress = usdcDeployment.address as `0x${string}`;

  const privateKey = HARDHAT_ACCOUNTS[makerIndex] as `0x${string}`;
  const account = privateKeyToAccount(privateKey);

  const localOrders = loadLocalOrders();
  const key = `${epochId}-${account.address}`;

  if (!localOrders[key] || localOrders[key].length === 0) {
    console.log(`No orders found for epoch ${epochId} and maker ${account.address}`);
    return;
  }

  const onChainCommitHash = await publicClient.readContract({
    address: blancAddress,
    abi: blancCoreAbi,
    functionName: "commits",
    args: [epochId, account.address],
  }) as `0x${string}`;

  if (onChainCommitHash === "0x0000000000000000000000000000000000000000000000000000000000000000") {
    console.log(`\n❌ ERROR: No commit found on-chain for this address and epoch.`);
    console.log(`   You need to commit first before revealing.`);
    return;
  }

  let storedOrder: StoredOrder | undefined;
  for (const o of localOrders[key]) {
    if (o.commitHash === onChainCommitHash) {
      storedOrder = o;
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
        saveLocalOrders(localOrders);
        break;
      }
    }
  }

  if (!storedOrder) {
    console.log(`\n❌ ERROR: No local order matches the on-chain commit hash!`);
    console.log(`   On-chain hash: ${onChainCommitHash}`);
    console.log(`\n   This likely means:`);
    console.log(`   - You committed after the last time localOrders.json was synced`);
    console.log(`   - Or contracts were redeployed`);
    console.log(`\n   Solution:`);
    console.log(`   1. Delete localOrders.json: rm packages/nextjs/scripts/localOrders.json`);
    console.log(`   2. Recommit your orders`);
    console.log(`   3. Then reveal again`);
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
    chain: hardhat,
    transport: http("http://127.0.0.1:8545"),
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
    args: [epochId, orderTuple, storedOrder.salt as `0x${string}`],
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
} else {
  console.log("Unknown action. Use --action commit|reveal|list");
}


