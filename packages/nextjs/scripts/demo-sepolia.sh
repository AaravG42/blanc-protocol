#!/bin/bash

wait_for_user() {
    echo ""
    echo "Press ENTER to continue to the next step (or Ctrl+C to exit)..."
    read -r
}

echo "==================================="
echo "BLANC Settlement Engine Demo - Sepolia"
echo "==================================="
echo ""
echo "This demo will walk you through the full settlement flow on Sepolia testnet."
echo "Each step requires user input to continue."
echo ""
echo "⚠️  IMPORTANT: Make sure you have:"
echo "  1. Deployed contracts to Sepolia (yarn deploy --network sepolia)"
echo "  2. Set environment variables:"
echo "     - DEPLOYER_PRIVATE_KEY (for batcher)"
echo "     - ORACLE_0_PRIVATE_KEY, ORACLE_1_PRIVATE_KEY, etc. (for oracles)"
echo "     - MAKER_0_PRIVATE_KEY, MAKER_1_PRIVATE_KEY, etc. (for order makers)"
echo "     - ALCHEMY_API_KEY (optional, uses default if not set)"
echo "     - SEPOLIA_RPC_URL (optional, uses Alchemy if not set)"
echo "  3. Funded accounts with Sepolia ETH"
echo "  4. Minted tokens to accounts (if needed)"
echo ""

cd "$(dirname "$0")/../../.."

export NETWORK=sepolia

echo ""
echo "=== Clearing All Previous Order Data ==="
echo ""
echo "Removing local order storage files..."

if [ -f "packages/nextjs/scripts/localOrders.json" ]; then
    rm -f packages/nextjs/scripts/localOrders.json
    echo "✅ Cleared: packages/nextjs/scripts/localOrders.json"
else
    echo "ℹ️  No localOrders.json found (already clean)"
fi

if [ -d "packages/nextjs/proofs" ]; then
    rm -f packages/nextjs/proofs/epoch-*.json
    echo "✅ Cleared: all proof files in packages/nextjs/proofs/"
fi

echo ""
echo "⚠️  NOTE: On-chain commits from previous runs will be cleared by advancing to a new epoch."
echo "   This happens in Step 1.5 below (advances epoch if previous one is finalized)."
echo ""
echo "✅ All local order data cleared. Ready for fresh demo run."

wait_for_user

echo ""
echo "=== Step 1: Verify Deployment ==="
echo ""
echo "Checking if contracts are deployed to Sepolia..."
cd packages/hardhat
if [ ! -f "deployments/sepolia/BLANCCore.json" ]; then
    echo "❌ ERROR: Contracts not found in deployments/sepolia/"
    echo "   Please run: yarn deploy --network sepolia"
    exit 1
fi
echo "✅ Contracts found in deployments/sepolia/"
cd ../..

wait_for_user

echo ""
echo "=== Step 1.5: Advance to Fresh Epoch ==="
echo ""
echo "Advancing to a new epoch to clear any existing commits from previous runs..."
echo "⚠️  If epoch 1 is already finalized, this will advance to epoch 2."
echo "   If epoch 1 is not finalized, we'll reset the timing for epoch 1."
cd packages/hardhat

CURRENT_EPOCH=$(npx hardhat run --network sepolia scripts/getCurrentEpoch.ts 2>/dev/null || echo "1")
echo "Current epoch: $CURRENT_EPOCH"

npx hardhat run scripts/advanceOrResetEpoch.ts --network sepolia
cd ../..

wait_for_user

echo ""
echo "=== Step 2: Submit Oracle Price ==="
echo ""
echo "Submitting a price of 1.0 USDC/DAO from oracle account 0..."
echo "⚠️  Make sure ORACLE_0_PRIVATE_KEY is set in your environment"

CURRENT_EPOCH=$(cd /home/ag42/blanc-settlement-engine/packages/hardhat && npx hardhat run --network sepolia scripts/getCurrentEpoch.ts 2>/dev/null || echo "1")
echo "Current epoch: $CURRENT_EPOCH"

cd packages/nextjs
yarn exec tsx scripts/oracle_sim.ts --epoch $CURRENT_EPOCH --price 1000000 --oracle 0

wait_for_user

