"use client";

import { useState } from "react";
import type { NextPage } from "next";
import { useScaffoldReadContract, useScaffoldWriteContract, useScaffoldEventHistory } from "~~/hooks/scaffold-eth";
import { Address } from "@scaffold-ui/components";
import { parseEther, toHex } from "viem";

const phaseNames = ["Commit", "Reveal", "Published", "Challenge", "Disputed", "RecomputeRequired", "Finalized"];

interface Evidence {
  type: "price_validity" | "matching_fault" | "inclusion_fault";
  description: string;
  oracleReports?: {
    oracle: string;
    price: string;
    signature: string;
  }[];
  alternativeMerkleRoot?: string;
  missingOrders?: string[];
}

const DisputePage: NextPage = () => {
  const [selectedEpoch, setSelectedEpoch] = useState<number>(1);
  const [disputeType, setDisputeType] = useState<Evidence["type"]>("price_validity");
  const [description, setDescription] = useState("");
  const [evidenceJson, setEvidenceJson] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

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

  const { data: disputeBond } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "DISPUTE_BOND",
  });

  const { data: maxDisputes } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "MAX_DISPUTES_PER_EPOCH",
  });

  const { data: disputeEvents } = useScaffoldEventHistory({
    contractName: "BLANCCore",
    eventName: "DisputeRaised",
    fromBlock: 0n,
    filters: { epochId: selectedEpoch },
  });

  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "BLANCCore" });

  const canDispute = currentPhase === 3 && epochData && !epochData[5];
  const disputeCount = epochData?.[4] ?? 0n;

  const buildEvidence = (): `0x${string}` => {
    const evidence: Evidence = {
      type: disputeType,
      description,
    };

    try {
      if (evidenceJson) {
        const parsed = JSON.parse(evidenceJson);
        if (disputeType === "price_validity" && parsed.oracleReports) {
          evidence.oracleReports = parsed.oracleReports;
        }
        if (disputeType === "matching_fault" && parsed.alternativeMerkleRoot) {
          evidence.alternativeMerkleRoot = parsed.alternativeMerkleRoot;
        }
        if (disputeType === "inclusion_fault" && parsed.missingOrders) {
          evidence.missingOrders = parsed.missingOrders;
        }
      }
    } catch (e) {
      console.error("Invalid evidence JSON:", e);
    }

    const jsonStr = JSON.stringify(evidence);
    return toHex(new TextEncoder().encode(jsonStr));
  };

  const handleSubmitDispute = async () => {
    if (!canDispute) return;

    setIsSubmitting(true);
    try {
      const evidenceBytes = buildEvidence();

      await writeContractAsync({
        functionName: "raiseDispute",
        args: [selectedEpoch, evidenceBytes],
        value: disputeBond ?? parseEther("0.1"),
      });

      setDescription("");
      setEvidenceJson("");
    } catch (error) {
      console.error("Dispute submission failed:", error);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col items-center pt-10 px-4">
      <div className="max-w-3xl w-full">
        <h1 className="text-4xl font-bold text-center mb-2">Dispute Settlement</h1>
        <p className="text-center text-base-content/60 mb-8">
          Challenge provisional settlements with evidence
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
                max={currentEpoch ? Number(currentEpoch) : 999}
                className="input input-bordered w-full"
              />
            </div>
            <div className="bg-base-300 rounded-xl p-3">
              <div className="text-sm text-base-content/60">Phase</div>
              <div className={`font-bold ${currentPhase === 3 ? "text-blue-500" : ""}`}>
                {phaseNames[currentPhase ?? 0]}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-base-300 rounded-xl p-4">
              <div className="text-sm text-base-content/60">Disputes</div>
              <div className="text-xl font-bold">
                {disputeCount.toString()} / {maxDisputes?.toString() ?? "5"}
              </div>
            </div>
            <div className="bg-base-300 rounded-xl p-4">
              <div className="text-sm text-base-content/60">Bond Required</div>
              <div className="text-xl font-bold">
                {disputeBond ? (Number(disputeBond) / 1e18).toFixed(2) : "0.1"} ETH
              </div>
            </div>
            <div className="bg-base-300 rounded-xl p-4">
              <div className="text-sm text-base-content/60">Finalized</div>
              <div className={`text-xl font-bold ${epochData?.[5] ? "text-green-500" : "text-yellow-500"}`}>
                {epochData?.[5] ? "Yes" : "No"}
              </div>
            </div>
            <div className="bg-base-300 rounded-xl p-4">
              <div className="text-sm text-base-content/60">Can Dispute</div>
              <div className={`text-xl font-bold ${canDispute ? "text-green-500" : "text-red-500"}`}>
                {canDispute ? "Yes" : "No"}
              </div>
            </div>
          </div>
        </div>

        {!canDispute && (
          <div className="alert alert-warning mb-8">
            {currentPhase === 6 && <span>Epoch already finalized. Cannot dispute.</span>}
            {currentPhase !== 3 && currentPhase !== 6 && (
              <span>Not in challenge phase. Current phase: {phaseNames[currentPhase ?? 0]}</span>
            )}
          </div>
        )}

        <div className="bg-base-200 rounded-2xl p-6 mb-8">
          <h3 className="text-lg font-semibold mb-4">Submit Dispute</h3>

          <div className="mb-6">
            <label className="block text-sm font-medium mb-2">Dispute Type</label>
            <div className="grid grid-cols-3 gap-2">
              <button
                className={`py-3 rounded-xl font-semibold transition-colors ${
                  disputeType === "price_validity" ? "bg-red-600 text-white" : "bg-base-300"
                }`}
                onClick={() => setDisputeType("price_validity")}
              >
                Price Validity
              </button>
              <button
                className={`py-3 rounded-xl font-semibold transition-colors ${
                  disputeType === "matching_fault" ? "bg-orange-600 text-white" : "bg-base-300"
                }`}
                onClick={() => setDisputeType("matching_fault")}
              >
                Matching Fault
              </button>
              <button
                className={`py-3 rounded-xl font-semibold transition-colors ${
                  disputeType === "inclusion_fault" ? "bg-purple-600 text-white" : "bg-base-300"
                }`}
                onClick={() => setDisputeType("inclusion_fault")}
              >
                Inclusion Fault
              </button>
            </div>
          </div>

          <div className="mb-6">
            <label className="block text-sm font-medium mb-2">Description</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Brief description of the dispute reason"
              className="input input-bordered w-full"
            />
          </div>

          <div className="mb-6">
            <label className="block text-sm font-medium mb-2">Evidence JSON</label>
            <textarea
              value={evidenceJson}
              onChange={(e) => setEvidenceJson(e.target.value)}
              placeholder={
                disputeType === "price_validity"
                  ? '{"oracleReports": [{"oracle": "0x...", "price": "1000000", "signature": "0x..."}]}'
                  : disputeType === "matching_fault"
                  ? '{"alternativeMerkleRoot": "0x..."}'
                  : '{"missingOrders": ["0x...", "0x..."]}'
              }
              className="textarea textarea-bordered w-full h-32 font-mono text-sm"
            />
          </div>

          <button
            className="btn btn-error w-full"
            onClick={handleSubmitDispute}
            disabled={!canDispute || isSubmitting || !description}
          >
            {isSubmitting ? "Submitting..." : `Submit Dispute (${disputeBond ? (Number(disputeBond) / 1e18).toFixed(2) : "0.1"} ETH)`}
          </button>
        </div>

        {disputeEvents && disputeEvents.length > 0 && (
          <div className="bg-base-200 rounded-2xl p-6">
            <h3 className="text-lg font-semibold mb-4">Dispute History</h3>
            <div className="space-y-2">
              {disputeEvents.map((event, i) => (
                <div key={i} className="bg-base-300 rounded-xl p-4">
                  <div className="flex justify-between items-center">
                    <div>
                      <span className="text-sm text-base-content/60">Disputer:</span>
                      <Address address={event.args.disputer as `0x${string}`} />
                    </div>
                    <span className="text-sm text-base-content/60">
                      Block #{event.blockNumber?.toString()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="bg-base-200 rounded-2xl p-6 mt-8">
          <h3 className="text-lg font-semibold mb-4">Dispute Types Explained</h3>
          <div className="space-y-4 text-sm text-base-content/80">
            <div>
              <span className="font-semibold text-red-500">Price Validity:</span> The clearing price
              deviates more than 5% from the oracle median TWAP. Provide signed oracle reports as evidence.
            </div>
            <div>
              <span className="font-semibold text-orange-500">Matching Fault:</span> The batcher
              computed incorrect allocations. Provide the correct merkle root and allocations.
            </div>
            <div>
              <span className="font-semibold text-purple-500">Inclusion Fault:</span> Valid revealed
              orders were excluded from settlement. Provide the excluded order hashes.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DisputePage;

