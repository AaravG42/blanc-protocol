"use client";

import { useState, useEffect, useCallback } from "react";
import type { NextPage } from "next";
import { useAccount, useBlockNumber } from "wagmi";
import { Address } from "@scaffold-ui/components";
import { useScaffoldReadContract, useScaffoldWriteContract, useScaffoldEventHistory } from "~~/hooks/scaffold-eth";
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
}

interface ProofData {
  epochId: number;
  clearingPrice: string;
  merkleRoot: string;
  entropyBlock: string;
  allocations: Allocation[];
}

const phaseNames = ["Commit", "Reveal", "Published", "Challenge", "Disputed", "RecomputeRequired", "Finalized"];

const SettlementPage: NextPage = () => {
  const { address } = useAccount();
  const [selectedEpoch, setSelectedEpoch] = useState<number>(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allProofs, setAllProofs] = useNetworkAwareStorage<Record<number, ProofData>>(`blanc-settlement-proofs`, {});
  
  const proofData = allProofs[selectedEpoch] || null;
  const { data: block } = useBlockNumber({ watch: true });

  const { data: currentEpoch } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "currentEpoch",
  });

  const { data: currentPhase } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "currentPhase",
    args: [selectedEpoch],
  });

  const { data: epochData } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "getEpochData",
    args: [selectedEpoch],
  });

  const { data: challengeWindow } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "CHALLENGE_WINDOW_BLOCKS",
  });

  const { data: revealEvents } = useScaffoldEventHistory({
    contractName: "BLANCCore",
    eventName: "OrderRevealed",
    fromBlock: 0n,
    filters: { epochId: selectedEpoch },
  });

  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "BLANCCore" });

  useEffect(() => {
    if (currentEpoch) {
      setSelectedEpoch(Number(currentEpoch));
    }
  }, [currentEpoch]);

  const loadProofs = useCallback(async () => {
    setLoading(true);
    setError(null);

    if (allProofs[selectedEpoch]) {
      setLoading(false);
      return;
    }

    try {
      const response = await fetch(`/api/proofs/${selectedEpoch}`);
      if (response.ok) {
        const data = await response.json();
        setAllProofs({ ...allProofs, [selectedEpoch]: data });
        setLoading(false);
        return;
      }
    } catch {
    }

    setError("Proofs not available. Run batcher: cd packages/nextjs && yarn exec tsx scripts/batcher.ts --epoch " + selectedEpoch);
    setLoading(false);
  }, [selectedEpoch, allProofs, setAllProofs]);

  useEffect(() => {
    loadProofs();
  }, [selectedEpoch, loadProofs]);

  const userAllocation = proofData?.allocations.find(
    (a) => a.maker.toLowerCase() === address?.toLowerCase()
  );

  const downloadProof = (allocation: Allocation) => {
    const proofJson = JSON.stringify({
      epochId: proofData?.epochId,
      clearingPrice: proofData?.clearingPrice,
      merkleRoot: proofData?.merkleRoot,
      allocation,
    }, null, 2);

    const blob = new Blob([proofJson], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `proof-epoch-${selectedEpoch}-${allocation.maker.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFinalize = async () => {
    if (!canFinalize) return;
    try {
      await writeContractAsync({
        functionName: "finalizeEpoch",
        args: [selectedEpoch],
      });
    } catch (error) {
      console.error("Finalize failed:", error);
    }
  };

  const canFinalize = currentPhase === 3 && epochData && !epochData[5] && epochData[3] &&
    (typeof window !== "undefined" ? true : false);

  const totalVolumeDao = proofData?.allocations.filter(a => a.isBuy).reduce((sum, a) => sum + Number(a.filledAmount), 0) ?? 0;
  const totalVolumeUsdc = proofData?.allocations.filter(a => !a.isBuy).reduce((sum, a) => sum + Number(a.filledAmount), 0) ?? 0;

  return (
    <div className="flex flex-col items-center pt-10 px-4">
      <div className="max-w-5xl w-full">
        <h1 className="text-4xl font-bold text-center mb-2">Settlement</h1>
        <p className="text-center text-base-content/60 mb-8">
          View settlement data and download Merkle proofs
        </p>

        <div className="bg-base-200 rounded-2xl p-6 mb-8">
          <div className="flex gap-4 items-end mb-6">
            <div className="flex-1">
              <label className="block text-sm font-medium mb-2">Epoch</label>
              <input
                type="number"
                value={selectedEpoch}
                onChange={(e) => setSelectedEpoch(parseInt(e.target.value) || 1)}
                min={1}
                className="input input-bordered w-full"
              />
            </div>
            <div className="bg-base-300 rounded-xl px-4 py-3">
              <div className="text-xs text-base-content/60">Phase</div>
              <div className={`font-bold ${currentPhase === 6 ? "text-green-500" : currentPhase === 3 ? "text-blue-500" : ""}`}>
                {phaseNames[currentPhase ?? 0]}
              </div>
            </div>
            <button className="btn btn-primary" onClick={loadProofs} disabled={loading}>
              {loading ? "Loading..." : "Refresh"}
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            <div className="bg-base-300 rounded-xl p-4">
              <div className="text-sm text-base-content/60">Clearing Price</div>
              <div className="text-xl font-bold font-mono">
                {epochData?.[1] ? (Number(epochData[1]) / 1e6).toFixed(4) : "—"}
              </div>
            </div>
            <div className="bg-base-300 rounded-xl p-4">
              <div className="text-sm text-base-content/60">Reveals</div>
              <div className="text-xl font-bold">{revealEvents?.length ?? 0}</div>
            </div>
            <div className="bg-base-300 rounded-xl p-4">
              <div className="text-sm text-base-content/60">Disputes</div>
              <div className="text-xl font-bold">{epochData?.[4]?.toString() ?? "0"}</div>
            </div>
            <div className="bg-base-300 rounded-xl p-4">
              <div className="text-sm text-base-content/60">Challenge Window</div>
              <div className="text-xl font-bold">{challengeWindow?.toString() ?? "24"} blocks</div>
            </div>
            <div className="bg-base-300 rounded-xl p-4">
              <div className="text-sm text-base-content/60">Finalized</div>
              <div className={`text-xl font-bold ${epochData?.[5] ? "text-green-500" : "text-yellow-500"}`}>
                {epochData?.[5] ? "Yes" : "No"}
              </div>
            </div>
          </div>

          {currentPhase === 3 && epochData && epochData[3] && !epochData[5] && (
            <div className="mt-4">
              {block.number >= Number(epochData[3]) + Number(challengeWindow || 24n) ? (
                <button className="btn btn-success w-full" onClick={handleFinalize}>
                  Finalize Epoch (Challenge Window Passed - Click to Finalize)
                </button>
              ) : (
                <div className="alert alert-info">
                  <span>
                    Challenge window in progress. 
                    {Number(epochData[3]) + Number(challengeWindow || 24n) - block.number} blocks remaining until finalization is allowed.
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {error && (
          <div className="alert alert-warning mb-8">
            <span>{error}</span>
          </div>
        )}

        {proofData && (
          <>
            <div className="bg-base-200 rounded-2xl p-6 mb-8">
              <h3 className="text-lg font-semibold mb-4">Settlement Summary</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="bg-base-300 rounded-xl p-4">
                  <div className="text-sm text-base-content/60">Total Allocations</div>
                  <div className="text-2xl font-bold">{proofData.allocations.length}</div>
                </div>
                <div className="bg-base-300 rounded-xl p-4">
                  <div className="text-sm text-base-content/60">Clearing Price</div>
                  <div className="text-2xl font-bold font-mono">
                    {(Number(proofData.clearingPrice) / 1e6).toFixed(4)}
                  </div>
                </div>
                <div className="bg-base-300 rounded-xl p-4">
                  <div className="text-sm text-base-content/60">Volume</div>
                  <div className="text-lg font-bold font-mono">
                    {(totalVolumeDao / 1e18).toFixed(2)} DAO
                  </div>
                  <div className="text-sm font-mono text-base-content/60">
                    ≈ {(totalVolumeUsdc / 1e6).toFixed(2)} USDC
                  </div>
                </div>
                <div className="bg-base-300 rounded-xl p-4">
                  <div className="text-sm text-base-content/60">Entropy Block</div>
                  <div className="text-2xl font-bold font-mono">{proofData.entropyBlock}</div>
                </div>
              </div>
            </div>

            {userAllocation && (
              <div className="bg-green-900/20 border border-green-500/30 rounded-2xl p-6 mb-8">
                <h3 className="text-lg font-semibold mb-4 text-green-400">Your Allocation</h3>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-4">
                  <div>
                    <div className="text-sm text-base-content/60">Side</div>
                    <div className={`text-xl font-bold ${userAllocation.isBuy ? "text-green-500" : "text-red-500"}`}>
                      {userAllocation.isBuy ? "BUY" : "SELL"}
                    </div>
                  </div>
                  <div>
                    <div className="text-sm text-base-content/60">Filled Amount</div>
                    <div className="text-xl font-bold font-mono">
                      {userAllocation.isBuy
                        ? (Number(userAllocation.filledAmount) / 1e18).toFixed(4) + " DAO"
                        : (Number(userAllocation.filledAmount) / 1e6).toFixed(2) + " USDC"}
                    </div>
                  </div>
                  <div>
                    <div className="text-sm text-base-content/60">Leaf Hash</div>
                    <div className="text-sm font-mono truncate">{userAllocation.leaf.slice(0, 18)}...</div>
                  </div>
                </div>
                <button className="btn btn-success w-full" onClick={() => downloadProof(userAllocation)}>
                  Download Your Proof JSON
                </button>
              </div>
            )}

            <div className="bg-base-200 rounded-2xl p-6">
              <h3 className="text-lg font-semibold mb-4">All Allocations</h3>
              <div className="overflow-x-auto">
                <table className="table w-full">
                  <thead>
                    <tr>
                      <th>Maker</th>
                      <th>Side</th>
                      <th>Filled Amount</th>
                      <th>Price</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {proofData.allocations.map((alloc, i) => (
                      <tr key={i} className={alloc.maker.toLowerCase() === address?.toLowerCase() ? "bg-green-900/20" : ""}>
                        <td><Address address={alloc.maker as `0x${string}`} /></td>
                        <td>
                          <span className={`font-semibold ${alloc.isBuy ? "text-green-500" : "text-red-500"}`}>
                            {alloc.isBuy ? "BUY" : "SELL"}
                          </span>
                        </td>
                        <td className="font-mono">
                          {alloc.isBuy
                            ? (Number(alloc.filledAmount) / 1e18).toFixed(4) + " DAO"
                            : (Number(alloc.filledAmount) / 1e6).toFixed(2) + " USDC"}
                        </td>
                        <td className="font-mono">{(Number(alloc.clearingPrice) / 1e6).toFixed(4)}</td>
                        <td>
                          <button className="btn btn-xs btn-outline" onClick={() => downloadProof(alloc)}>
                            Download
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        <div className="bg-base-200 rounded-2xl p-6 mt-8">
          <h3 className="text-lg font-semibold mb-4">Merkle Root</h3>
          <div className="bg-base-300 rounded-xl p-4 font-mono text-sm break-all">
            {proofData?.merkleRoot || epochData?.[0] || "No settlement published"}
          </div>
        </div>
      </div>
    </div>
  );
};

export default SettlementPage;


