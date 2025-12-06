import { useEffect, useState, useCallback, useRef } from "react";
import { useScaffoldReadContract } from "~~/hooks/scaffold-eth";
import { useBlockNumber } from "wagmi";
import { useTargetNetwork } from "~~/hooks/scaffold-eth/useTargetNetwork";

const STORAGE_VERSION_KEY = "blanc_epoch_version";
const CLEAR_STORAGE_KEY = "blanc_clear_storage";
const LAST_BLOCK_KEY = "blanc_last_block";

function clearAllBlancData() {
  if (typeof window === "undefined") return;
  const keysToRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && (k.startsWith("blanc") || k.startsWith("proofs-epoch"))) {
      keysToRemove.push(k);
    }
  }
  keysToRemove.forEach(k => localStorage.removeItem(k));
  localStorage.removeItem(STORAGE_VERSION_KEY);
  localStorage.removeItem(LAST_BLOCK_KEY);
}

export function useNetworkAwareStorage<T>(key: string, defaultValue: T): [T, (value: T) => void, () => void] {
  const [data, setData] = useState<T>(defaultValue);
  
  const isInitialized = useRef(false);
  const lastVersionRef = useRef<string>("");
  const { targetNetwork } = useTargetNetwork();
  
  const { data: currentEpoch } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "currentEpoch",
  });

  const { data: epochStartBlock } = useScaffoldReadContract({
    contractName: "BLANCCore",
    functionName: "epochStartBlock",
  });

  const { data: currentBlock } = useBlockNumber({ watch: false });
  
  const networkKey = `${key}_chain_${targetNetwork.id}`;
  const networkVersionKey = `${STORAGE_VERSION_KEY}_chain_${targetNetwork.id}`;
  const networkLastBlockKey = `${LAST_BLOCK_KEY}_chain_${targetNetwork.id}`;

  useEffect(() => {
    if (typeof window === "undefined" || currentEpoch === undefined || epochStartBlock === undefined || currentBlock === undefined) return;

    const checkClearFlag = localStorage.getItem(CLEAR_STORAGE_KEY);
    if (checkClearFlag === "true") {
      console.log("Clear storage flag detected, clearing BLANC storage...");
      clearAllBlancData();
      localStorage.removeItem(CLEAR_STORAGE_KEY);
      setData(defaultValue);
      isInitialized.current = true;
      return;
    }

    const lastBlockStr = localStorage.getItem(networkLastBlockKey);
    const lastBlock = lastBlockStr ? BigInt(lastBlockStr) : null;
    
    if (lastBlock !== null && currentBlock < lastBlock) {
      console.log("Chain restart detected (block number decreased), clearing BLANC storage...");
      clearAllBlancData();
      localStorage.setItem(networkLastBlockKey, currentBlock.toString());
      setData(defaultValue);
      lastVersionRef.current = `${currentEpoch}-${epochStartBlock}`;
      localStorage.setItem(networkVersionKey, lastVersionRef.current);
      isInitialized.current = true;
      return;
    }

    const currentVersion = `${currentEpoch}-${epochStartBlock}`;
    
    if (!isInitialized.current) {
      localStorage.setItem(networkLastBlockKey, currentBlock.toString());
      
      const storedVersion = localStorage.getItem(networkVersionKey);
      
      if (storedVersion && storedVersion !== currentVersion) {
        console.log("Epoch/block changed, clearing BLANC storage...");
        clearAllBlancData();
        setData(defaultValue);
      } else {
        try {
          const stored = localStorage.getItem(networkKey);
          if (stored) {
            setData(JSON.parse(stored));
          }
        } catch {
          setData(defaultValue);
        }
      }
      
      localStorage.setItem(networkVersionKey, currentVersion);
      lastVersionRef.current = currentVersion;
      isInitialized.current = true;
    }
  }, [currentEpoch, epochStartBlock, currentBlock, networkKey, networkVersionKey, networkLastBlockKey]);

  const setValue = useCallback((value: T) => {
    setData(value);
    if (typeof window !== "undefined") {
      localStorage.setItem(networkKey, JSON.stringify(value));
    }
  }, [networkKey]);

  const clearValue = useCallback(() => {
    setData(defaultValue);
    if (typeof window !== "undefined") {
      localStorage.removeItem(networkKey);
    }
  }, [networkKey, defaultValue]);

  return [data, setValue, clearValue];
}

export function clearBlancStorage() {
  if (typeof window === "undefined") return;
  clearAllBlancData();
  localStorage.setItem(CLEAR_STORAGE_KEY, "true");
  window.location.reload();
}


