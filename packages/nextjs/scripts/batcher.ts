import { createPublicClient, createWalletClient, http, keccak256, encodePacked } from "viem";
import { hardhat } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import * as fs from "fs";
import * as path from "path";

const REORG_BUFFER = 2n;

interface Order {
  maker: `0x${string}`;
  isBuy: boolean;
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
  amount: bigint;
  priceLimit: bigint;
  nonce: bigint;
  epoch: bigint;
  sortKey?: string;
  filledAmount?: bigint;
}

interface Allocation {
  maker: `0x${string}`;
  isBuy: boolean;
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
  filledAmount: bigint;
  clearingPrice: bigint;
}

interface MerkleTree {
  root: `0x${string}`;
  leaves: `0x${string}`[];
  proofs: Map<string, `0x${string}`[]>;
}

function loadAbi(contractName: string) {
  const deployedPath = path.join(__dirname, "../../hardhat/deployments/localhost");
  const deployment = JSON.parse(
    fs.readFileSync(path.join(deployedPath, `${contractName}.json`), "utf-8")
  );
  return deployment.abi;
}

const blancCoreAbi = loadAbi("BLANCCore");
const oracleManagerAbi = loadAbi("OracleManager");

function computeLeaf(
  epoch: bigint,
  isBuy: boolean,
  maker: `0x${string}`,
  tokenIn: `0x${string}`,
  tokenOut: `0x${string}`,
  filledAmount: bigint,
  clearingPrice: bigint
): `0x${string}` {
  return keccak256(
    encodePacked(
      ["uint256", "uint8", "address", "address", "address", "uint256", "uint256"],
      [epoch, isBuy ? 1 : 0, maker, tokenIn, tokenOut, filledAmount, clearingPrice]
    )
  );
}

function buildMerkleTree(leaves: `0x${string}`[]): MerkleTree {
  if (leaves.length === 0) {
    return {
      root: "0x0000000000000000000000000000000000000000000000000000000000000000",
      leaves: [],
      proofs: new Map(),
    };
  }

  const proofs = new Map<string, `0x${string}`[]>();
  leaves.forEach((leaf) => proofs.set(leaf, []));

  let currentLevel = [...leaves];

  while (currentLevel.length > 1) {
    const nextLevel: `0x${string}`[] = [];
    const newProofs = new Map<string, `0x${string}`[]>();

    for (let i = 0; i < currentLevel.length; i += 2) {
      const left = currentLevel[i];
      const right = i + 1 < currentLevel.length ? currentLevel[i + 1] : left;

      let parent: `0x${string}`;
      if (left < right) {
        parent = keccak256(encodePacked(["bytes32", "bytes32"], [left, right]));
      } else {
        parent = keccak256(encodePacked(["bytes32", "bytes32"], [right, left]));
      }

      nextLevel.push(parent);

      for (const [leafKey, existingProof] of proofs) {
        if (existingProof.length === 0 || existingProof[existingProof.length - 1] === left) {
          if (left !== right) {
            newProofs.set(leafKey, [...(proofs.get(leafKey) || [])]);
          }
        }
      }

      leaves.forEach((originalLeaf) => {
        const currentProof = proofs.get(originalLeaf) || [];
        const lastInProof = currentProof.length > 0 ? currentProof[currentProof.length - 1] : originalLeaf;

        if (lastInProof === left || (currentProof.length === 0 && originalLeaf === left)) {
          if (left !== right) {
            proofs.set(originalLeaf, [...currentProof, right]);
          }
        } else if (lastInProof === right || (currentProof.length === 0 && originalLeaf === right)) {
          if (left !== right) {
            proofs.set(originalLeaf, [...currentProof, left]);
          }
        }
      });
    }

    currentLevel = nextLevel;
  }

  return {
    root: currentLevel[0],
    leaves,
    proofs,
  };
}

function computeSortKey(entropy: `0x${string}`, order: Order): string {
  return keccak256(
    encodePacked(
      ["bytes32", "address", "uint256", "uint256", "uint256"],
      [entropy, order.maker, order.priceLimit, order.amount, order.nonce]
    )
  );
}

