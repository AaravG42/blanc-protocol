# Quick Fix Guide for Sepolia Demo Errors

## Issues Found and Solutions

### Issue 1: Missing Environment Variables

**Error:** `No private key found for maker index X`

**Solution:** Set all required environment variables before running the demo:

```bash
# Set network
export NETWORK=sepolia

# Set deployer/batcher key (use the account that deployed contracts)
export DEPLOYER_PRIVATE_KEY=your_deployer_private_key_here

# Set oracle keys (at least one, can reuse deployer)
export ORACLE_0_PRIVATE_KEY=your_oracle_0_private_key_here
# Optional: more oracles
export ORACLE_1_PRIVATE_KEY=your_oracle_1_private_key_here

# Set maker keys (for order submission - need at least 4)
export MAKER_0_PRIVATE_KEY=your_maker_0_private_key_here
export MAKER_1_PRIVATE_KEY=your_maker_1_private_key_here
export MAKER_2_PRIVATE_KEY=your_maker_2_private_key_here
export MAKER_3_PRIVATE_KEY=your_maker_3_private_key_here
export MAKER_4_PRIVATE_KEY=your_maker_4_private_key_here

# Optional: RPC URL override
export SEPOLIA_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/YOUR_KEY
export ALCHEMY_API_KEY=your_alchemy_key
```

### Issue 2: Insufficient Funds for Gas

**Error:** `insufficient funds for gas * price + value: have 1 want 36711942392`

**Solution:** Fund your accounts with Sepolia ETH:

1. Get Sepolia ETH from faucets:
   - https://sepoliafaucet.com/
   - https://faucet.quicknode.com/ethereum/sepolia
   - https://www.alchemy.com/faucets/ethereum-sepolia

2. Send ETH to the account that needs to execute transactions:
   - Deployer account (for resetEpochStart)
   - Oracle accounts (for submitting reports)
   - Maker accounts (for committing/revealing orders)

**Minimum recommended:** 0.1 ETH per account

### Issue 3: Wrong Contract Address / Network

**Error:** Contract address `0xDc64a140...` (localhost) instead of Sepolia address

**Solution:** This is fixed in the updated scripts. Make sure:
1. `NETWORK=sepolia` is set
2. Contracts are deployed to Sepolia: `yarn deploy --network sepolia`
3. Scripts will automatically use Sepolia deployments

### Issue 4: Oracle Already Reported

**Error:** `Already reported`

**Solution:** This is normal if you've already submitted a report for this epoch. The script now checks and skips if already reported. To submit for a new epoch, increment the epoch number:

```bash
yarn exec tsx scripts/oracle_sim.ts --epoch 2 --price 1000000 --oracle 0
```

## Complete Setup Steps

### Step 1: Generate Accounts (if needed)

```bash
cd packages/hardhat
yarn hardhat run scripts/generateSepoliaAccounts.ts 6
```

This creates 6 accounts. Copy the private keys shown.

### Step 2: Fund Accounts

1. Copy addresses from `sepolia-accounts.json` or from the generate script output
2. Request Sepolia ETH from faucets for each address
3. Wait for confirmations

### Step 3: Set Environment Variables

Create a `.env.local` file in the project root or export them:

```bash
export NETWORK=sepolia
export DEPLOYER_PRIVATE_KEY=0x...  # From generate script or your wallet
export ORACLE_0_PRIVATE_KEY=0x...   # Can be same as deployer
export MAKER_0_PRIVATE_KEY=0x...    # Account 1
export MAKER_1_PRIVATE_KEY=0x...    # Account 2  
export MAKER_2_PRIVATE_KEY=0x...    # Account 3
export MAKER_3_PRIVATE_KEY=0x...    # Account 4
```

**Or** if you're using the encrypted key from deploy:

The deploy script uses `DEPLOYER_PRIVATE_KEY_ENCRYPTED`. For the mint script, you can either:
- Use the same encrypted key (it will prompt for password)
- Or set `DEPLOYER_PRIVATE_KEY` directly with the plain private key

### Step 4: Deploy Contracts (if not done)

```bash
yarn deploy --network sepolia
```

### Step 5: Mint Tokens to Accounts

```bash
cd packages/hardhat
yarn hardhat run scripts/mintTokensSepolia.ts --network sepolia
```

This will:
- Prompt for password if using encrypted key
- Mint tokens to accounts listed in `sepolia-accounts.json`
- Or use `MINT_TO_ADDRESSES` env var (comma-separated)

### Step 6: Run Demo

```bash
cd packages/nextjs/scripts
./demo-sepolia.sh
```

## Troubleshooting

### "No private key found"

- Check that environment variables are exported: `echo $MAKER_1_PRIVATE_KEY`
- Make sure `NETWORK=sepolia` is set
- Verify private keys start with `0x`

### "Insufficient funds"

- Check balance on Sepolia: https://sepolia.etherscan.io/address/YOUR_ADDRESS
- Request more ETH from faucets
- Make sure you're using Sepolia ETH, not mainnet ETH

### "Contract not found" or wrong address

- Verify contracts deployed: `ls packages/hardhat/deployments/sepolia/`
- Check `NETWORK=sepolia` is set
- Redeploy if needed: `yarn deploy --network sepolia`

### "Already reported" for oracle

- This is normal if you've already submitted for this epoch
- Use a different epoch number: `--epoch 2`
- Or wait for next epoch

### Script uses wrong account

- Make sure environment variables are set in the same shell
- Check which account is being used (script will print it)
- Verify the account has the required permissions/tokens

## Quick Test Commands

Test individual components:

```bash
# Test oracle submission
export NETWORK=sepolia
export ORACLE_0_PRIVATE_KEY=0x...
cd packages/nextjs
yarn exec tsx scripts/oracle_sim.ts --epoch 1 --price 1000000 --oracle 0

# Test order commit
export MAKER_1_PRIVATE_KEY=0x...
yarn exec tsx scripts/orderbook_sim.ts --action commit --epoch 1 --maker 1 --side SELL --amount 500000000000000000000 --price 950000

# Test order reveal
yarn exec tsx scripts/orderbook_sim.ts --action reveal --epoch 1 --maker 1

# Test batcher
export DEPLOYER_PRIVATE_KEY=0x...
yarn exec tsx scripts/batcher.ts --epoch 1
```

## Environment Variable Template

Create `.env.local` in project root:

```env
NETWORK=sepolia
DEPLOYER_PRIVATE_KEY=0x...
ORACLE_0_PRIVATE_KEY=0x...
ORACLE_1_PRIVATE_KEY=0x...
MAKER_0_PRIVATE_KEY=0x...
MAKER_1_PRIVATE_KEY=0x...
MAKER_2_PRIVATE_KEY=0x...
MAKER_3_PRIVATE_KEY=0x...
MAKER_4_PRIVATE_KEY=0x...
ALCHEMY_API_KEY=your_key_here
SEPOLIA_RPC_URL=https://eth-sepolia.g.alchemy.com/v2/your_key
```

Then source it:
```bash
source .env.local
```

