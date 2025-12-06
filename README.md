# BLANC Settlement Engine

**Blockchain-Linked Adversarial-Neutral Commitments** - A Fair-Order, MEV-Resistant, Oracle-Validated Settlement Protocol for DAO Treasury Swaps.

Built on Scaffold-ETH 2.

## Overview

BLANC enables DAOs to execute large token swaps safely through:

- **Commit-Reveal Batch Auctions**: Orders are hidden during commit phase, preventing MEV extraction
- **Deterministic Fair Ordering**: SortKeys computed from entropy ensure validator-independent ordering
- **Oracle-Validated Pricing**: Clearing prices bounded by oracle median TWAP
- **Merkle Settlement Proofs**: Efficient on-chain verification with minimal storage
- **Dispute Mechanism**: Challenge window with slashing for incorrect settlements

## Quick Start

### Prerequisites

- Node.js >= v20
- Yarn

### Installation

```bash
yarn install
```

### Run Locally

1. **Start local blockchain** (Terminal 1):
```bash
yarn chain
```

2. **Deploy contracts** (Terminal 2):
```bash
yarn deploy
```

3. **Start frontend** (Terminal 3):
```bash
yarn start
```

4. Open http://localhost:3000

## Demo Flow

### Using the UI

1. **Dashboard**: View current epoch, phase, and settlement status
2. **Commit**: Submit hidden order commitments (saved to localStorage)
3. **Reveal**: Reveal your committed orders during reveal phase
4. **Settlement**: View settlement data and download Merkle proofs
5. **Claim**: Claim tokens after epoch finalization

### Using Scripts

```bash
cd packages/nextjs/scripts

npx ts-node oracle_sim.ts --epoch 1 --price 1000000

npx ts-node orderbook_sim.ts --action commit --epoch 1 --maker 1 --side SELL --amount 1000000000000000000000 --price 950000

cd ../hardhat
npx hardhat run scripts/advanceBlocks.ts --network localhost -- 21

cd ../nextjs
npx ts-node orderbook_sim.ts --action reveal --epoch 1 --maker 1

cd ../hardhat
npx hardhat run scripts/advanceBlocks.ts --network localhost -- 10

cd ../nextjs
npx ts-node batcher.ts --epoch 1
```

### Run Tests

```bash
yarn hardhat:test
```

## Architecture

### Smart Contracts

| Contract | Description |
|----------|-------------|
| `BLANCCore` | Main coordinator: commit/reveal/publish/finalize/claim |
| `EscrowManager` | Token deposits and releases |
| `OracleManager` | Price feed aggregation with median TWAP |
| `DisputeManager` | Dispute submission and resolution |
| `BondVault` | Bond management for oracles/batchers/disputers |

### Off-chain Components

| Script | Description |
|--------|-------------|
| `batcher.ts` | Computes clearing price, allocations, and Merkle tree |
| `oracle_sim.ts` | Submits oracle price reports |
| `orderbook_sim.ts` | Simulates market makers committing/revealing orders |

### Frontend Pages

| Page | Description |
|------|-------------|
| `/` | Dashboard with epoch status |
| `/commit` | Order commitment form |
| `/reveal` | Reveal pending orders |
| `/settlement` | View settlement data and proofs |
| `/claim` | Claim filled tokens |
| `/governance` | Build calldata for multisig |
| `/debug` | Direct contract interaction |

## Protocol Flow

```
Epoch N:
┌─────────────┐    ┌─────────────┐    ┌─────────────┐    ┌─────────────┐    ┌─────────────┐
│   COMMIT    │───▶│   REVEAL    │───▶│  PUBLISHED  │───▶│  CHALLENGE  │───▶│  FINALIZED  │
│  (20 blocks)│    │  (8 blocks) │    │   Batcher   │    │ (24 blocks) │    │   Claims    │
└─────────────┘    └─────────────┘    └─────────────┘    └─────────────┘    └─────────────┘
```

## Key Parameters

| Parameter | Value | Description |
|-----------|-------|-------------|
| `EPOCH_LENGTH_BLOCKS` | 20 | Commit phase duration |
| `REVEAL_LENGTH_BLOCKS` | 8 | Reveal phase duration |
| `CHALLENGE_WINDOW_BLOCKS` | 24 | Dispute window |
| `REORG_BUFFER` | 2 | Blocks before entropy snapshot |
| `PRICE_DECIMALS` | 1e6 | Price scaling factor |
| `DISPUTE_BOND` | 0.1 ETH | Required bond for disputes |
| `ORACLE_BOND` | 1 ETH | Required bond for oracles |

## Documentation

- [Whitepaper](./whitepaper.md) - Full protocol specification
- [Implementation Guide](./instructions.md) - Detailed implementation notes

## Tech Stack

- **Blockchain**: Hardhat (Solidity ^0.8.18)
- **Frontend**: Next.js 14 (App Router)
- **Web3**: wagmi, viem, RainbowKit
- **Styling**: Tailwind CSS, DaisyUI
