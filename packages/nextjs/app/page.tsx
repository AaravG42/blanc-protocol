"use client";

import Link from "next/link";
import type { NextPage } from "next";
import { useAccount } from "wagmi";
import { Address } from "@scaffold-ui/components";
import { useScaffoldReadContract, useScaffoldEventHistory, useScaffoldWriteContract } from "~~/hooks/scaffold-eth";
import { clearBlancStorage } from "~~/hooks/useNetworkAwareStorage";

const phaseNames = ["Commit", "Reveal", "Published", "Challenge", "Disputed", "RecomputeRequired", "Finalized"];

const Home: NextPage = () => {
  const { address: connectedAddress } = useAccount();

  const { data: currentEpoch } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "currentEpoch",
  });

  const { data: currentPhase } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "currentPhase",
    args: [currentEpoch ?? 1],
  });

  const { data: epochData } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "getEpochData",
    args: [currentEpoch ?? 1],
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
    filters: { epochId: currentEpoch ?? 1 },
  });

  const { data: revealEvents } = useScaffoldEventHistory({
    contractName: "BLANCCore",
    eventName: "OrderRevealed",
    fromBlock: epochStartBlock ? BigInt(epochStartBlock) - 2n : undefined,
    filters: { epochId: currentEpoch ?? 1 },
  });

  const { data: oraclePrice } = useScaffoldReadContract({
    contractName: "OracleManager",
    functionName: "getEpochPrice",
    args: [currentEpoch ?? 1],
  });

  const { writeContractAsync: writeBLANCCore } = useScaffoldWriteContract({ contractName: "BLANCCore" });

  const handleResetEpoch = async () => {
    if (!confirm("Reset epoch start to current block? This will restart the current epoch in Commit phase and clear stored orders.")) {
      return;
    }
    try {
      const tx = await writeBLANCCore({
        functionName: "resetEpochStart",
      });
      await tx.wait();
      clearBlancStorage();
      alert("✅ Epoch reset successfully!");
    } catch (error: any) {
      console.error("Failed to reset epoch:", error);
      let errorMsg = "Failed to reset epoch.";
      if (error.message?.includes("Epoch already has settlement")) {
        errorMsg = "❌ Cannot reset: Epoch already has a settlement published. You must wait for next epoch or invalidate the settlement first.";
      } else if (error.message?.includes("Epoch already finalized")) {
        errorMsg = "❌ Cannot reset: Epoch is already finalized.";
      } else if (error.message?.includes("Not owner")) {
        errorMsg = "❌ Cannot reset: Only owner can reset epoch.";
      } else if (error.message) {
        errorMsg = `❌ Error: ${error.message}`;
      }
      alert(errorMsg);
    }
  };

  const handleFinalizeEpoch = async () => {
    if (!currentEpoch) return;
    if (!confirm(`Finalize epoch ${currentEpoch}? This will make the settlement final and allow claims.`)) {
      return;
    }
    try {
      await writeBLANCCore({
        functionName: "finalizeEpoch",
        args: [currentEpoch],
      });
    } catch (error) {
      console.error("Failed to finalize epoch:", error);
    }
  };

  return (
    <div className="flex flex-col items-center pt-10 px-4">
      <div className="max-w-4xl w-full">
        <div className="text-center mb-8">
          <h1 className="text-5xl font-black tracking-tight text-base-content mb-2">BLANC</h1>
          <p className="text-lg text-base-content/70">
            Blockchain-Linked Adversarial-Neutral Commitments
          </p>
        </div>

        {connectedAddress && (
          <div className="flex justify-center mb-8">
            <div className="bg-base-200 rounded-xl px-6 py-3">
              <span className="text-sm text-base-content/60 mr-2">Connected:</span>
              <Address address={connectedAddress} />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
          <div className="bg-base-200 rounded-2xl p-6 text-center">
            <div className="text-base-content/60 text-sm uppercase tracking-wide mb-1">Epoch</div>
            <div className="text-4xl font-bold text-primary">{currentEpoch?.toString() ?? "..."}</div>
          </div>

          <div className="bg-base-200 rounded-2xl p-6 text-center">
            <div className="text-base-content/60 text-sm uppercase tracking-wide mb-1">Phase</div>
            <div className="text-2xl font-bold">
              {currentPhase !== undefined ? (
                <span
                  className={
                    currentPhase === 0
                      ? "text-green-500"
                      : currentPhase === 1
                        ? "text-yellow-500"
                        : currentPhase === 3
                          ? "text-orange-500"
                          : currentPhase === 6
                            ? "text-blue-500"
                            : "text-base-content"
                  }
                >
                  {phaseNames[currentPhase]}
                </span>
              ) : (
                "..."
              )}
            </div>
          </div>

          <div className="bg-base-200 rounded-2xl p-6 text-center">
            <div className="text-base-content/60 text-sm uppercase tracking-wide mb-1">Oracle Price</div>
            <div className="text-2xl font-bold text-secondary">
              {oraclePrice ? (Number(oraclePrice) / 1e6).toFixed(6) : "No reports"}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
          <div className="bg-base-200 rounded-2xl p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-semibold">Epoch Status</h3>
              {currentPhase !== undefined && currentPhase !== 0 && epochData?.[0] === "0x0000000000000000000000000000000000000000000000000000000000000000" && (
                <button
                  onClick={handleResetEpoch}
                  className="btn btn-sm btn-warning"
                  title="Reset epoch start to current block (restarts in Commit phase)"
                >
                  Reset Epoch
                </button>
              )}
            </div>
            <div className="space-y-3">
              <div className="flex justify-between">
                <span className="text-base-content/60">Commits</span>
                <span className="font-mono font-bold">{commitEvents?.length ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-base-content/60">Reveals</span>
                <span className="font-mono font-bold">{revealEvents?.length ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-base-content/60">Commit End Block</span>
                <span className="font-mono">{commitEndBlock?.toString() ?? "..."}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-base-content/60">Reveal End Block</span>
                <span className="font-mono">{revealEndBlock?.toString() ?? "..."}</span>
              </div>
            </div>
          </div>

          <div className="bg-base-200 rounded-2xl p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-semibold">Settlement Data</h3>
              {currentPhase === 3 && epochData?.[0] !== "0x0000000000000000000000000000000000000000000000000000000000000000" && !epochData?.[5] && (
                <button
                  onClick={handleFinalizeEpoch}
                  className="btn btn-sm btn-success"
                  title="Finalize epoch after challenge window"
                >
                  Finalize
                </button>
              )}
            </div>
            <div className="space-y-3">
              <div className="flex justify-between">
                <span className="text-base-content/60">Clearing Price</span>
                <span className="font-mono">
                  {epochData?.[1] ? (Number(epochData[1]) / 1e6).toFixed(6) : "Not set"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-base-content/60">Merkle Root</span>
                <span className="font-mono text-xs">
                  {epochData?.[0] && epochData[0] !== "0x0000000000000000000000000000000000000000000000000000000000000000"
                    ? `${epochData[0].slice(0, 10)}...`
                    : "Not published"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-base-content/60">Finalized</span>
                <span className={epochData?.[5] ? "text-green-500 font-bold" : "text-base-content/40"}>
                  {epochData?.[5] ? "Yes" : "No"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-base-content/60">Disputes</span>
                <span className="font-mono">{epochData?.[4]?.toString() ?? "0"}</span>
              </div>
              {epochData?.[2] && epochData[0] !== "0x0000000000000000000000000000000000000000000000000000000000000000" && (
                <div className="flex justify-between">
                  <span className="text-base-content/60">Published Block</span>
                  <span className="font-mono text-xs">{epochData[2]?.toString()}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        <Link
          href="/test-panel"
          className="block bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white rounded-2xl p-6 mb-8 text-center transition-all shadow-lg hover:shadow-xl"
        >
          <div className="text-3xl mb-2">🧪</div>
          <div className="text-xl font-bold">Test Control Panel</div>
          <div className="text-sm opacity-80 mt-1">Step through phases, commit orders, mine blocks, and test the full flow</div>
        </Link>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          <Link
            href="/commit"
            className="bg-green-600 hover:bg-green-700 text-white rounded-xl p-4 text-center transition-colors"
          >
            <div className="text-2xl mb-1">📝</div>
            <div className="font-semibold">Commit</div>
          </Link>

          <Link
            href="/reveal"
            className="bg-yellow-600 hover:bg-yellow-700 text-white rounded-xl p-4 text-center transition-colors"
          >
            <div className="text-2xl mb-1">🔓</div>
            <div className="font-semibold">Reveal</div>
          </Link>

          <Link
            href="/settlement"
            className="bg-blue-600 hover:bg-blue-700 text-white rounded-xl p-4 text-center transition-colors"
          >
            <div className="text-2xl mb-1">📊</div>
            <div className="font-semibold">Settlement</div>
          </Link>

          <Link
            href="/claim"
            className="bg-purple-600 hover:bg-purple-700 text-white rounded-xl p-4 text-center transition-colors"
          >
            <div className="text-2xl mb-1">💰</div>
            <div className="font-semibold">Claim</div>
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Link
            href="/dispute"
            className="bg-red-900/40 hover:bg-red-900/60 rounded-xl p-4 text-center transition-colors border border-red-500/30"
          >
            <div className="text-2xl mb-1">⚠️</div>
            <div className="font-semibold">Dispute</div>
            <div className="text-sm text-base-content/60">Challenge settlements</div>
          </Link>

          <Link
            href="/governance"
            className="bg-base-300 hover:bg-base-200 rounded-xl p-4 text-center transition-colors border border-base-content/10"
          >
            <div className="text-2xl mb-1">🏛️</div>
            <div className="font-semibold">Governance</div>
            <div className="text-sm text-base-content/60">Build calldata for multisig</div>
          </Link>

          <Link
            href="/debug"
            className="bg-base-300 hover:bg-base-200 rounded-xl p-4 text-center transition-colors border border-base-content/10"
          >
            <div className="text-2xl mb-1">🔧</div>
            <div className="font-semibold">Debug</div>
            <div className="text-sm text-base-content/60">Interact with all contracts</div>
          </Link>
        </div>
      </div>
    </div>
  );
};

export default Home;