const PRICE_DECIMALS = 1000000n;
const DAO_DECIMALS = 10n ** 18n;
const USDC_DECIMALS = 10n ** 6n;

function usdcToDaoAmount(usdcAmount: bigint, price: bigint): bigint {
  return (usdcAmount * DAO_DECIMALS * PRICE_DECIMALS) / (price * USDC_DECIMALS);
}

function daoToUsdcAmount(daoAmount: bigint, price: bigint): bigint {
  return (daoAmount * price * USDC_DECIMALS) / (PRICE_DECIMALS * DAO_DECIMALS);
}

function computeSupplyAtPrice(sellers: Order[], price: bigint): bigint {
  return sellers
    .filter((s) => s.priceLimit <= price)
    .reduce((sum, s) => sum + s.amount, 0n);
}

function computeDemandAtPrice(buyers: Order[], price: bigint): bigint {
  return buyers
    .filter((b) => b.priceLimit >= price)
    .reduce((sum, b) => sum + usdcToDaoAmount(b.amount, price), 0n);
}

function allocateAtPrice(
  clearingPrice: bigint,
  sellers: Order[],
  buyers: Order[]
): Allocation[] {
  const allocations: Allocation[] = [];

  const eligibleSellers = sellers.filter((s) => s.priceLimit <= clearingPrice);
  const eligibleBuyers = buyers.filter((b) => b.priceLimit >= clearingPrice);

  const totalSupplyDao = eligibleSellers.reduce((sum, s) => sum + s.amount, 0n);
  const totalDemandDao = eligibleBuyers.reduce(
    (sum, b) => sum + usdcToDaoAmount(b.amount, clearingPrice),
    0n
  );

  console.log(`  Total supply (DAO): ${totalSupplyDao}`);
  console.log(`  Total demand (DAO): ${totalDemandDao}`);

  const tradableVolume = totalSupplyDao < totalDemandDao ? totalSupplyDao : totalDemandDao;
  console.log(`  Tradable volume (DAO): ${tradableVolume}`);

  if (totalSupplyDao <= totalDemandDao) {
    for (const seller of eligibleSellers) {
      const daoSold = seller.amount;
      const usdcReceived = daoToUsdcAmount(daoSold, clearingPrice);
      allocations.push({
        maker: seller.maker,
        isBuy: false,
        tokenIn: seller.tokenIn,
        tokenOut: seller.tokenOut,
        filledAmount: usdcReceived,
        clearingPrice,
      });
    }

    let remainingDaoSupply = totalSupplyDao;
    for (const buyer of eligibleBuyers) {
      if (remainingDaoSupply === 0n) break;
      const buyerWantsDao = usdcToDaoAmount(buyer.amount, clearingPrice);
      const daoFilled = buyerWantsDao < remainingDaoSupply ? buyerWantsDao : remainingDaoSupply;
      allocations.push({
        maker: buyer.maker,
        isBuy: true,
        tokenIn: buyer.tokenIn,
        tokenOut: buyer.tokenOut,
        filledAmount: daoFilled,
        clearingPrice,
      });
      remainingDaoSupply -= daoFilled;
    }
  } else {
    let remainingDaoNeeded = totalDemandDao;
    for (const seller of eligibleSellers) {
      if (remainingDaoNeeded === 0n) break;
      const daoSold = seller.amount < remainingDaoNeeded ? seller.amount : remainingDaoNeeded;
      const usdcReceived = daoToUsdcAmount(daoSold, clearingPrice);
      allocations.push({
        maker: seller.maker,
        isBuy: false,
        tokenIn: seller.tokenIn,
        tokenOut: seller.tokenOut,
        filledAmount: usdcReceived,
        clearingPrice,
      });
      remainingDaoNeeded -= daoSold;
    }

    for (const buyer of eligibleBuyers) {
      const daoReceived = usdcToDaoAmount(buyer.amount, clearingPrice);
      allocations.push({
        maker: buyer.maker,
        isBuy: true,
        tokenIn: buyer.tokenIn,
        tokenOut: buyer.tokenOut,
        filledAmount: daoReceived,
        clearingPrice,
      });
    }
  }

  return allocations;
}

