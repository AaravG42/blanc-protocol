"use client";

import { useState, useEffect } from "react";
import type { NextPage } from "next";
import { useAccount } from "wagmi";
import { useScaffoldReadContract, useScaffoldWriteContract } from "~~/hooks/scaffold-eth";
import { useBlancOrders } from "~~/hooks/useBlancOrders";
import { usePublicClient } from "wagmi";
import deployedContracts from "~~/contracts/deployedContracts";
import { useTargetNetwork } from "~~/hooks/scaffold-eth/useTargetNetwork";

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

const RevealPage: NextPage = () => {
  const { address } = useAccount();
  const { orders, setStoredOrders } = useBlancOrders();
  const [revealing, setRevealing] = useState<number | null>(null);
  const [commitIndices, setCommitIndices] = useState<Map<string, number>>(new Map());

  const { data: currentEpoch } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "currentEpoch",
  });

  const { data: currentPhase } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "currentPhase",
    args: [currentEpoch ?? 1],
  });

  const { data: commitCount } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "getCommitCount",
    args: [currentEpoch ?? 1, address ?? "0x"],
  });

  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "BLANCCore" });
  const publicClient = usePublicClient();
  const { targetNetwork } = useTargetNetwork();

  useEffect(() => {
    const fetchCommitIndices = async () => {
      if (!address || !currentEpoch || !commitCount || !publicClient || !targetNetwork?.id) return;
      
      const blancAddress = deployedContracts[targetNetwork.id]?.BLANCCore?.address;
      if (!blancAddress) return;

      const blancAbi = deployedContracts[targetNetwork.id]?.BLANCCore?.abi;
      if (!blancAbi) return;

      const indices = new Map<string, number>();
      
      for (let i = 0; i < Number(commitCount); i++) {
        try {
          const commitHash = await publicClient.readContract({
            address: blancAddress,
            abi: blancAbi,
            functionName: "commits",
            args: [currentEpoch, address, BigInt(i)],
          }) as string;
          
          indices.set(commitHash, i);
        } catch (error) {
          console.error(`Error fetching commit at index ${i}:`, error);
        }
      }
      
      setCommitIndices(indices);
    };

    fetchCommitIndices();
  }, [address, currentEpoch, commitCount, publicClient, targetNetwork]);

  const handleReveal = async (index: number, commitIndex: number) => {
    const unrevealedOrders = orders.filter(
      (o) => !o.revealed && o.order.maker.toLowerCase() === address?.toLowerCase()
    );
    const order = unrevealedOrders[index];
    if (!order || order.revealed || !order.salt) return;

    setRevealing(index);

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

      await writeContractAsync({
        functionName: "revealOrder",
        args: [Number(order.order.epoch), orderTuple, order.salt as `0x${string}`, commitIndex],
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
    } finally {
      setRevealing(null);
    }
  };

  const isRevealPhase = currentPhase === 1;
  const unrevealed = orders.filter(
    (o) => !o.revealed && o.order.maker.toLowerCase() === address?.toLowerCase() && o.salt
  );
  const revealed = orders.filter(
    (o) => o.revealed && o.order.maker.toLowerCase() === address?.toLowerCase()
  );

  return (
    <div className="flex flex-col items-center pt-10 px-4">
      <div className="max-w-2xl w-full">
        <h1 className="text-4xl font-bold text-center mb-2">Reveal Orders</h1>
        <p className="text-center text-base-content/60 mb-8">
          Reveal your committed orders for epoch {currentEpoch?.toString() ?? "..."}
        </p>

        {!isRevealPhase && (
          <div className="alert alert-warning mb-6">
            <span>Not in reveal phase. Current phase: {currentPhase}</span>
          </div>
        )}

        <div className="bg-base-200 rounded-2xl p-6 mb-8">
          <h3 className="text-lg font-semibold mb-4">Pending Reveals ({unrevealed.length})</h3>

          {unrevealed.length === 0 ? (
            <p className="text-base-content/60 text-center py-8">No orders pending reveal</p>
          ) : (
            <div className="space-y-4">
              {unrevealed.map((order, i) => {
                return (
                  <div key={i} className="bg-base-300 rounded-xl p-4">
                    <div className="flex justify-between items-start mb-3">
                      <div>
                        <span
                          className={`text-lg font-semibold ${
                            order.order.isBuy ? "text-green-500" : "text-red-500"
                          }`}
                        >
                          {order.order.isBuy ? "BUY" : "SELL"}
                        </span>
                        <span className="ml-2 text-base-content/60">Epoch {order.order.epoch}</span>
                      </div>
                      <button
                        className={`btn btn-sm ${revealing === i ? "loading" : "btn-primary"}`}
                        onClick={() => {
                          const commitIdx = commitIndices.get(order.commitHash);
                          if (commitIdx !== undefined) {
                            handleReveal(i, commitIdx);
                          }
                        }}
                        disabled={!isRevealPhase || revealing !== null || !order.salt || commitIndices.get(order.commitHash) === undefined}
                      >
                        {revealing === i ? "Revealing..." : "Reveal"}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <div className="text-base-content/60">Amount</div>
                        <div className="font-mono">
                          {order.order.isBuy
                            ? (Number(order.order.amount) / 1e6).toFixed(2) + " USDC"
                            : (Number(order.order.amount) / 1e18).toFixed(4) + " DAO"}
                        </div>
                      </div>
                      <div>
                        <div className="text-base-content/60">Price Limit</div>
                        <div className="font-mono">
                          {(Number(order.order.priceLimit) / 1e6).toFixed(6)} USDC/DAO
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 pt-3 border-t border-base-content/10">
                      <div className="text-xs text-base-content/40 font-mono break-all">
                        Commit: {order.commitHash}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {revealed.length > 0 && (
          <div className="bg-base-200 rounded-2xl p-6">
            <h3 className="text-lg font-semibold mb-4">Revealed Orders ({revealed.length})</h3>
            <div className="space-y-3">
              {revealed.map((order, i) => (
                <div key={i} className="bg-base-300/50 rounded-xl p-4 opacity-75">
                  <div className="flex justify-between items-center">
                    <div>
                      <span
                        className={`font-semibold ${order.order.isBuy ? "text-green-500" : "text-red-500"}`}
                      >
                        {order.order.isBuy ? "BUY" : "SELL"}
                      </span>
                      <span className="ml-2 text-base-content/60">Epoch {order.order.epoch}</span>
                      <span className="ml-2 text-green-500">✓ Revealed</span>
                    </div>
                    <div className="text-right font-mono">
                      {order.order.isBuy
                        ? (Number(order.order.amount) / 1e6).toFixed(2) + " USDC"
                        : (Number(order.order.amount) / 1e18).toFixed(4) + " DAO"}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default RevealPage;


