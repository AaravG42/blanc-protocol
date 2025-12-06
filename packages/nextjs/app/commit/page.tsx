"use client";

import { useState } from "react";
import type { NextPage } from "next";
import { useAccount } from "wagmi";
import { keccak256, encodePacked, toHex } from "viem";
import { useScaffoldReadContract, useScaffoldWriteContract } from "~~/hooks/scaffold-eth";
import { useDeployedContractInfo } from "~~/hooks/scaffold-eth";
import { useBlancOrders } from "~~/hooks/useBlancOrders";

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

const CommitPage: NextPage = () => {
  const { address } = useAccount();

  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [amount, setAmount] = useState("");
  const [priceLimit, setPriceLimit] = useState("");
  const { orders, setStoredOrders } = useBlancOrders();

  const { data: currentEpoch } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "currentEpoch",
  });

  const { data: currentPhase } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "currentPhase",
    args: [currentEpoch ?? 1],
  });

  const { data: daoTokenInfo } = useDeployedContractInfo({ contractName: "DAOToken" });
  const { data: usdcInfo } = useDeployedContractInfo({ contractName: "USDCMock" });

  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "BLANCCore" });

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

    const isBuy = side === "BUY";
    const tokenIn = isBuy ? (usdcInfo.address as `0x${string}`) : (daoTokenInfo.address as `0x${string}`);
    const tokenOut = isBuy ? (daoTokenInfo.address as `0x${string}`) : (usdcInfo.address as `0x${string}`);

    const orderAmount = BigInt(Math.floor(parseFloat(amount) * (isBuy ? 1e6 : 1e18)));
    const orderPriceLimit = BigInt(Math.floor(parseFloat(priceLimit) * 1e6));
    const nonce = BigInt(Date.now());
    const epoch = BigInt(currentEpoch);

    const salt = generateSalt();
    const commitHash = hashOrder(
      address as `0x${string}`,
      isBuy,
      tokenIn,
      tokenOut,
      orderAmount,
      orderPriceLimit,
      nonce,
      epoch,
      salt
    );

    try {
      await writeContractAsync({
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

      setAmount("");
      setPriceLimit("");
    } catch (error) {
      console.error("Commit failed:", error);
    }
  };

  const isCommitPhase = currentPhase === 0;

  return (
    <div className="flex flex-col items-center pt-10 px-4">
      <div className="max-w-2xl w-full">
        <h1 className="text-4xl font-bold text-center mb-2">Commit Order</h1>
        <p className="text-center text-base-content/60 mb-8">
          Submit a hidden order commitment for epoch {currentEpoch?.toString() ?? "..."}
        </p>

        {!isCommitPhase && (
          <div className="alert alert-warning mb-6">
            <span>Not in commit phase. Current phase: {currentPhase}</span>
          </div>
        )}

        <div className="bg-base-200 rounded-2xl p-6 mb-8">
          <div className="mb-6">
            <label className="block text-sm font-medium mb-2">Side</label>
            <div className="flex gap-4">
              <button
                className={`flex-1 py-3 rounded-xl font-semibold transition-colors ${
                  side === "BUY" ? "bg-green-600 text-white" : "bg-base-300 text-base-content"
                }`}
                onClick={() => setSide("BUY")}
              >
                BUY DAO
              </button>
              <button
                className={`flex-1 py-3 rounded-xl font-semibold transition-colors ${
                  side === "SELL" ? "bg-red-600 text-white" : "bg-base-300 text-base-content"
                }`}
                onClick={() => setSide("SELL")}
              >
                SELL DAO
              </button>
            </div>
          </div>

          <div className="mb-6">
            <label className="block text-sm font-medium mb-2">
              Amount ({side === "BUY" ? "USDC to spend" : "DAO to sell"})
            </label>
            <input
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.0"
              className="input input-bordered w-full text-lg"
            />
          </div>

          <div className="mb-6">
            <label className="block text-sm font-medium mb-2">
              Price Limit ({side === "BUY" ? "Max price" : "Min price"}) - USDC per DAO
            </label>
            <input
              type="number"
              value={priceLimit}
              onChange={(e) => setPriceLimit(e.target.value)}
              placeholder="1.0"
              className="input input-bordered w-full text-lg"
            />
          </div>

          <button
            className="btn btn-primary w-full text-lg"
            onClick={handleCommit}
            disabled={!isCommitPhase || !amount || !priceLimit || !address}
          >
            Commit Order
          </button>
        </div>

        {orders.filter((o) => !o.revealed && o.order.maker.toLowerCase() === address?.toLowerCase()).length > 0 && (
          <div className="bg-base-200 rounded-2xl p-6">
            <h3 className="text-lg font-semibold mb-4">Your Pending Orders</h3>
            <div className="space-y-3">
              {orders
                .filter((o) => !o.revealed && o.order.maker.toLowerCase() === address?.toLowerCase())
                .map((order, i) => (
                  <div key={i} className="bg-base-300 rounded-xl p-4">
                    <div className="flex justify-between items-center">
                      <div>
                        <span
                          className={`font-semibold ${order.order.isBuy ? "text-green-500" : "text-red-500"}`}
                        >
                          {order.order.isBuy ? "BUY" : "SELL"}
                        </span>
                        <span className="ml-2 text-base-content/60">Epoch {order.order.epoch}</span>
                      </div>
                      <div className="text-right">
                        <div className="font-mono">
                          {order.order.isBuy
                            ? (Number(order.order.amount) / 1e6).toFixed(2) + " USDC"
                            : (Number(order.order.amount) / 1e18).toFixed(4) + " DAO"}
                        </div>
                        <div className="text-sm text-base-content/60">
                          @ {(Number(order.order.priceLimit) / 1e6).toFixed(6)}
                        </div>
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

export default CommitPage;


