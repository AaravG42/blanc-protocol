#!/bin/bash

CHAIN_PID=""

cleanup() {
    echo ""
    echo "Cleaning up..."
    if [ ! -z "$CHAIN_PID" ]; then
        echo "Stopping chain (PID: $CHAIN_PID)..."
        kill $CHAIN_PID 2>/dev/null || true
        wait $CHAIN_PID 2>/dev/null || true
    fi
    echo "Done."
    exit 0
}

trap cleanup EXIT INT TERM

wait_for_user() {
    echo ""
    echo "Press ENTER to continue to the next step (or Ctrl+C to exit)..."
    read -r
}

echo "==================================="
echo "BLANC Settlement Engine Demo"
echo "==================================="
echo ""
echo "This demo will walk you through the full settlement flow."
echo "Each step requires user input to continue."

cd "$(dirname "$0")/../../.."

echo ""
echo "Clearing previous order data..."
rm -f packages/nextjs/scripts/localOrders.json
echo "Order data cleared."

wait_for_user

echo ""
echo "=== Step 0: Starting Local Chain ==="
echo ""

if lsof -Pi :8545 -sTCP:LISTEN -t >/dev/null 2>&1 ; then
    echo "Existing chain detected on port 8545"
    EXISTING_PID=$(lsof -Pi :8545 -sTCP:LISTEN -t 2>/dev/null | head -1)
    echo "Stopping existing chain (PID: $EXISTING_PID)..."
    kill $EXISTING_PID 2>/dev/null || true
    wait $EXISTING_PID 2>/dev/null || true
    sleep 2
    echo "Old chain stopped."
fi

echo "Starting fresh chain..."
yarn chain > /tmp/hardhat-chain.log 2>&1 &
CHAIN_PID=$!
echo "Chain started (PID: $CHAIN_PID)"
echo "Waiting for chain to be ready..."
sleep 5
echo "Chain ready!"

wait_for_user

echo ""
echo "=== Step 1: Deploying Contracts ==="
echo ""
echo "This deploys all BLANC contracts and mints tokens to test accounts."
yarn deploy

wait_for_user

echo ""
echo "=== Step 1.5: Reset Epoch Timing ==="
echo ""
echo "Resetting epoch start block to ensure proper phase timing..."
cd packages/hardhat
npx hardhat run scripts/resetEpochStart.ts --network localhost
cd ../..

wait_for_user

echo ""
echo "=== Step 2: Submit Oracle Price ==="
echo ""
echo "Submitting a price of 1.0 USDC/DAO from oracle account 0..."
cd packages/nextjs
yarn exec tsx scripts/oracle_sim.ts --epoch 1 --price 1000000 --oracle 0

wait_for_user

echo ""
echo "=== Step 3: Commit Orders (Phase: COMMIT) ==="
echo ""
echo "Committing 4 orders from different accounts:"
echo "  - Account 1: SELL 1000 DAO @ min 0.95 USDC"
echo "  - Account 2: SELL 500 DAO @ min 1.00 USDC"
echo "  - Account 3: BUY 600 USDC worth @ max 1.10 USDC/DAO"
echo "  - Account 4: BUY 1400 USDC worth @ max 1.00 USDC/DAO"
echo ""

yarn exec tsx scripts/orderbook_sim.ts --action commit --epoch 1 --maker 1 --side SELL --amount 500000000000000000000 --price 950000
yarn exec tsx scripts/orderbook_sim.ts --action commit --epoch 1 --maker 2 --side SELL --amount 500000000000000000000 --price 1000000
yarn exec tsx scripts/orderbook_sim.ts --action commit --epoch 1 --maker 3 --side BUY --amount 600000000 --price 1100000
yarn exec tsx scripts/orderbook_sim.ts --action commit --epoch 1 --maker 4 --side BUY --amount 1400000000 --price 1000000

wait_for_user

echo ""
echo "=== Step 4: Advance to Reveal Phase ==="
echo ""
echo "Mining 16 blocks to advance past COMMIT phase..."
echo "(Commit phase = 20 blocks, we've used ~5 for oracle + commits)"
cd ../hardhat
BLOCKS=16 npx hardhat run scripts/advanceBlocks.ts --network localhost

wait_for_user

echo ""
echo "=== Step 5: Reveal Orders (Phase: REVEAL) ==="
echo ""
echo "Revealing all 4 committed orders..."
cd ../nextjs
yarn exec tsx scripts/orderbook_sim.ts --action reveal --epoch 1 --maker 1
yarn exec tsx scripts/orderbook_sim.ts --action reveal --epoch 1 --maker 2
yarn exec tsx scripts/orderbook_sim.ts --action reveal --epoch 1 --maker 3
yarn exec tsx scripts/orderbook_sim.ts --action reveal --epoch 1 --maker 4

wait_for_user

echo ""
echo "=== Step 6: Advance Past Reveal Phase ==="
echo ""
echo "Mining 10 blocks to advance past REVEAL phase..."
cd ../hardhat
BLOCKS=10 npx hardhat run scripts/advanceBlocks.ts --network localhost

wait_for_user

echo ""
echo "=== Step 7: Run Batcher (Phase: PUBLISHED) ==="
echo ""
echo "Computing clearing price and publishing provisional settlement..."
cd ../nextjs
yarn exec tsx scripts/batcher.ts --epoch 1

echo ""
echo "Proofs saved to: packages/nextjs/proofs/epoch-1.json"

wait_for_user

echo ""
echo "=== Step 8: Challenge Window (Phase: CHALLENGE) ==="
echo ""
echo "Mining 25 blocks to pass the challenge window..."
cd ../hardhat
BLOCKS=25 npx hardhat run scripts/advanceBlocks.ts --network localhost

wait_for_user

echo ""
echo "=== Step 9: Finalize Epoch ==="
echo ""
echo "The epoch can now be finalized. You can:"
echo "  1. Use the UI at http://localhost:3000/settlement (click 'Finalize Epoch')"
echo "  2. Use the Debug page at http://localhost:3000/debug"
echo "  3. Call BLANCCore.finalizeEpoch(1) via the Governance page"

wait_for_user

echo ""
echo "==================================="
echo "Demo Complete!"
echo "==================================="
echo ""
echo "Summary:"
echo "  - 4 orders committed and revealed"
echo "  - Batcher computed clearing price"
echo "  - Settlement published to chain"
echo "  - Challenge window passed"
echo ""
echo "Next Steps:"
echo "  1. Open http://localhost:3000/test-panel to see current status"
echo "  2. Go to /settlement to view allocations"
echo "  3. Finalize the epoch (click Finalize button)"
echo "  4. Go to /claim to claim tokens"
echo ""
echo "Proofs file: packages/nextjs/proofs/epoch-1.json"
echo ""
echo "Press ENTER to stop the chain and exit..."
read -r
