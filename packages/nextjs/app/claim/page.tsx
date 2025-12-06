"use client";

import { useState, useEffect, useCallback } from "react";
import type { NextPage } from "next";
import { useAccount } from "wagmi";
import { useScaffoldReadContract, useScaffoldWriteContract } from "~~/hooks/scaffold-eth";
import { useDeployedContractInfo } from "~~/hooks/scaffold-eth";
import { useNetworkAwareStorage } from "~~/hooks/useNetworkAwareStorage";

interface Allocation {
  maker: string;
  isBuy: boolean;
  tokenIn: string;
  tokenOut: string;
  filledAmount: string;
  clearingPrice: string;
  leaf: string;
  proof: string[];
  orderIndex?: number;
}

interface ProofData {
  epochId: number;
  clearingPrice: string;
  merkleRoot: string;
  allocations: Allocation[];
}

const ClaimPage: NextPage = () => {
  const { address } = useAccount();
  const [epochId, setEpochId] = useState<number>(1);
  const [proofJson, setProofJson] = useState("");
  const [claiming, setClaiming] = useState(false);
  const [autoLoadedAllocation, setAutoLoadedAllocation] = useState<Allocation | null>(null);
  const [loadingProofs, setLoadingProofs] = useState(false);
  const [allProofs] = useNetworkAwareStorage<Record<number, ProofData>>(`blanc-settlement-proofs`, {});

  const { data: currentEpoch } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "currentEpoch",
  });

  const { data: epochData } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "getEpochData",
    args: [epochId],
  });

  const { data: claimed } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "claimed",
    args: [epochId, address, autoLoadedAllocation?.orderIndex ?? 0],
  });

  const { data: daoTokenInfo } = useDeployedContractInfo({ contractName: "DAOToken" });
  const { data: usdcInfo } = useDeployedContractInfo({ contractName: "USDCMock" });

  const { data: daoBalance } = useScaffoldReadContract({
    contractName: "DAOToken",
    functionName: "balanceOf",
    args: [address],
  });

  const { data: usdcBalance } = useScaffoldReadContract({
    contractName: "USDCMock",
    functionName: "balanceOf",
    args: [address],
  });

  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "BLANCCore" });

  const loadProofsForUser = useCallback(async () => {
    if (!address) return;
    setLoadingProofs(true);
    setAutoLoadedAllocation(null);

    try {
      const response = await fetch(`/api/proofs/${epochId}`);
      if (response.ok) {
        const data: ProofData = await response.json();
        const userAlloc = data.allocations.find(
          a => a.maker.toLowerCase() === address.toLowerCase()
        );
        if (userAlloc) {
          setAutoLoadedAllocation(userAlloc);
          setProofJson(JSON.stringify({ allocation: userAlloc }, null, 2));
        }
        setLoadingProofs(false);
        return;
      }
    } catch {}

    const storedProofData = allProofs[epochId];
    if (storedProofData) {
      const userAlloc = storedProofData.allocations.find(
        a => a.maker.toLowerCase() === address.toLowerCase()
      );
      if (userAlloc) {
        setAutoLoadedAllocation(userAlloc);
        setProofJson(JSON.stringify({ allocation: userAlloc }, null, 2));
      }
    }

    setLoadingProofs(false);
  }, [epochId, address, allProofs]);

  useEffect(() => {
    loadProofsForUser();
  }, [epochId, address, loadProofsForUser]);

  const handleClaim = async () => {
    if (!address) return;

    let allocation: Allocation | null = autoLoadedAllocation;

    if (!allocation && proofJson) {
      try {
        const data = JSON.parse(proofJson);
        allocation = data.allocation || data;
      } catch {
        console.error("Invalid proof JSON");
        return;
      }
    }

    if (!allocation) return;

    setClaiming(true);

    try {
      const tokenOut = allocation.isBuy
        ? (daoTokenInfo?.address as `0x${string}`)
        : (usdcInfo?.address as `0x${string}`);

      console.log("Claiming with params:", {
        epochId,
        tokenOut,
        filledAmount: allocation.filledAmount,
        isBuy: allocation.isBuy,
        proof: allocation.proof,
        tokenIn: allocation.tokenIn,
        address,
      });

      await writeContractAsync({
        functionName: "claim",
        args: [
          Number(epochId),
          tokenOut,
          BigInt(allocation.filledAmount),
          allocation.isBuy,
          allocation.proof as `0x${string}`[],
          BigInt(allocation.orderIndex ?? 0),
        ],
      });

      setProofJson("");
      setAutoLoadedAllocation(null);
    } catch (error) {
      console.error("Claim failed:", error);
    } finally {
      setClaiming(false);
    }
  };

  const isFinalized = epochData?.[5] === true;
  const hasClaimed = claimed === true;
  const hasAllocation = autoLoadedAllocation !== null || proofJson.length > 0;

  return (
    <div className="flex flex-col items-center pt-10 px-4">
      <div className="max-w-2xl w-full">
        <h1 className="text-4xl font-bold text-center mb-2">Claim Tokens</h1>
        <p className="text-center text-base-content/60 mb-8">
          Claim your filled tokens after epoch finalization
        </p>

        <div className="bg-base-200 rounded-2xl p-6 mb-8">
          <h3 className="text-lg font-semibold mb-4">Your Balances</h3>
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-base-300 rounded-xl p-4">
              <div className="text-sm text-base-content/60">DAO Token</div>
              <div className="text-2xl font-bold font-mono">
                {daoBalance ? (Number(daoBalance) / 1e18).toFixed(4) : "0"}
              </div>
            </div>
            <div className="bg-base-300 rounded-xl p-4">
              <div className="text-sm text-base-content/60">USDC</div>
              <div className="text-2xl font-bold font-mono">
                {usdcBalance ? (Number(usdcBalance) / 1e6).toFixed(2) : "0"}
              </div>
            </div>
          </div>
        </div>

        <div className="bg-base-200 rounded-2xl p-6 mb-8">
          <div className="flex gap-4 items-end mb-6">
            <div className="flex-1">
              <label className="block text-sm font-medium mb-2">Epoch ID</label>
              <input
                type="number"
                value={epochId}
                onChange={(e) => setEpochId(parseInt(e.target.value) || 1)}
                min={1}
                max={currentEpoch ? Number(currentEpoch) : 999}
                className="input input-bordered w-full"
              />
            </div>
            <button
              className="btn btn-secondary"
              onClick={loadProofsForUser}
              disabled={loadingProofs}
            >
              {loadingProofs ? "Loading..." : "Load Proof"}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-4 mb-6">
            <div className="bg-base-300 rounded-xl p-4">
              <div className="text-sm text-base-content/60">Status</div>
              <div className={`text-lg font-bold ${isFinalized ? "text-green-500" : "text-yellow-500"}`}>
                {isFinalized ? "Finalized" : "Not Finalized"}
              </div>
            </div>
            <div className="bg-base-300 rounded-xl p-4">
              <div className="text-sm text-base-content/60">Claimed</div>
              <div className={`text-lg font-bold ${hasClaimed ? "text-blue-500" : "text-base-content"}`}>
                {hasClaimed ? "Yes" : "No"}
              </div>
            </div>
          </div>

          {!isFinalized && (
            <div className="alert alert-warning mb-6">
              <span>Epoch not finalized yet. Wait for challenge window to pass.</span>
            </div>
          )}

          {hasClaimed && (
            <div className="alert alert-info mb-6">
              <span>You have already claimed for this epoch.</span>
            </div>
          )}

          {autoLoadedAllocation && (
            <div className="bg-green-900/20 border border-green-500/30 rounded-xl p-4 mb-6">
              <h4 className="font-semibold text-green-400 mb-2">Auto-loaded Your Allocation</h4>
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <span className="text-base-content/60">Side: </span>
                  <span className={autoLoadedAllocation.isBuy ? "text-green-500" : "text-red-500"}>
                    {autoLoadedAllocation.isBuy ? "BUY" : "SELL"}
                  </span>
                </div>
                <div>
                  <span className="text-base-content/60">Amount: </span>
                  <span className="font-mono">
                    {autoLoadedAllocation.isBuy
                      ? (Number(autoLoadedAllocation.filledAmount) / 1e18).toFixed(4) + " DAO"
                      : (Number(autoLoadedAllocation.filledAmount) / 1e6).toFixed(2) + " USDC"}
                  </span>
                </div>
              </div>
            </div>
          )}

          {!autoLoadedAllocation && (
            <div className="mb-6">
              <label className="block text-sm font-medium mb-2">Proof JSON (paste manually if not auto-loaded)</label>
              <textarea
                value={proofJson}
                onChange={(e) => setProofJson(e.target.value)}
                placeholder='{"allocation": {"maker": "0x...", "isBuy": false, "filledAmount": "...", "proof": [...]}}'
                className="textarea textarea-bordered w-full h-32 font-mono text-sm"
              />
            </div>
          )}

          <button
            className="btn btn-primary w-full text-lg"
            onClick={handleClaim}
            disabled={!isFinalized || hasClaimed || !hasAllocation || claiming}
          >
            {claiming ? "Claiming..." : hasClaimed ? "Already Claimed" : "Claim Tokens"}
          </button>
        </div>

        <div className="bg-base-200 rounded-2xl p-6">
          <h3 className="text-lg font-semibold mb-4">How It Works</h3>
          <ol className="list-decimal list-inside space-y-2 text-base-content/80">
            <li>Select the epoch you participated in</li>
            <li>Your proof will be auto-loaded if available</li>
            <li>Wait for epoch to be finalized (challenge window must pass)</li>
            <li>Click Claim to receive your tokens</li>
          </ol>
        </div>
      </div>
    </div>
  );
};

export default ClaimPage;