echo ""
echo "=== Step 3: Commit Orders (Phase: COMMIT) ==="
echo ""
echo "Committing 4 orders from different accounts:"
echo "  - Account 0: SELL 500 DAO @ min 0.95 USDC"
echo "  - Account 1: SELL 500 DAO @ min 1.00 USDC"
echo "  - Account 2: BUY 600 USDC worth @ max 1.10 USDC/DAO"
echo "  - Account 3: BUY 1400 USDC worth @ max 1.00 USDC/DAO"
echo ""
echo "⚠️  Make sure MAKER_0_PRIVATE_KEY through MAKER_3_PRIVATE_KEY are set"
echo ""
echo "Checking for existing commits (should be none after advancing epoch)..."

# cd "$(dirname "$0")/../../.."
# cd packages/nextjs

SKIP_MAKER_0=false
SKIP_MAKER_1=false
SKIP_MAKER_2=false
SKIP_MAKER_3=false

CURRENT_EPOCH=$(cd /home/ag42/blanc-settlement-engine/packages/hardhat && npx hardhat run --network sepolia scripts/getCurrentEpoch.ts 2>/dev/null || echo "1")
echo "Committing to epoch: $CURRENT_EPOCH"

check_result=$(yarn exec tsx scripts/orderbook_sim.ts --action check-commit --epoch $CURRENT_EPOCH --maker 0 2>&1)
if [ $? -eq 0 ]; then
    SKIP_MAKER_0=false
else
    if echo "$check_result" | grep -q "Already committed"; then
        SKIP_MAKER_0=true
        echo "⚠️  WARNING: Maker 0 already has a committed order on-chain for epoch $CURRENT_EPOCH!"
        echo "   This means epoch wasn't advanced. The commit will be skipped."
    else
        SKIP_MAKER_0=false
    fi
fi

check_result=$(yarn exec tsx scripts/orderbook_sim.ts --action check-commit --epoch $CURRENT_EPOCH --maker 1 2>&1)
if [ $? -eq 0 ]; then
    SKIP_MAKER_1=false
else
    if echo "$check_result" | grep -q "Already committed"; then
        SKIP_MAKER_1=true
        echo "⚠️  WARNING: Maker 1 already has a committed order on-chain for epoch $CURRENT_EPOCH!"
        echo "   This means epoch wasn't advanced. The commit will be skipped."
    else
        SKIP_MAKER_1=false
    fi
fi

check_result=$(yarn exec tsx scripts/orderbook_sim.ts --action check-commit --epoch $CURRENT_EPOCH --maker 2 2>&1)
if [ $? -eq 0 ]; then
    SKIP_MAKER_2=false
else
    if echo "$check_result" | grep -q "Already committed"; then
        SKIP_MAKER_2=true
        echo "⚠️  WARNING: Maker 2 already has a committed order on-chain for epoch $CURRENT_EPOCH!"
        echo "   This means epoch wasn't advanced. The commit will be skipped."
    else
        SKIP_MAKER_2=false
    fi
fi

check_result=$(yarn exec tsx scripts/orderbook_sim.ts --action check-commit --epoch $CURRENT_EPOCH --maker 3 2>&1)
if [ $? -eq 0 ]; then
    SKIP_MAKER_3=false
else
    if echo "$check_result" | grep -q "Already committed"; then
        SKIP_MAKER_3=true
        echo "⚠️  WARNING: Maker 3 already has a committed order on-chain for epoch $CURRENT_EPOCH!"
        echo "   This means epoch wasn't advanced. The commit will be skipped."
    else
        SKIP_MAKER_3=false
    fi
fi

echo ""
echo "Committing orders (skipping already committed ones)..."
echo ""

if [ "$SKIP_MAKER_0" = false ]; then
    yarn exec tsx scripts/orderbook_sim.ts --action commit --epoch $CURRENT_EPOCH --maker 0 --side SELL --amount 1000000000000000000000 --price 950000 || true
else
    echo "Skipping Maker 0 (already committed)"
fi

if [ "$SKIP_MAKER_1" = false ]; then
    yarn exec tsx scripts/orderbook_sim.ts --action commit --epoch $CURRENT_EPOCH --maker 1 --side SELL --amount 500000000000000000000 --price 1000000 || true
else
    echo "Skipping Maker 1 (already committed)"
fi

if [ "$SKIP_MAKER_2" = false ]; then
    yarn exec tsx scripts/orderbook_sim.ts --action commit --epoch $CURRENT_EPOCH --maker 2 --side BUY --amount 600000000 --price 1100000 || true
else
    echo "Skipping Maker 2 (already committed)"
fi

if [ "$SKIP_MAKER_3" = false ]; then
    yarn exec tsx scripts/orderbook_sim.ts --action commit --epoch $CURRENT_EPOCH --maker 3 --side BUY --amount 1400000000 --price 1000000 || true
else
    echo "Skipping Maker 3 (already committed)"
