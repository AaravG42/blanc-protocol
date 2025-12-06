"use client";

import { useAccount } from "wagmi";
import { useScaffoldReadContract } from "~~/hooks/scaffold-eth";
import { formatUnits } from "viem";

export const TokenBalances = () => {
  const { address } = useAccount();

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

  if (!address) return null;

  const formatBalance = (balance: bigint | undefined, decimals: number) => {
    if (!balance) return "0";
    try {
      const formatted = formatUnits(balance, decimals);
      const num = parseFloat(formatted);
      if (num >= 1000000) {
        return (num / 1000000).toFixed(2) + "M";
      } else if (num >= 1000) {
        return (num / 1000).toFixed(2) + "K";
      } else if (num >= 1) {
        return num.toFixed(2);
      } else {
        return num.toFixed(4);
      }
    } catch {
      return "0";
    }
  };

  return (
    <div className="flex gap-2 items-center">
      <div className="flex items-center gap-1 bg-base-200 rounded-lg px-3 py-1.5">
        <span className="text-xs font-semibold text-primary">DAO</span>
        <span className="text-sm font-mono">
          {formatBalance(daoBalance as bigint | undefined, 18)}
        </span>
      </div>
      <div className="flex items-center gap-1 bg-base-200 rounded-lg px-3 py-1.5">
        <span className="text-xs font-semibold text-secondary">USDC</span>
        <span className="text-sm font-mono">
          {formatBalance(usdcBalance as bigint | undefined, 6)}
        </span>
      </div>
    </div>
  );
};