async function runBatch(epochId: number, publish: boolean = true) {
  const publicClient = createPublicClient({
    chain: hardhat,
    transport: http("http://127.0.0.1:8545"),
  });

  const deployedPath = path.join(__dirname, "../../hardhat/deployments/localhost");
  const blancCoreDeployment = JSON.parse(
    fs.readFileSync(path.join(deployedPath, "BLANCCore.json"), "utf-8")
  );
  const oracleDeployment = JSON.parse(
    fs.readFileSync(path.join(deployedPath, "OracleManager.json"), "utf-8")
  );

  const blancCoreAddress = blancCoreDeployment.address as `0x${string}`;
  const oracleAddress = oracleDeployment.address as `0x${string}`;

  console.log(`\n=== BLANC Batcher - Epoch ${epochId} ===\n`);

  const logs = await publicClient.getLogs({
    address: blancCoreAddress,
    event: {
      type: "event",
      name: "OrderRevealed",
      inputs: [
        { type: "uint32", name: "epochId", indexed: true },
        { type: "address", name: "maker", indexed: true },
        {
          type: "tuple",
          name: "order",
          components: [
            { type: "address", name: "maker" },
            { type: "bool", name: "isBuy" },
            { type: "address", name: "tokenIn" },
            { type: "address", name: "tokenOut" },
            { type: "uint256", name: "amount" },
            { type: "uint256", name: "priceLimit" },
            { type: "uint256", name: "nonce" },
            { type: "uint256", name: "epoch" },
          ],
        },
      ],
    },
    args: {
      epochId: epochId,
    },
    fromBlock: 0n,
    toBlock: "latest",
  });

  const reveals: Order[] = logs.map((log) => {
    const args = log.args as { order: Order };
    return {
      maker: args.order.maker,
      isBuy: args.order.isBuy,
      tokenIn: args.order.tokenIn,
      tokenOut: args.order.tokenOut,
      amount: args.order.amount,
      priceLimit: args.order.priceLimit,
      nonce: args.order.nonce,
      epoch: args.order.epoch,
    };
  });

  console.log(`Found ${reveals.length} revealed orders`);

  if (reveals.length === 0) {
    console.log("No reveals found for this epoch");
    return;
  }

  const oraclePrice = await publicClient.readContract({
    address: oracleAddress,
    abi: oracleManagerAbi,
    functionName: "getEpochPrice",
    args: [epochId],
  }) as bigint;

  console.log(`Oracle price: ${oraclePrice}`);

  const revealEndBlock = await publicClient.readContract({
    address: blancCoreAddress,
    abi: blancCoreAbi,
    functionName: "getRevealEndBlock",
    args: [],
  }) as bigint;

  const currentBlock = await publicClient.getBlockNumber();
  const entropyBlockNum = revealEndBlock - REORG_BUFFER;

  console.log(`Current block: ${currentBlock}`);
  console.log(`Reveal end block: ${revealEndBlock}`);
  console.log(`Entropy block: ${entropyBlockNum}`);

  const entropyBlock = await publicClient.getBlock({ blockNumber: entropyBlockNum });
  const entropy = entropyBlock.hash as `0x${string}`;

  console.log(`Entropy hash: ${entropy}`);

  reveals.forEach((order) => {
    order.sortKey = computeSortKey(entropy, order);
  });

  const sellers = reveals.filter((o) => !o.isBuy).sort((a, b) => (a.sortKey! < b.sortKey! ? -1 : 1));
  const buyers = reveals.filter((o) => o.isBuy).sort((a, b) => (a.sortKey! < b.sortKey! ? -1 : 1));

  console.log(`\nSellers: ${sellers.length}, Buyers: ${buyers.length}`);

  const candidatePrices = [
    ...new Set([...sellers.map((s) => s.priceLimit), ...buyers.map((b) => b.priceLimit)]),
  ].sort((a, b) => (a < b ? -1 : 1));

  console.log(`\nCandidate prices: ${candidatePrices.map((p) => p.toString()).join(", ")}`);

  console.log("\n=== Tradable Volume Analysis ===");
  console.log("(Supply in DAO, Demand converted from USDC to DAO at each price)");
  console.log("\nSellers:");
  sellers.forEach((s, i) => {
    console.log(`  S${i+1}: ${Number(s.amount) / 1e18} DAO @ minPrice ${Number(s.priceLimit) / 1e6}`);
  });
  console.log("\nBuyers:");
  buyers.forEach((b, i) => {
    console.log(`  B${i+1}: ${Number(b.amount) / 1e6} USDC @ maxPrice ${Number(b.priceLimit) / 1e6}`);
  });

  let best = { price: 0n, volume: -1n };

  console.log("\nPrice Analysis:");
  for (const p of candidatePrices) {
    const supplyDao = computeSupplyAtPrice(sellers, p);
    const demandDao = computeDemandAtPrice(buyers, p);
    const volume = supplyDao < demandDao ? supplyDao : demandDao;

    const supplyFormatted = Number(supplyDao) / 1e18;
    const demandFormatted = Number(demandDao) / 1e18;
    const volumeFormatted = Number(volume) / 1e18;
    const priceFormatted = Number(p) / 1e6;

    const eligibleSellers = sellers.filter(s => s.priceLimit <= p);
    const eligibleBuyers = buyers.filter(b => b.priceLimit >= p);
    
    console.log(`\n  p=${priceFormatted.toFixed(4)} USDC/DAO:`);
    console.log(`    Eligible sellers: ${eligibleSellers.length} (${eligibleSellers.map(s => Number(s.amount) / 1e18).join(" + ")} DAO = ${supplyFormatted.toFixed(2)} DAO)`);
    console.log(`    Eligible buyers: ${eligibleBuyers.length} (${eligibleBuyers.map(b => `${Number(b.amount) / 1e6} USDC = ${(Number(b.amount) / 1e6 / priceFormatted).toFixed(2)} DAO`).join(", ")})`);
    console.log(`    Total demand: ${demandFormatted.toFixed(2)} DAO`);
    console.log(`    Volume: min(${supplyFormatted.toFixed(2)}, ${demandFormatted.toFixed(2)}) = ${volumeFormatted.toFixed(2)} DAO`);

    if (volume > best.volume) {
      best = { price: p, volume };
      console.log(`    ✅ NEW BEST (volume: ${volumeFormatted.toFixed(2)} DAO)`);
    } else if (volume === best.volume && oraclePrice > 0n) {
      const currentDiff = best.price > oraclePrice ? best.price - oraclePrice : oraclePrice - best.price;
      const newDiff = p > oraclePrice ? p - oraclePrice : oraclePrice - p;
      if (newDiff < currentDiff) {
        best = { price: p, volume };
        console.log(`    ✅ NEW BEST (tie-break: closer to oracle)`);
      }
    }
  }

  const clearingPrice = best.price;
  console.log(`\nSelected clearing price: ${Number(clearingPrice) / 1e6} USDC/DAO`);

  const allocations = allocateAtPrice(clearingPrice, sellers, buyers);

  console.log("\n=== Allocations ===");
  let totalSellDao = 0n;
  let totalBuyDao = 0n;
  let totalSellUsdc = 0n;
  let totalBuyUsdc = 0n;
  
  for (const alloc of allocations) {
    const priceFormatted = Number(alloc.clearingPrice) / 1e6;
    if (alloc.isBuy) {
      const daoReceived = Number(alloc.filledAmount) / 1e18;
      const usdcSpent = daoReceived * priceFormatted;
      totalBuyDao += alloc.filledAmount;
      totalBuyUsdc += daoToUsdcAmount(alloc.filledAmount, alloc.clearingPrice);
      console.log(`  BUY  ${alloc.maker.slice(0, 10)}...: receives ${daoReceived.toFixed(4)} DAO for ${usdcSpent.toFixed(2)} USDC @ ${priceFormatted}`);
    } else {
      const usdcReceived = Number(alloc.filledAmount) / 1e6;
      const daoSold = usdcReceived / priceFormatted;
      totalSellUsdc += alloc.filledAmount;
      totalSellDao += usdcToDaoAmount(alloc.filledAmount, alloc.clearingPrice);
      console.log(`  SELL ${alloc.maker.slice(0, 10)}...: sells ${daoSold.toFixed(4)} DAO for ${usdcReceived.toFixed(2)} USDC @ ${priceFormatted}`);
    }
  }
  
  console.log(`\n  Total SELL: ${(Number(totalSellDao) / 1e18).toFixed(4)} DAO → ${(Number(totalSellUsdc) / 1e6).toFixed(2)} USDC`);
  console.log(`  Total BUY:  ${(Number(totalBuyDao) / 1e18).toFixed(4)} DAO ← ${(Number(totalBuyUsdc) / 1e6).toFixed(2)} USDC`);
  
  const daoMatch = totalSellDao === totalBuyDao;
  const usdcMatch = totalSellUsdc === totalBuyUsdc;
  
  if (!daoMatch || !usdcMatch) {
    console.log(`  ⚠️  WARNING: Settlement mismatch!`);
    if (!daoMatch) console.log(`     DAO mismatch: ${totalSellDao} sold vs ${totalBuyDao} bought`);
    if (!usdcMatch) console.log(`     USDC mismatch: ${totalSellUsdc} received vs ${totalBuyUsdc} spent`);
  } else {
    console.log(`  ✅ Balanced settlement`);
  }

  const leaves = allocations.map((a) =>
    computeLeaf(BigInt(epochId), a.isBuy, a.maker, a.tokenIn, a.tokenOut, a.filledAmount, a.clearingPrice)
  );

  const merkleTree = buildMerkleTree(leaves);
  console.log(`\nMerkle root: ${merkleTree.root}`);

  const proofsDir = path.join(__dirname, "../proofs");
  if (!fs.existsSync(proofsDir)) {
    fs.mkdirSync(proofsDir, { recursive: true });
  }

  const proofsData = {
    epochId,
    clearingPrice: clearingPrice.toString(),
    merkleRoot: merkleTree.root,
    entropyBlock: entropyBlockNum.toString(),
    allocations: allocations.map((a, i) => ({
      maker: a.maker,
      isBuy: a.isBuy,
      tokenIn: a.tokenIn,
      tokenOut: a.tokenOut,
      filledAmount: a.filledAmount.toString(),
      clearingPrice: a.clearingPrice.toString(),
      leaf: leaves[i],
      proof: merkleTree.proofs.get(leaves[i]) || [],
    })),
  };

  fs.writeFileSync(path.join(proofsDir, `epoch-${epochId}.json`), JSON.stringify(proofsData, null, 2));
  console.log(`\nProofs saved to proofs/epoch-${epochId}.json`);

  if (publish) {
    console.log("\n=== Publishing Provisional Settlement ===");

    const privateKey = process.env.DEPLOYER_PRIVATE_KEY || "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

    const account = privateKeyToAccount(privateKey as `0x${string}`);
    const walletClient = createWalletClient({
      account,
      chain: hardhat,
      transport: http("http://127.0.0.1:8545"),
    });

    const hash = await walletClient.writeContract({
      address: blancCoreAddress,
      abi: blancCoreAbi,
      functionName: "publishProvisional",
      args: [epochId, merkleTree.root, clearingPrice, entropyBlockNum],
    });

    console.log(`Transaction hash: ${hash}`);

    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    console.log(`Transaction confirmed in block ${receipt.blockNumber}`);
  }

  console.log("\n=== Batch Complete ===\n");
}

const args = process.argv.slice(2);
let epochId = 1;
let shouldPublish = true;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--epoch" && args[i + 1]) {
    epochId = parseInt(args[i + 1]);
  }
  if (args[i] === "--no-publish") {
    shouldPublish = false;
  }
}

runBatch(epochId, shouldPublish).catch(console.error);


