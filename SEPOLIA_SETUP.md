# Sepolia Testnet Setup Guide

This guide will help you set up accounts and mint tokens for testing BLANC on Sepolia testnet.

## Step 1: Get Private Keys

You have three options:

### Option A: Generate New Accounts (Recommended)

Generate new test accounts with the script:

```bash
cd packages/hardhat
yarn hardhat run scripts/generateSepoliaAccounts.ts
```

This will:
- Generate 4 new accounts (or specify a number: `yarn hardhat run scripts/generateSepoliaAccounts.ts 6`)
- Display their addresses and private keys
- Save them to `sepolia-accounts.json`

**⚠️ IMPORTANT:** Save the private keys securely! Never commit them to git.

### Option B: Use MetaMask Accounts

1. Open MetaMask
2. Click the three dots next to your account
3. Select "Account Details"
4. Click "Show Private Key"
5. Enter your password
6. Copy the private key

Repeat for each account you want to use.

### Option C: Use Existing Hardhat Accounts (Localhost Only)

For localhost testing, Hardhat provides default accounts. These don't work on Sepolia - you need real accounts with Sepolia ETH.

## Step 2: Fund Accounts with Sepolia ETH

Each account needs Sepolia ETH for gas fees:

1. **Get Sepolia ETH from faucets:**
   - https://sepoliafaucet.com/
   - https://faucet.quicknode.com/ethereum/sepolia
   - https://www.alchemy.com/faucets/ethereum-sepolia

2. **Send ETH to your accounts:**
   - Copy addresses from the generated accounts
   - Request faucet funds for each address
   - Wait for confirmations

**Minimum recommended:** 0.1 ETH per account (for gas fees)

## Step 3: Set Environment Variables

Create a `.env` file in the project root or export variables:

```bash
export NETWORK=sepolia
export DEPLOYER_PRIVATE_KEY=your_deployer_private_key_here
export ORACLE_0_PRIVATE_KEY=your_oracle_0_private_key_here
export ORACLE_1_PRIVATE_KEY=your_oracle_1_private_key_here
export ORACLE_2_PRIVATE_KEY=your_oracle_2_private_key_here
export MAKER_0_PRIVATE_KEY=your_maker_0_private_key_here
export MAKER_1_PRIVATE_KEY=your_maker_1_private_key_here
export MAKER_2_PRIVATE_KEY=your_maker_2_private_key_here
export MAKER_3_PRIVATE_KEY=your_maker_3_private_key_here
export ALCHEMY_API_KEY=your_alchemy_key  # Optional
```

Or create `.env.local`:
```env
NETWORK=sepolia
DEPLOYER_PRIVATE_KEY=0x...
ORACLE_0_PRIVATE_KEY=0x...
ORACLE_1_PRIVATE_KEY=0x...
MAKER_0_PRIVATE_KEY=0x...
MAKER_1_PRIVATE_KEY=0x...
MAKER_2_PRIVATE_KEY=0x...
MAKER_3_PRIVATE_KEY=0x...
```

## Step 4: Deploy Contracts (if not already done)

```bash
yarn deploy --network sepolia
```

This will deploy all contracts and mint tokens to the deployer account.

## Step 5: Mint Tokens to Your Accounts

After generating accounts and funding them with ETH, mint tokens:

```bash
cd packages/hardhat
yarn hardhat run scripts/mintTokensSepolia.ts --network sepolia
```

This script will:
- Read accounts from `sepolia-accounts.json` (if generated)
- Or use addresses from `MINT_TO_ADDRESSES` env var (comma-separated)
- Mint 100,000 DAO and 50,000 USDC to each account
- Register accounts as oracles (they still need to bond 1 ETH each)

**Alternative:** If you want to mint to specific addresses manually:

```bash
export MINT_TO_ADDRESSES=0xAddress1,0xAddress2,0xAddress3,0xAddress4
yarn hardhat run scripts/mintTokensSepolia.ts --network sepolia
```

## Step 6: Register and Bond Oracles

Oracles need to bond 1 ETH to become active. You can do this via the UI or script:

```bash
cd packages/nextjs
export NETWORK=sepolia
export ORACLE_0_PRIVATE_KEY=your_oracle_key
yarn exec tsx scripts/oracle_sim.ts --epoch 1 --price 1000000 --oracle 0
```

Or use the UI at http://localhost:3000/governance

## Step 7: Run the Demo

```bash
cd packages/nextjs/scripts
./demo-sepolia.sh
```

## Account Roles

For a complete test, you need:

1. **Deployer/Batcher** (1 account)
   - Deploys contracts
   - Runs batcher to publish settlements
   - Needs: ETH for gas

2. **Oracles** (1-4 accounts)
   - Submit price reports
   - Need: ETH for gas + 1 ETH bond each
   - Set: `ORACLE_0_PRIVATE_KEY`, `ORACLE_1_PRIVATE_KEY`, etc.

3. **Makers** (4+ accounts)
   - Submit buy/sell orders
   - Need: ETH for gas + tokens (DAO/USDC)
   - Set: `MAKER_0_PRIVATE_KEY`, `MAKER_1_PRIVATE_KEY`, etc.

## Quick Setup Script

Here's a complete setup flow:

```bash
# 1. Generate accounts
cd packages/hardhat
yarn hardhat run scripts/generateSepoliaAccounts.ts 6

# 2. Fund accounts with Sepolia ETH (manual step - use faucets)
# Copy addresses from sepolia-accounts.json and request from faucets

# 3. Set environment variables (copy from generated output)
export NETWORK=sepolia
export DEPLOYER_PRIVATE_KEY=0x...  # First account
export ORACLE_0_PRIVATE_KEY=0x...  # Second account
export ORACLE_1_PRIVATE_KEY=0x...  # Third account
export MAKER_0_PRIVATE_KEY=0x...   # Fourth account
export MAKER_1_PRIVATE_KEY=0x...   # Fifth account
export MAKER_2_PRIVATE_KEY=0x...   # Sixth account

# 4. Deploy contracts
yarn deploy --network sepolia

# 5. Mint tokens to accounts
yarn hardhat run scripts/mintTokensSepolia.ts --network sepolia

# 6. Run demo
cd ../nextjs/scripts
./demo-sepolia.sh
```

## Troubleshooting

**"Insufficient funds" error:**
- Make sure accounts have Sepolia ETH (not mainnet ETH)
- Check balances: https://sepolia.etherscan.io/

**"Private key not found" error:**
- Make sure environment variables are exported
- Check that private keys start with `0x`
- Verify NETWORK=sepolia is set

**"Contracts not deployed" error:**
- Run `yarn deploy --network sepolia` first
- Check deployments/sepolia/ directory exists

**"Cannot mint tokens" error:**
- Make sure deployer account has tokens (from deployment)
- Check deployer has ETH for gas
- Verify contract addresses are correct

## Security Notes

⚠️ **NEVER:**
- Commit private keys to git
- Share private keys publicly
- Use mainnet private keys for testing
- Use accounts with real funds for testing

✅ **ALWAYS:**
- Use testnet accounts for testing
- Keep private keys in `.env` files (add to `.gitignore`)
- Use separate accounts for different roles
- Verify you're on Sepolia testnet before transactions

