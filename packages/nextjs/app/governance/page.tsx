"use client";

import { useState } from "react";
import type { NextPage } from "next";
import { encodeFunctionData, keccak256, encodePacked, toHex } from "viem";
import { useScaffoldReadContract } from "~~/hooks/scaffold-eth";
import { useDeployedContractInfo } from "~~/hooks/scaffold-eth";

const GovernancePage: NextPage = () => {
  const [action, setAction] = useState<"commit" | "reveal" | "finalize">("commit");
  const [epochId, setEpochId] = useState<number>(1);
  const [side, setSide] = useState<"BUY" | "SELL">("SELL");
  const [amount, setAmount] = useState("");
  const [priceLimit, setPriceLimit] = useState("");
  const [generatedCalldata, setGeneratedCalldata] = useState("");
  const [generatedSalt, setGeneratedSalt] = useState("");
  const [copied, setCopied] = useState(false);

  const { data: currentEpoch } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "currentEpoch",
  });

  const { data: blancCoreInfo } = useDeployedContractInfo({ contractName: "BLANCCore" });
  const { data: daoTokenInfo } = useDeployedContractInfo({ contractName: "DAOToken" });
  const { data: usdcInfo } = useDeployedContractInfo({ contractName: "USDCMock" });

  const generateSalt = (): `0x${string}` => {
    const randomBytes = new Uint8Array(32);
    crypto.getRandomValues(randomBytes);
    return toHex(randomBytes) as `0x${string}`;
  };

  const generateCalldata = () => {
    if (!blancCoreInfo || !daoTokenInfo || !usdcInfo) return;

    const abi = blancCoreInfo.abi;

    if (action === "commit") {
      const isBuy = side === "BUY";
      const tokenIn = isBuy ? usdcInfo.address : daoTokenInfo.address;
      const tokenOut = isBuy ? daoTokenInfo.address : usdcInfo.address;
      
      const orderAmount = BigInt(Math.floor(parseFloat(amount || "0") * (isBuy ? 1e6 : 1e18)));
      const orderPriceLimit = BigInt(Math.floor(parseFloat(priceLimit || "0") * 1e6));
      const nonce = BigInt(Date.now());
      const salt = generateSalt();

      const makerPlaceholder = "0x0000000000000000000000000000000000000000" as `0x${string}`;
      
      const commitHash = keccak256(
        encodePacked(
          ["address", "bool", "address", "address", "uint256", "uint256", "uint256", "uint256", "bytes32"],
          [makerPlaceholder, isBuy, tokenIn, tokenOut, orderAmount, orderPriceLimit, nonce, BigInt(epochId), salt]
        )
      );

      const calldata = encodeFunctionData({
        abi,
        functionName: "commitOrder",
        args: [epochId, commitHash],
      });

      setGeneratedCalldata(calldata);
      setGeneratedSalt(salt);

      const orderDetails = {
        maker: "MULTISIG_ADDRESS",
        isBuy,
        tokenIn,
        tokenOut,
        amount: orderAmount.toString(),
        priceLimit: orderPriceLimit.toString(),
        nonce: nonce.toString(),
        epoch: epochId.toString(),
        salt,
        commitHash,
      };

      localStorage.setItem(`governance-order-${epochId}`, JSON.stringify(orderDetails));
    } else if (action === "reveal") {
      const stored = localStorage.getItem(`governance-order-${epochId}`);
      if (!stored) {
        alert("No stored order found for this epoch. Commit first.");
        return;
      }

      const orderDetails = JSON.parse(stored);

      const calldata = encodeFunctionData({
        abi,
        functionName: "revealOrder",
        args: [
          epochId,
          {
            maker: "0x0000000000000000000000000000000000000000" as `0x${string}`,
            isBuy: orderDetails.isBuy,
            tokenIn: orderDetails.tokenIn as `0x${string}`,
            tokenOut: orderDetails.tokenOut as `0x${string}`,
            amount: BigInt(orderDetails.amount),
            priceLimit: BigInt(orderDetails.priceLimit),
            nonce: BigInt(orderDetails.nonce),
            epoch: BigInt(orderDetails.epoch),
          },
          orderDetails.salt as `0x${string}`,
        ],
      });

      setGeneratedCalldata(calldata);
      setGeneratedSalt(orderDetails.salt);
    } else if (action === "finalize") {
      const calldata = encodeFunctionData({
        abi,
        functionName: "finalizeEpoch",
        args: [epochId],
      });

      setGeneratedCalldata(calldata);
      setGeneratedSalt("");
    }
  };

  const copyToClipboard = async () => {
    await navigator.clipboard.writeText(generatedCalldata);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex flex-col items-center pt-10 px-4">
      <div className="max-w-2xl w-full">
        <h1 className="text-4xl font-bold text-center mb-2">Governance</h1>
        <p className="text-center text-base-content/60 mb-8">
          Build calldata for multisig transactions
        </p>

        <div className="bg-base-200 rounded-2xl p-6 mb-8">
          <div className="mb-6">
            <label className="block text-sm font-medium mb-2">Contract Address</label>
            <div className="bg-base-300 rounded-xl p-3 font-mono text-sm break-all">
              {blancCoreInfo?.address ?? "Loading..."}
            </div>
          </div>

          <div className="mb-6">
            <label className="block text-sm font-medium mb-2">Action</label>
            <div className="flex gap-2">
              <button
                className={`flex-1 py-3 rounded-xl font-semibold transition-colors ${
                  action === "commit" ? "bg-green-600 text-white" : "bg-base-300"
                }`}
                onClick={() => setAction("commit")}
              >
                Commit
              </button>
              <button
                className={`flex-1 py-3 rounded-xl font-semibold transition-colors ${
                  action === "reveal" ? "bg-yellow-600 text-white" : "bg-base-300"
                }`}
                onClick={() => setAction("reveal")}
              >
                Reveal
              </button>
              <button
                className={`flex-1 py-3 rounded-xl font-semibold transition-colors ${
                  action === "finalize" ? "bg-blue-600 text-white" : "bg-base-300"
                }`}
                onClick={() => setAction("finalize")}
              >
                Finalize
              </button>
            </div>
          </div>

          <div className="mb-6">
            <label className="block text-sm font-medium mb-2">Epoch ID</label>
            <input
              type="number"
              value={epochId}
              onChange={(e) => setEpochId(parseInt(e.target.value) || 1)}
              min={1}
              className="input input-bordered w-full"
            />
            <div className="text-sm text-base-content/60 mt-1">
              Current epoch: {currentEpoch?.toString() ?? "..."}
            </div>
          </div>

          {action === "commit" && (
            <>
              <div className="mb-6">
                <label className="block text-sm font-medium mb-2">Side</label>
                <div className="flex gap-4">
                  <button
                    className={`flex-1 py-3 rounded-xl font-semibold transition-colors ${
                      side === "BUY" ? "bg-green-600 text-white" : "bg-base-300"
                    }`}
                    onClick={() => setSide("BUY")}
                  >
                    BUY DAO
                  </button>
                  <button
                    className={`flex-1 py-3 rounded-xl font-semibold transition-colors ${
                      side === "SELL" ? "bg-red-600 text-white" : "bg-base-300"
                    }`}
                    onClick={() => setSide("SELL")}
                  >
                    SELL DAO
                  </button>
                </div>
              </div>

              <div className="mb-6">
                <label className="block text-sm font-medium mb-2">
                  Amount ({side === "BUY" ? "USDC" : "DAO"})
                </label>
                <input
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.0"
                  className="input input-bordered w-full"
                />
              </div>

              <div className="mb-6">
                <label className="block text-sm font-medium mb-2">
                  Price Limit (USDC per DAO)
                </label>
                <input
                  type="number"
                  value={priceLimit}
                  onChange={(e) => setPriceLimit(e.target.value)}
                  placeholder="1.0"
                  className="input input-bordered w-full"
                />
              </div>
            </>
          )}

          <button className="btn btn-primary w-full" onClick={generateCalldata}>
            Generate Calldata
          </button>
        </div>

        {generatedCalldata && (
          <div className="bg-base-200 rounded-2xl p-6">
            <h3 className="text-lg font-semibold mb-4">Generated Calldata</h3>

            {generatedSalt && (
              <div className="mb-4">
                <label className="block text-sm font-medium mb-2">Salt (save this for reveal!)</label>
                <div className="bg-yellow-900/20 border border-yellow-500/30 rounded-xl p-3 font-mono text-sm break-all">
                  {generatedSalt}
                </div>
              </div>
            )}

            <div className="mb-4">
              <label className="block text-sm font-medium mb-2">Calldata</label>
              <div className="bg-base-300 rounded-xl p-3 font-mono text-xs break-all max-h-40 overflow-y-auto">
                {generatedCalldata}
              </div>
            </div>

            <button
              className={`btn w-full ${copied ? "btn-success" : "btn-secondary"}`}
              onClick={copyToClipboard}
            >
              {copied ? "Copied!" : "Copy Calldata"}
            </button>

            <div className="mt-4 p-4 bg-base-300 rounded-xl">
              <h4 className="font-semibold mb-2">Multisig Instructions</h4>
              <ol className="list-decimal list-inside space-y-1 text-sm text-base-content/80">
                <li>Copy the calldata above</li>
                <li>Go to your multisig wallet (Gnosis Safe, etc.)</li>
                <li>Create a new transaction to: {blancCoreInfo?.address?.slice(0, 10)}...</li>
                <li>Paste the calldata in the Data field</li>
                <li>Set value to 0 ETH</li>
                <li>Submit and get required signatures</li>
              </ol>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default GovernancePage;


