import { useMemo, useEffect } from "react";
import { useAccount } from "wagmi";
import { useScaffoldEventHistory } from "~~/hooks/scaffold-eth";
import { useNetworkAwareStorage } from "./useNetworkAwareStorage";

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

export function useBlancOrders() {
  const { address } = useAccount();
  const [storedOrders, setStoredOrders] = useNetworkAwareStorage<StoredOrder[]>("blancOrders", []);

  const { data: commitEvents } = useScaffoldEventHistory({
    contractName: "BLANCCore",
    eventName: "OrderCommitted",
    filters: address ? { maker: address } : undefined,
    enabled: !!address,
  });

  const { data: revealEvents } = useScaffoldEventHistory({
    contractName: "BLANCCore",
    eventName: "OrderRevealed",
    filters: address ? { maker: address } : undefined,
    enabled: !!address,
  });

  const committedOrdersFromEvents = useMemo(() => {
    if (!commitEvents || !address) return [];

    const committedOrdersMap = new Map<string, StoredOrder>();

    commitEvents.forEach((event) => {
      if (!event.args.maker || !event.args.commitHash) return;
      
      const maker = event.args.maker.toLowerCase();
      if (maker !== address.toLowerCase()) return;

      const epochId = event.args.epochId?.toString() || "";

      const storedOrder: StoredOrder = {
        order: {
          maker: maker,
          isBuy: false,
          tokenIn: "",
          tokenOut: "",
          amount: "0",
          priceLimit: "0",
          nonce: "0",
          epoch: epochId,
        },
        salt: "",
        commitHash: event.args.commitHash,
        revealed: false,
        timestamp: event.blockData?.timestamp ? Number(event.blockData.timestamp) * 1000 : Date.now(),
      };

      const key = `${epochId}-${maker}-${event.args.commitHash}`;
      committedOrdersMap.set(key, storedOrder);
    });

    return Array.from(committedOrdersMap.values());
  }, [commitEvents, address]);

  const ordersFromEvents = useMemo(() => {
    if (!revealEvents || !address) return [];

    const revealedOrdersMap = new Map<string, StoredOrder>();

    revealEvents.forEach((event) => {
      if (!event.args.order || !event.args.maker) return;
      
      const order = event.args.order;
      const maker = event.args.maker.toLowerCase();
      if (maker !== address.toLowerCase()) return;

      const epochId = event.args.epochId?.toString() || order.epoch?.toString() || "";

      const storedOrder: StoredOrder = {
        order: {
          maker: order.maker || maker,
          isBuy: order.isBuy || false,
          tokenIn: order.tokenIn || "",
          tokenOut: order.tokenOut || "",
          amount: order.amount?.toString() || "0",
          priceLimit: order.priceLimit?.toString() || "0",
          nonce: order.nonce?.toString() || "0",
          epoch: epochId,
        },
        salt: "",
        commitHash: "",
        revealed: true,
        timestamp: event.blockData?.timestamp ? Number(event.blockData.timestamp) * 1000 : Date.now(),
      };

      const key = `${epochId}-${maker}-${order.amount?.toString() || "0"}-${order.priceLimit?.toString() || "0"}-${order.nonce?.toString() || "0"}`;
      revealedOrdersMap.set(key, storedOrder);
    });

    return Array.from(revealedOrdersMap.values());
  }, [revealEvents, address]);

  const commitHashesFromEvents = useMemo(() => {
    if (!commitEvents || !address) return new Set<string>();

    const commitHashes = new Set<string>();
    commitEvents.forEach((event) => {
      if (!event.args.maker || !event.args.commitHash) return;
      const maker = event.args.maker.toLowerCase();
      if (maker === address.toLowerCase()) {
        commitHashes.add(event.args.commitHash);
      }
    });
    return commitHashes;
  }, [commitEvents, address]);

  useEffect(() => {
    if (!address) return;

    setStoredOrders((currentOrders) => {
      const updatedOrders = [...currentOrders];
      let hasChanges = false;

      committedOrdersFromEvents.forEach((eventOrder) => {
        const existingIndex = updatedOrders.findIndex(
          (o) => o.commitHash === eventOrder.commitHash && o.commitHash !== ""
        );

        if (existingIndex < 0) {
          updatedOrders.push(eventOrder);
          hasChanges = true;
        }
      });

      ordersFromEvents.forEach((eventOrder) => {
        const existingIndex = updatedOrders.findIndex(
          (o) => o.order.epoch === eventOrder.order.epoch && 
                o.order.maker.toLowerCase() === eventOrder.order.maker.toLowerCase() &&
                o.order.amount === eventOrder.order.amount &&
                o.order.priceLimit === eventOrder.order.priceLimit &&
                o.order.nonce === eventOrder.order.nonce
        );

        if (existingIndex >= 0) {
          if (!updatedOrders[existingIndex].revealed) {
            updatedOrders[existingIndex] = {
              ...updatedOrders[existingIndex],
              revealed: true,
              order: eventOrder.order,
            };
            hasChanges = true;
          }
        } else {
          updatedOrders.push(eventOrder);
          hasChanges = true;
        }
      });

      return hasChanges ? updatedOrders : currentOrders;
    });
  }, [ordersFromEvents, committedOrdersFromEvents, address, setStoredOrders]);

  const allOrders = useMemo(() => {
    const ordersMap = new Map<string, StoredOrder>();

    storedOrders.forEach((order) => {
      const key = order.commitHash || `${order.order.epoch}-${order.order.maker.toLowerCase()}-${order.order.amount}-${order.order.priceLimit}-${order.order.nonce}`;
      ordersMap.set(key, order);
    });

    committedOrdersFromEvents.forEach((order) => {
      const key = order.commitHash;
      const existing = ordersMap.get(key);
      if (!existing) {
        ordersMap.set(key, order);
      } else {
        ordersMap.set(key, {
          ...order,
          salt: existing.salt || order.salt || "",
          order: {
            ...order.order,
            isBuy: existing.order.isBuy || order.order.isBuy,
            tokenIn: existing.order.tokenIn || order.order.tokenIn,
            tokenOut: existing.order.tokenOut || order.order.tokenOut,
            amount: existing.order.amount !== "0" ? existing.order.amount : order.order.amount,
            priceLimit: existing.order.priceLimit !== "0" ? existing.order.priceLimit : order.order.priceLimit,
            nonce: existing.order.nonce !== "0" ? existing.order.nonce : order.order.nonce,
          },
          revealed: existing.revealed || order.revealed,
        });
      }
    });

    ordersFromEvents.forEach((order) => {
      const key = `${order.order.epoch}-${order.order.maker.toLowerCase()}-${order.order.amount}-${order.order.priceLimit}-${order.order.nonce}`;
      const existing = ordersMap.get(key);
      if (!existing) {
        const commitHashMatch = Array.from(ordersMap.values()).find(
          (o) => o.order.epoch === order.order.epoch && 
                 o.order.maker.toLowerCase() === order.order.maker.toLowerCase() &&
                 o.commitHash !== ""
        );
        ordersMap.set(key, { 
          ...order, 
          commitHash: commitHashMatch?.commitHash || "", 
          salt: commitHashMatch?.salt || "" 
        });
      } else {
        ordersMap.set(key, { 
          ...order, 
          commitHash: existing.commitHash || "", 
          salt: existing.salt || "",
          revealed: true,
        });
      }
    });

    return Array.from(ordersMap.values()).sort((a, b) => {
      const epochDiff = Number(b.order.epoch) - Number(a.order.epoch);
      if (epochDiff !== 0) return epochDiff;
      return b.timestamp - a.timestamp;
    });
  }, [storedOrders, ordersFromEvents, committedOrdersFromEvents]);

  return {
    orders: allOrders,
    storedOrders,
    setStoredOrders,
    commitHashesFromEvents,
  };
}

