"use client";

import { useState, useEffect } from "react";
import type { NextPage } from "next";
import { useAccount } from "wagmi";
import { Address } from "@scaffold-ui/components";
import { useScaffoldReadContract, useScaffoldWriteContract, useScaffoldEventHistory } from "~~/hooks/scaffold-eth";
import { useDeployedContractInfo } from "~~/hooks/scaffold-eth";
import { useBlancOrders } from "~~/hooks/useBlancOrders";
import { clearBlancStorage } from "~~/hooks/useNetworkAwareStorage";
import { keccak256, encodePacked, toHex } from "viem";

const phaseNames = ["Commit", "Reveal", "Published", "Challenge", "Disputed", "RecomputeRequired", "Finalized"];
const phaseColors = ["bg-green-600", "bg-yellow-600", "bg-orange-500", "bg-blue-600", "bg-red-600", "bg-purple-600", "bg-gray-600"];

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
  timestamp: number;
}

const TestPanel: NextPage = () => {
  const { address } = useAccount();
  const [blocksToMine, setBlocksToMine] = useState(1);
  const [commitSide, setCommitSide] = useState<"BUY" | "SELL">("SELL");
  const [commitAmount, setCommitAmount] = useState("100");
  const [commitPrice, setCommitPrice] = useState("1.0");
  const [oraclePrice, setOraclePrice] = useState("1.0");
  const [selectedEpoch, setSelectedEpoch] = useState<number | null>(null);
  const { orders, setStoredOrders, commitHashesFromEvents } = useBlancOrders();

  const { data: currentEpoch } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "currentEpoch",
  });

  const viewEpoch = selectedEpoch ?? currentEpoch ?? 1;

  useEffect(() => {
    if (currentEpoch && selectedEpoch === null) {
      setSelectedEpoch(currentEpoch);
    }
  }, [currentEpoch, selectedEpoch]);

  const { data: currentPhase } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "currentPhase",
    args: [viewEpoch],
  });

  const { data: epochData } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "getEpochData",
    args: [viewEpoch],
  });

  const { data: viewEpochPhase } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "currentPhase",
    args: [viewEpoch],
  });

  const { data: commitEndBlock } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "getCommitEndBlock",
  });

  const { data: revealEndBlock } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "getRevealEndBlock",
  });

  const { data: epochStartBlock } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "epochStartBlock",
  });

  const { data: commitEvents } = useScaffoldEventHistory({
    contractName: "BLANCCore",
    eventName: "OrderCommitted",
    fromBlock: epochStartBlock ? BigInt(epochStartBlock) - 2n : undefined,
    filters: { epochId: viewEpoch },
  });

  const { data: revealEvents } = useScaffoldEventHistory({
    contractName: "BLANCCore",
    eventName: "OrderRevealed",
    fromBlock: epochStartBlock ? BigInt(epochStartBlock) - 2n : undefined,
    filters: { epochId: viewEpoch },
  });

  const { data: allCommitEvents } = useScaffoldEventHistory({
    contractName: "BLANCCore",
    eventName: "OrderCommitted",
  });

  const { data: allRevealEvents } = useScaffoldEventHistory({
    contractName: "BLANCCore",
    eventName: "OrderRevealed",
  });

  const { data: commitHash } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "commits",
    args: address ? [viewEpoch, address] : undefined,
    enabled: !!address,
  });

  const { data: revealedOrder } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "getRevealedOrder",
    args: address ? [viewEpoch, address] : undefined,
    enabled: !!address,
  });

  const { data: daoTokenInfo } = useDeployedContractInfo({ contractName: "DAOToken" });
  const { data: usdcInfo } = useDeployedContractInfo({ contractName: "USDCMock" });

  const { writeContractAsync: writeBLANCCore } = useScaffoldWriteContract({ contractName: "BLANCCore" });
  const { writeContractAsync: writeOracle } = useScaffoldWriteContract({ contractName: "OracleManager" });

  const mineBlocks = async () => {
    try {
      const response = await fetch("http://127.0.0.1:8545", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          method: "hardhat_mine",
          params: [`0x${blocksToMine.toString(16)}`],
          id: 1,
        }),
      });
      if (response.ok) {
        window.location.reload();
      }
    } catch (error) {
      console.error("Failed to mine blocks:", error);
    }
  };

  const advanceToPhase = async (targetPhase: number) => {
    let blocks = 0;
    const currentBlock = await fetch("http://127.0.0.1:8545", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "eth_blockNumber", params: [], id: 1 }),
    }).then(r => r.json()).then(r => parseInt(r.result, 16));

    if (targetPhase === 1 && commitEndBlock) {
      blocks = Number(commitEndBlock) - currentBlock + 1;
    } else if (targetPhase === 2 && revealEndBlock) {
      blocks = Number(revealEndBlock) - currentBlock + 1;
    } else if (targetPhase === 3 && epochData?.[3]) {
      blocks = 1;
    }

    if (blocks > 0) {
      await fetch("http://127.0.0.1:8545", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          method: "hardhat_mine",
          params: [`0x${blocks.toString(16)}`],
          id: 1,
        }),
      });
      window.location.reload();
    }
  };

  const generateSalt = (): `0x${string}` => {
    const randomBytes = new Uint8Array(32);
    crypto.getRandomValues(randomBytes);
    return toHex(randomBytes) as `0x${string}`;
  };

  const hashOrder = (
    maker: `0x${string}`,
    isBuy: boolean,
    tokenIn: `0x${string}`,
    tokenOut: `0x${string}`,
    orderAmount: bigint,
    orderPriceLimit: bigint,
    nonce: bigint,
    epoch: bigint,
    salt: `0x${string}`
  ): `0x${string}` => {
    return keccak256(
      encodePacked(
        ["address", "bool", "address", "address", "uint256", "uint256", "uint256", "uint256", "bytes32"],
        [maker, isBuy, tokenIn, tokenOut, orderAmount, orderPriceLimit, nonce, epoch, salt]
      )
    );
  };

  const handleCommit = async () => {
    if (!address || !currentEpoch || !daoTokenInfo || !usdcInfo) return;

    const isBuy = commitSide === "BUY";
    const tokenIn = isBuy ? (usdcInfo.address as `0x${string}`) : (daoTokenInfo.address as `0x${string}`);
    const tokenOut = isBuy ? (daoTokenInfo.address as `0x${string}`) : (usdcInfo.address as `0x${string}`);

    const orderAmount = BigInt(Math.floor(parseFloat(commitAmount) * (isBuy ? 1e6 : 1e18)));
    const orderPriceLimit = BigInt(Math.floor(parseFloat(commitPrice) * 1e6));
    const nonce = BigInt(Date.now());
    const epoch = BigInt(currentEpoch);

    const salt = generateSalt();
    const commitHash = hashOrder(address as `0x${string}`, isBuy, tokenIn, tokenOut, orderAmount, orderPriceLimit, nonce, epoch, salt);

    try {
      await writeBLANCCore({
        functionName: "commitOrder",
        args: [currentEpoch, commitHash],
      });

      const newOrder: StoredOrder = {
        order: {
          maker: address,
          isBuy,
          tokenIn,
          tokenOut,
          amount: orderAmount.toString(),
          priceLimit: orderPriceLimit.toString(),
          nonce: nonce.toString(),
          epoch: epoch.toString(),
        },
        salt,
        commitHash,
        revealed: false,
        timestamp: Date.now(),
      };

      const updatedOrders = [...orders, newOrder];
      setStoredOrders(updatedOrders);
    } catch (error) {
      console.error("Commit failed:", error);
    }
  };

  const handleReveal = async (index: number) => {
    const unrevealedOrders = orders.filter(
      (o) => !o.revealed && o.order.maker.toLowerCase() === address?.toLowerCase() && Number(o.order.epoch) === viewEpoch
    );
    const order = unrevealedOrders[index];
    if (!order || order.revealed || !order.salt) return;

    try {
      const orderTuple = {
        maker: order.order.maker as `0x${string}`,
        isBuy: order.order.isBuy,
        tokenIn: order.order.tokenIn as `0x${string}`,
        tokenOut: order.order.tokenOut as `0x${string}`,
        amount: BigInt(order.order.amount),
        priceLimit: BigInt(order.order.priceLimit),
        nonce: BigInt(order.order.nonce),
        epoch: BigInt(order.order.epoch),
      };

      await writeBLANCCore({
        functionName: "revealOrder",
        args: [Number(order.order.epoch), orderTuple, order.salt as `0x${string}`],
      });

      const globalIndex = orders.findIndex(
        (o) => o.commitHash === order.commitHash && !o.revealed
      );
      if (globalIndex >= 0) {
        const updatedOrders = [...orders];
        updatedOrders[globalIndex].revealed = true;
        setStoredOrders(updatedOrders);
      }
    } catch (error) {
      console.error("Reveal failed:", error);
    }
  };

  const handleSubmitOraclePrice = async () => {
    if (!currentEpoch) return;
    try {
      await writeOracle({
        functionName: "submitReport",
        args: [currentEpoch, BigInt(Math.floor(parseFloat(oraclePrice) * 1e6))],
      });
    } catch (error) {
      console.error("Oracle submit failed:", error);
    }
  };

  const handleResetEpoch = async () => {
    if (!confirm("Reset epoch start? This will clear all commits for the current epoch.")) {
      return;
    }
    try {
      const tx = await writeBLANCCore({ functionName: "resetEpochStart" });
      await tx.wait();
      alert("✅ Epoch reset successfully!");
      window.location.reload();
    } catch (error: any) {
      console.error("Reset failed:", error);
      let errorMsg = "Failed to reset epoch.";
      if (error.message?.includes("Epoch already has settlement")) {
        errorMsg = "❌ Cannot reset: Epoch already has a settlement published.";
      } else if (error.message?.includes("Epoch already finalized")) {
        errorMsg = "❌ Cannot reset: Epoch is already finalized.";
      } else if (error.message) {
        errorMsg = `❌ Error: ${error.message}`;
      }
      alert(errorMsg);
    }
  };

  const handleFinalize = async () => {
    if (!currentEpoch) return;
    try {
      await writeBLANCCore({ functionName: "finalizeEpoch", args: [currentEpoch] });
    } catch (error) {
      console.error("Finalize failed:", error);
    }
  };

  const epochOrders = orders.filter(
    (o) => Number(o.order.epoch) === viewEpoch && o.order.maker.toLowerCase() === address?.toLowerCase()
  );
  const unrevealed = epochOrders.filter((o) => !o.revealed && o.salt);

  return (
    <div className="flex flex-col items-center pt-6 px-4">
      <div className="max-w-6xl w-full">
        <h1 className="text-3xl font-bold text-center mb-2">Test Control Panel</h1>
        <p className="text-center text-base-content/60 mb-6">Step through phases and test the settlement flow</p>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
          <div className={`${phaseColors[currentPhase ?? 0]} text-white rounded-2xl p-6 text-center`}>
            <div className="text-sm uppercase tracking-wide mb-1 opacity-80">Current Phase</div>
            <div className="text-3xl font-bold">{phaseNames[currentPhase ?? 0]}</div>
            <div className="text-sm opacity-80 mt-2">Epoch {currentEpoch?.toString()}</div>
            <div className="mt-4 pt-4 border-t border-white/20">
              <label className="text-xs opacity-80 mb-2 block">View Epoch</label>
              <input
                type="number"
                value={selectedEpoch ?? currentEpoch ?? 1}
                onChange={(e) => setSelectedEpoch(parseInt(e.target.value) || currentEpoch || 1)}
                className="input input-sm input-bordered bg-white/20 border-white/40 text-white w-24"
                min={1}
              />
              <button
                className="btn btn-sm btn-ghost ml-2"
                onClick={() => setSelectedEpoch(currentEpoch ?? 1)}
              >
                Current
              </button>
            </div>
          </div>

          <div className="bg-base-200 rounded-2xl p-6">
            <div className="text-sm text-base-content/60 mb-2">Block Info</div>
            <div className="text-sm space-y-1">
              <div>Epoch Start: <span className="font-mono">{epochStartBlock?.toString()}</span></div>
              <div>Commit End: <span className="font-mono">{commitEndBlock?.toString()}</span></div>
              <div>Reveal End: <span className="font-mono">{revealEndBlock?.toString()}</span></div>
              {epochData?.[3] && <div>Published: <span className="font-mono">{epochData[3].toString()}</span></div>}
            </div>
          </div>

          <div className="bg-base-200 rounded-2xl p-6">
            <div className="text-sm text-base-content/60 mb-2">Settlement Status (Epoch {viewEpoch})</div>
            <div className="text-sm space-y-1">
              <div>Commits: <span className="font-bold">{commitEvents?.length ?? 0}</span></div>
              <div>Reveals: <span className="font-bold">{revealEvents?.length ?? 0}</span></div>
              {address && commitHash && commitHash !== "0x0000000000000000000000000000000000000000000000000000000000000000" && (
                <div className="text-xs mt-2 pt-2 border-t">
                  <div>Your Commit:</div>
                  <div className="font-mono break-all">{commitHash}</div>
                </div>
              )}
              {address && revealedOrder && revealedOrder.maker !== "0x0000000000000000000000000000000000000000" && (
                <div className="text-xs mt-2 pt-2 border-t">
                  <div>Your Revealed Order:</div>
                  <div className="font-mono">
                    {revealedOrder.isBuy ? "BUY" : "SELL"} {Number(revealedOrder.amount) / (revealedOrder.isBuy ? 1e6 : 1e18)}
                  </div>
                </div>
              )}
              <div className="mt-2 pt-2 border-t">Merkle Root: <span className="font-mono text-xs">{epochData?.[0]?.slice(0, 12) || "None"}...</span></div>
              <div>Finalized: <span className={epochData?.[5] ? "text-green-500 font-bold" : ""}>{epochData?.[5] ? "Yes" : "No"}</span></div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6">
          <div className="bg-base-200 rounded-2xl p-6">
            <h3 className="font-semibold mb-4">Phase Controls</h3>
            <div className="space-y-3">
              <div className="flex gap-2">
                <input
                  type="number"
                  value={blocksToMine}
                  onChange={(e) => setBlocksToMine(parseInt(e.target.value) || 1)}
                  className="input input-bordered input-sm w-20"
                  min={1}
                />
                <button className="btn btn-sm btn-primary flex-1" onClick={mineBlocks}>
                  Mine Blocks
                </button>
              </div>

              <div className="flex gap-2 flex-wrap">
                <button
                  className="btn btn-sm btn-outline"
                  onClick={() => advanceToPhase(1)}
                  disabled={currentPhase !== 0}
                >
                  → Reveal
                </button>
                <button
                  className="btn btn-sm btn-outline"
                  onClick={() => advanceToPhase(2)}
                  disabled={currentPhase !== 1}
                >
                  → Published
                </button>
                <button
                  className="btn btn-sm btn-success"
                  onClick={handleFinalize}
                  disabled={currentPhase !== 3 || epochData?.[5]}
                >
                  Finalize
                </button>
              </div>

              <button className="btn btn-sm btn-warning w-full" onClick={handleResetEpoch}>
                Reset Epoch (Clear Orders)
              </button>
              <button
                className="btn btn-sm btn-error w-full mt-2"
                onClick={() => {
                  if (confirm("Clear all stored order data? This will reload the page.")) {
                    clearBlancStorage();
                  }
                }}
              >
                Clear All Storage
              </button>
            </div>
          </div>

          <div className="bg-base-200 rounded-2xl p-6">
            <h3 className="font-semibold mb-4">Oracle Price</h3>
            <div className="flex gap-2">
              <input
                type="number"
                value={oraclePrice}
                onChange={(e) => setOraclePrice(e.target.value)}
                className="input input-bordered input-sm flex-1"
                step="0.01"
              />
              <button className="btn btn-sm btn-secondary" onClick={handleSubmitOraclePrice}>
                Submit Price
              </button>
            </div>
            <div className="text-xs text-base-content/60 mt-2">
              Current oracle price for epoch {currentEpoch?.toString()}
            </div>
          </div>
        </div>

        {currentPhase === 0 && (
          <div className="bg-green-900/20 border border-green-500/30 rounded-2xl p-6 mb-6">
            <h3 className="font-semibold mb-4 text-green-400">Commit Order (Phase: Commit)</h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <label className="text-sm text-base-content/60">Side</label>
                <select
                  className="select select-bordered select-sm w-full"
                  value={commitSide}
                  onChange={(e) => setCommitSide(e.target.value as "BUY" | "SELL")}
                >
                  <option value="SELL">SELL DAO</option>
                  <option value="BUY">BUY DAO</option>
                </select>
              </div>
              <div>
                <label className="text-sm text-base-content/60">Amount</label>
                <input
                  type="number"
                  value={commitAmount}
                  onChange={(e) => setCommitAmount(e.target.value)}
                  className="input input-bordered input-sm w-full"
                />
              </div>
              <div>
                <label className="text-sm text-base-content/60">Price Limit</label>
                <input
                  type="number"
                  value={commitPrice}
                  onChange={(e) => setCommitPrice(e.target.value)}
                  className="input input-bordered input-sm w-full"
                  step="0.01"
                />
              </div>
              <div className="flex items-end">
                <button className="btn btn-sm btn-success w-full" onClick={handleCommit}>
                  Commit
                </button>
              </div>
            </div>
          </div>
        )}

        {currentPhase === 1 && unrevealed.length > 0 && (
          <div className="bg-yellow-900/20 border border-yellow-500/30 rounded-2xl p-6 mb-6">
            <h3 className="font-semibold mb-4 text-yellow-400">Reveal Orders (Phase: Reveal)</h3>
            <div className="space-y-2">
              {unrevealed.length === 0 ? (
                <p className="text-base-content/60 text-center py-4">No unrevealed orders for epoch {viewEpoch}</p>
              ) : (
                unrevealed.map((order, i) => (
                  <div key={i} className="flex justify-between items-center bg-base-300 rounded-xl p-3">
                    <div>
                      <span className={order.order.isBuy ? "text-green-500" : "text-red-500"}>
                        {order.order.isBuy ? "BUY" : "SELL"}
                      </span>
                      <span className="ml-2 font-mono text-sm">
                        {order.order.isBuy
                          ? (Number(order.order.amount) / 1e6).toFixed(2) + " USDC"
                          : (Number(order.order.amount) / 1e18).toFixed(4) + " DAO"
                        }
                      </span>
                      <span className="ml-2 text-base-content/60">
                        @ {(Number(order.order.priceLimit) / 1e6).toFixed(4)}
                      </span>
                      {order.commitHash && (
                        <div className="text-xs font-mono text-base-content/40 mt-1 break-all">
                          Commit: {order.commitHash.slice(0, 16)}...
                        </div>
                      )}
                    </div>
                    <button className="btn btn-sm btn-warning" onClick={() => handleReveal(i)}>
                      Reveal
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {currentPhase === 2 && (
          <div className="bg-orange-900/20 border border-orange-500/30 rounded-2xl p-6 mb-6">
            <h3 className="font-semibold mb-4 text-orange-400">Run Batcher (Phase: Published)</h3>
            <p className="text-sm text-base-content/60 mb-4">
              Run the batcher script to compute clearing price and publish settlement:
            </p>
            <code className="block bg-base-300 p-3 rounded-lg text-sm">
              cd packages/nextjs && yarn exec tsx scripts/batcher.ts --epoch {currentEpoch?.toString()}
            </code>
          </div>
        )}

        {currentPhase === 3 && (
          <div className="bg-blue-900/20 border border-blue-500/30 rounded-2xl p-6 mb-6">
            <h3 className="font-semibold mb-4 text-blue-400">Challenge Window (Phase: Challenge)</h3>
            <p className="text-sm text-base-content/60 mb-4">
              Settlement published. Mine 24 blocks to pass challenge window, then finalize.
            </p>
            <div className="flex gap-2">
              <button
                className="btn btn-primary"
                onClick={async () => {
                  await fetch("http://127.0.0.1:8545", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ jsonrpc: "2.0", method: "hardhat_mine", params: ["0x19"], id: 1 }),
                  });
                  window.location.reload();
                }}
              >
                Mine 25 Blocks
              </button>
              <button className="btn btn-success" onClick={handleFinalize}>
                Finalize Epoch
              </button>
            </div>
          </div>
        )}

        {currentPhase === 6 && (
          <div className="bg-gray-900/20 border border-gray-500/30 rounded-2xl p-6 mb-6">
            <h3 className="font-semibold mb-4 text-gray-400">Epoch Finalized</h3>
            <p className="text-sm text-base-content/60 mb-4">
              Go to the Claim page to claim your tokens, or check Settlement for details.
            </p>
          </div>
        )}

        <div className="bg-base-200 rounded-2xl p-6 mb-6">
          <h3 className="font-semibold mb-4">Order Events (Epoch {viewEpoch})</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <h4 className="text-sm text-base-content/60 mb-2">Commits ({commitEvents?.length ?? 0})</h4>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {commitEvents && commitEvents.length > 0 ? (
                  commitEvents.map((e, i) => (
                    <div key={i} className="text-xs bg-base-300 rounded p-2">
                      <div className="flex justify-between items-start">
                        <Address address={e.args.maker} />
                        {address && e.args.maker?.toLowerCase() === address.toLowerCase() && (
                          <span className="text-green-500 text-xs">You</span>
                        )}
                      </div>
                      {e.args.commitHash && (
                        <div className="font-mono text-xs mt-1 break-all text-base-content/60">
                          {e.args.commitHash}
                        </div>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-base-content/60">No commits for this epoch</p>
                )}
              </div>
            </div>
            <div>
              <h4 className="text-sm text-base-content/60 mb-2">Reveals ({revealEvents?.length ?? 0})</h4>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {revealEvents && revealEvents.length > 0 ? (
                  revealEvents.map((e, i) => (
                    <div key={i} className="text-xs bg-base-300 rounded p-2">
                      <div className="flex justify-between items-start">
                        <Address address={e.args.maker} />
                        <span className={e.args.order?.isBuy ? "text-green-500" : "text-red-500"}>
                          {e.args.order?.isBuy ? "BUY" : "SELL"}
                        </span>
                      </div>
                      {e.args.order && (
                        <div className="text-xs mt-1 text-base-content/60">
                          {e.args.order.isBuy
                            ? `${Number(e.args.order.amount) / 1e6} USDC`
                            : `${Number(e.args.order.amount) / 1e18} DAO`}
                          @ {Number(e.args.order.priceLimit) / 1e6}
                        </div>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-base-content/60">No reveals for this epoch</p>
                )}
              </div>
            </div>
          </div>
          <div className="mt-4 pt-4 border-t">
            <h4 className="text-sm text-base-content/60 mb-2">All Your Orders (All Epochs)</h4>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {orders.filter((o) => o.order.maker.toLowerCase() === address?.toLowerCase()).length > 0 ? (
                orders
                  .filter((o) => o.order.maker.toLowerCase() === address?.toLowerCase())
                  .map((order, i) => (
                    <div key={i} className="text-xs bg-base-300 rounded p-2">
                      <div className="flex justify-between">
                        <span>
                          Epoch {order.order.epoch} -{" "}
                          {order.order.amount !== "0" && order.order.amount ? (
                            <>
                              {order.order.isBuy ? "BUY" : "SELL"}{" "}
                              {order.order.isBuy
                                ? `${Number(order.order.amount) / 1e6} USDC`
                                : `${Number(order.order.amount) / 1e18} DAO`}
                            </>
                          ) : (
                            <span className="text-base-content/60">Commit Only (no details)</span>
                          )}
                        </span>
                        <span className={order.revealed ? "text-green-500" : order.salt ? "text-yellow-500" : "text-orange-500"}>
                          {order.revealed ? "✓ Revealed" : order.salt ? "⏳ Can Reveal" : "⚠️ No Salt"}
                        </span>
                      </div>
                      {order.commitHash && (
                        <div className="font-mono text-xs mt-1 break-all text-base-content/60">
                          Commit: {order.commitHash}
                        </div>
                      )}
                      {!order.salt && !order.revealed && (
                        <div className="text-xs mt-1 text-orange-500 space-y-1">
                          <div>⚠️ Cannot reveal: Salt not available.</div>
                          <div className="text-orange-400">
                            If you committed via script, use: <code className="bg-base-200 px-1 rounded">yarn exec tsx scripts/orderbook_sim.ts --action reveal --epoch {order.order.epoch} --maker X</code>
                          </div>
                          <div className="text-orange-400">
                            Or manually add salt to browser localStorage to reveal via UI.
                          </div>
                        </div>
                      )}
                    </div>
                  ))
              ) : (
                <p className="text-xs text-base-content/60">No orders found. Connect your wallet to see your orders.</p>
              )}
            </div>
          </div>
        </div>

        <div className="bg-base-200 rounded-2xl p-6">
          <h3 className="font-semibold mb-4">Testing Flow Guide</h3>
          <div className="space-y-4 text-sm">
            <div className="flex gap-4 items-start">
              <div className="bg-green-600 text-white rounded-full w-8 h-8 flex items-center justify-center flex-shrink-0 font-bold">1</div>
              <div>
                <div className="font-semibold">Commit Phase (Green)</div>
                <div className="text-base-content/60">Commit orders using the form above. Orders are hashed and hidden.</div>
              </div>
            </div>
            <div className="flex gap-4 items-start">
              <div className="bg-yellow-600 text-white rounded-full w-8 h-8 flex items-center justify-center flex-shrink-0 font-bold">2</div>
              <div>
                <div className="font-semibold">Reveal Phase (Yellow)</div>
                <div className="text-base-content/60">Mine 21 blocks to enter Reveal. Reveal your orders to be included in settlement.</div>
              </div>
            </div>
            <div className="flex gap-4 items-start">
              <div className="bg-orange-500 text-white rounded-full w-8 h-8 flex items-center justify-center flex-shrink-0 font-bold">3</div>
              <div>
                <div className="font-semibold">Published Phase (Orange)</div>
                <div className="text-base-content/60">Mine 9 more blocks. Run batcher to compute settlement:</div>
                <code className="block mt-1 bg-base-300 p-2 rounded text-xs">cd packages/nextjs && yarn exec tsx scripts/batcher.ts --epoch {currentEpoch?.toString()}</code>
              </div>
            </div>
            <div className="flex gap-4 items-start">
              <div className="bg-blue-600 text-white rounded-full w-8 h-8 flex items-center justify-center flex-shrink-0 font-bold">4</div>
              <div>
                <div className="font-semibold">Challenge Phase (Blue)</div>
                <div className="text-base-content/60">After publishing, wait 24 blocks for challenge window. Anyone can dispute during this time.</div>
              </div>
            </div>
            <div className="flex gap-4 items-start">
              <div className="bg-gray-600 text-white rounded-full w-8 h-8 flex items-center justify-center flex-shrink-0 font-bold">5</div>
              <div>
                <div className="font-semibold">Finalized (Gray)</div>
                <div className="text-base-content/60">After challenge window, click Finalize. Users can now claim their tokens!</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TestPanel;