fi

cd ../..

wait_for_user

echo ""
echo "=== Step 4: Advance to Reveal Phase ==="
echo ""
echo "⚠️  On Sepolia, we cannot mine blocks. The script will wait for blocks to be mined naturally."
echo "This will take approximately 3-4 minutes (assuming 12s block time for 16 blocks)."
echo ""
cd packages/hardhat
# BLOCKS=16 npx hardhat run scripts/advanceBlocks.ts --network sepolia
cd ../..

wait_for_user

echo ""
echo "=== Step 5: Reveal Orders (Phase: REVEAL) ==="
echo ""
echo "Revealing all 4 committed orders..."

CURRENT_EPOCH=$(cd /home/ag42/blanc-settlement-engine/packages/hardhat && npx hardhat run --network sepolia scripts/getCurrentEpoch.ts 2>/dev/null || echo "1")
echo "Revealing for epoch: $CURRENT_EPOCH"

cd packages/nextjs
yarn exec tsx scripts/orderbook_sim.ts --action reveal --epoch $CURRENT_EPOCH --maker 0
yarn exec tsx scripts/orderbook_sim.ts --action reveal --epoch $CURRENT_EPOCH --maker 1
yarn exec tsx scripts/orderbook_sim.ts --action reveal --epoch $CURRENT_EPOCH --maker 2
yarn exec tsx scripts/orderbook_sim.ts --action reveal --epoch $CURRENT_EPOCH --maker 3
cd ../..

wait_for_user

echo ""
echo "=== Step 6: Advance Past Reveal Phase ==="
echo ""
echo "⚠️  Waiting for 10 blocks to be mined naturally (~2 minutes)..."
cd packages/hardhat
# BLOCKS=10 npx hardhat run scripts/advanceBlocks.ts --network sepolia
cd ../..

wait_for_user

echo ""
echo "=== Step 7: Run Batcher (Phase: PUBLISHED) ==="
echo ""
echo "Computing clearing price and publishing provisional settlement..."
echo "⚠️  Make sure DEPLOYER_PRIVATE_KEY or BATCHER_PRIVATE_KEY is set"

CURRENT_EPOCH=$(cd /home/ag42/blanc-settlement-engine/packages/hardhat && npx hardhat run --network sepolia scripts/getCurrentEpoch.ts 2>/dev/null || echo "1")
echo "Running batcher for epoch: $CURRENT_EPOCH"

cd packages/nextjs
yarn exec tsx scripts/batcher.ts --epoch $CURRENT_EPOCH
cd ../..

echo ""
echo "Proofs saved to: packages/nextjs/proofs/epoch-$CURRENT_EPOCH.json"

wait_for_user

echo ""
echo "=== Step 8: Challenge Window (Phase: CHALLENGE) ==="
echo ""
echo "⚠️  Waiting for 25 blocks to be mined naturally (~5 minutes)..."
cd packages/hardhat
# BLOCKS=25 npx hardhat run scripts/advanceBlocks.ts --network sepolia
cd ../..

wait_for_user

echo ""
echo "=== Step 9: Finalize Epoch ==="
echo ""
echo "The epoch can now be finalized. You can:"
echo "  1. Use the UI at http://localhost:3000/settlement (click 'Finalize Epoch')"
echo "  2. Use the Debug page at http://localhost:3000/debug"
echo "  3. Call BLANCCore.finalizeEpoch(1) via the Governance page"
echo ""
echo "⚠️  Make sure your frontend is configured to connect to Sepolia"

wait_for_user

FINAL_EPOCH=$(cd packages/hardhat && npx hardhat run --network sepolia scripts/getCurrentEpoch.ts 2>/dev/null || echo "1")

echo ""
echo "==================================="
echo "Demo Complete!"
echo "==================================="
echo ""
echo "Summary:"
echo "  - 4 orders committed and revealed (epoch $FINAL_EPOCH)"
echo "  - Batcher computed clearing price"
echo "  - Settlement published to Sepolia"
echo "  - Challenge window passed"
echo ""
echo "Next Steps:"
echo "  1. Open http://localhost:3000/test-panel to see current status"
echo "  2. Go to /settlement to view allocations"
echo "  3. Finalize the epoch (click Finalize button)"
echo "  4. Go to /claim to claim tokens"
echo ""
echo "Proofs file: packages/nextjs/proofs/epoch-$FINAL_EPOCH.json"
echo ""
echo "Note: All transactions were sent to Sepolia testnet."
echo "      View them on: https://sepolia.etherscan.io"
echo ""

