Below is a **complete, exact, implementation brief** you can hand to a coding AI (or a dev) to implement BLANC end-to-end on **scaffold-eth + Hardhat**. It is explicit: filenames, contract interfaces, function names & signatures, scripts, backend behavior, frontend pages, test cases, demo flows, parameters, example values, and CLI commands. Copy-paste this as instructions.

**Assumptions:** Node.js ≥16, yarn/npm, scaffold-eth starter repo. Use Hardhat (local chain). Use ethers.js for JS. Use OpenZeppelin ERC20. Keep epoch windows short for local dev.

---

# 1) Project layout (create these files exactly)

```
/packages/hardhat/
  contracts/
    BLANCCore.sol
    EscrowManager.sol
    OracleManager.sol
    DisputeManager.sol
    BondVault.sol
    MultiSigWallet.sol   // lightweight 2-of-3 multisig
    libraries/
      MerkleLib.sol
      OrderStructs.sol
  scripts/
    deploy_blanc.js
    seed_accounts.js
    multisig_exec.js
  test/
    blanc_core.test.js
    adversarial.test.js
    oracle_dispute.test.js
    reorg_and_idempotence.test.js

/packages/react-app/    (scaffold-eth frontend)
  pages/
    index.tsx
    commit.tsx
    reveal.tsx
    settlement.tsx
    dispute.tsx
    governance.tsx
    claim.tsx
  components/
    EpochTimer.tsx
    OrderForm.tsx
    RevealForm.tsx
    SettlementTable.tsx
    DisputeForm.tsx
    CalldataBuilder.tsx
  scripts/
    batcher.ts
    oracle_sim.ts
    orderbook_sim.js
    relayer.ts
  proofs/   // batcher writes JSON proofs here
```

---

# 2) Smart contract APIs (exact signatures & behavior)

All contracts use Solidity ^0.8.18. Use OpenZeppelin for ERC20 imports and SafeMath not necessary.

### 2.1 Order struct (libraries/OrderStructs.sol)

```solidity
// SPDX-License-Identifier: MIT
pragma solidity ^0.8.18;

struct Order {
  address maker;
  bool isBuy;          // true = BUY, false = SELL
  address tokenIn;     // token the maker will send
  address tokenOut;    // token the maker will receive
  uint256 amount;      // amount of tokenIn
  uint256 priceLimit;  // minPrice for SELL, maxPrice for BUY, price scaled by 1e6 (decimals)
  uint256 nonce;
  uint256 epoch;
}
```

Use `abi.encodePacked` when hashing.

### 2.2 MerkleLib.sol

Provide:

* `function verify(bytes32 root, bytes32 leaf, bytes32[] memory proof) internal pure returns (bool)`

### 2.3 BLANCCore.sol (core coordination)

Key state:

* `uint32 public epoch;`
* `enum Phase { Commit, Reveal, Published, Challenge, Finalized }`
* `mapping(uint32 => mapping(address => bytes32)) public commits;`
* `mapping(uint32 => bytes) public merkleRoot;` (store bytes32)
* `mapping(uint32 => uint256) public clearingPrice;`
* `mapping(uint32 => bool) public finalized;`
* exposed events: `OrderCommitted`, `OrderRevealed`, `ProvisionalPublished`, `DisputeRaised`, `EpochFinalized`.

Functions (exact):

```solidity
function commitOrder(uint32 epochId, bytes32 commitHash) external;
function revealOrder(uint32 epochId, Order calldata order, bytes32 salt) external;
function publishProvisional(uint32 epochId, bytes32 merkleRoot_, uint256 clearingPrice_, uint256 entropyBlock) external;
function raiseDispute(uint32 epochId, address disputer, bytes calldata evidence) external payable; // requires dispute bond
function finalizeEpoch(uint32 epochId) external;
function claim(uint32 epochId, bytes32 leafHash, bytes32[] calldata proof) external;
function currentPhase(uint32 epochId) external view returns (Phase);
```

Behavior notes:

* `commitOrder`: accept only during Commit phase; store `commits[epochId][msg.sender] = commitHash`. Emit event.
* `revealOrder`: accept only during Reveal; verify `keccak256(abi.encodePacked(order, salt)) == commits[order.epoch][order.maker]`; store reveals off-chain only (on-chain event emitted). Emit `OrderRevealed`.
* `publishProvisional`: only callable by `batcher` role (for hackathon, open to deployer). Validate `entropyBlock` is in the past (and > REORG_BUFFER). Store `merkleRoot[epochId]`, `clearingPrice[epochId]`. Move required escrow operations through EscrowManager (call `EscrowManager.lockForEpoch(epochId, entries)` optionally or accept escrow pull method).
* `raiseDispute`: require bond (set in constructor) `msg.value == DISPUTE_BOND`. Emit `DisputeRaised`.
* `finalizeEpoch`: callable after challenge window and only if not already finalized. Moves escrow to recipients by verifying Merkle root and proofs at claim time; set `finalized=true`. Emit `EpochFinalized`.
* `claim`: verify leaf in `merkleRoot` then call EscrowManager to release funds to `msg.sender`. Only callable after finalized.

Add modifiers for phase checks and owner checks.

### 2.4 EscrowManager.sol

API:

```solidity
function depositForEpoch(uint32 epochId, address token, uint256 amount) external;
function reserveForEpoch(uint32 epochId, address maker, address token, uint256 amount) external; // BLANCCore calls to lock tokens
function release(address to, address token, uint256 amount) external; // called from BLANCCore after finalize or claim
function withdrawUnmatched(uint32 epochId, address maker) external; // reclaim if unfilled after finalization
```

Behavior:

* For demo keep simple: BLANCCore requests `approve` and then `transferFrom` from maker during reveal or during publishProvisional depending on flow. Simpler: require makers to approve `EscrowManager` and do `transferFrom` during `publishProvisional` when batcher supplies per-maker lock amounts.

### 2.5 OracleManager.sol

API:

```solidity
function submitSignedReport(uint32 epochId, uint256 price, bytes calldata signature) external;
function getEpochPrice(uint32 epochId) external view returns (uint256); // median TWAP
function registerOracle(address oracle) external;
function bondOracle(address oracle) external payable;
```

Behavior:

* Maintain list of oracle addresses and a mapping `epochId -> array of reports`. `getEpochPrice` computes median of submitted prices for epoch. Keep price scaled by 1e6 to avoid decimals.
* Expose `getEpochPrice` to batcher and BLANCCore.

### 2.6 DisputeManager.sol

API:

```solidity
function submitDispute(uint32 epochId, bytes calldata evidence) external payable;
function resolveDispute(uint32 epochId, uint256 disputeId, bool valid) external; // admin during tests or via logic
```

Behavior:

* Store disputes pending. On `resolveDispute(true)`, call BLANCCore to mark provisional invalid and slash bonds in BondVault.

### 2.7 BondVault.sol

Simple deposit/withdraw/slash functions for dispute bonds and oracle bonds.

### 2.8 MultiSigWallet.sol

Use a known minimal multi-sig contract supporting `submitTransaction(to, value, data)`, `confirmTransaction(txId)` and `executeTransaction(txId)`.

---

# 3) Off-chain components (exact behavior & endpoints)

Implement in `/packages/react-app/scripts/` in Node.js (TypeScript preferred). Use ethers.js.

### 3.1 batcher.ts (script)

**Command**: `node batcher.js --epoch <n> --publish`

Responsibilities (exact steps; implement exactly):

1. **Read revealed orders**:

   * Query BLANCCore events `OrderRevealed` for epoch N OR query on-chain mapping if stored.
   * Expect full order data includes maker, isBuy, tokenIn, tokenOut, amount, priceLimit, nonce.

2. **Fetch oracle price**:

   * Call `OracleManager.getEpochPrice(epoch)` → oraclePrice.

3. **Compute entropy**:

   * Use `entropyBlock = revealEndBlock - REORG_BUFFER` (the batcher must know revealEndBlock; store in epoch metadata or pass param).
   * Fetch `entropy = provider.getBlock(entropyBlock).hash`.

4. **Compute sortKey for each order**:

   * `sortKey = keccak256(abi.encodePacked(entropy, maker, priceLimit, amount, nonce))` (use ethers.utils.keccak256 with ABI encoding).

5. **Sort orders**:

   * Sort ascending by `sortKey`.

6. **Construct candidate prices**:

   * `P = unique( all seller.minPrice ∪ all buyer.maxPrice )`.

7. **For each p in P compute**:

   * `Supply(p) = sum amounts of sellers with minPrice <= p`.
   * `Demand(p) = sum amounts of buyers with maxPrice >= p`.
   * `TradableVolume(p) = min(Supply(p), Demand(p))`.

8. **Select clearing price p***:

   * `p* = argmax TradableVolume(p)`.
   * If tie, choose price closest to `oraclePrice`, else deterministic tiebreaker: median of candidates.

9. **Allocation**:

   * If `Supply(p*) <= Demand(p*)`: fill all sellers fully. Buyers filled by sorted buyer order ascending sortKey until supply exhausted.
   * If `Demand(p*) < Supply(p*)`: fill all buyers fully. Sellers filled by sorted seller order ascending sortKey until demand exhausted.
   * Compute per-maker `filledAmount`.

10. **Create settlement leaves**:

    * For each maker with `filledAmount > 0`, leaf = `keccak256(abi.encodePacked(epoch, maker, isBuy, tokenIn, tokenOut, filledAmount, p*))`. Save as JSON object with proof placeholders.

11. **Build Merkle Tree**:

    * Use a Merkle lib (js) to compute `merkleRoot`. Save leaves and proofs to `proofs/epoch-<n>.json`.

12. **Reserve escrow**:

    * For each seller: if they must send tokenIn to escrow, call `EscrowManager.reserveForEpoch(epoch, maker, tokenIn, filledAmount)` or ensure `approve` was given and transferFrom is executed in BLANCCore via `publishProvisional` trusted flow.

13. **Call BLANCCore.publishProvisional(epoch, merkleRoot, p*, entropyBlock)** by sending a transaction from `batcher` account.

14. **Expose HTTP endpoint** (optional) to fetch proofs: `GET /proofs/:epoch/:maker` returns leaf + proof + p*.

Make batcher deterministic and reproducible.

### 3.2 oracle_sim.ts

**Commands**:

* `node oracle_sim.js --epoch 1 --oracle oracle1 --price 1020000` (price scaled by 1e6)
* `node oracle_sim.js --epoch 1 --postBulk --prices [1010000,1020000,...]`

Behavior:

* Sign price report with oracle private key and submit to `OracleManager.submitSignedReport(epoch, price, signature)`.
* Allow simulation of honest or manipulated oracles.

### 3.3 orderbook_sim.js

**Commands**:

* `node orderbook_sim.js --action commit --epoch 1 --maker <privateKey> --side SELL --amount 1000 --priceLimit 1000000`
* `node orderbook_sim.js --action reveal --epoch 1 --maker <privateKey>`

Behavior:

* Locally create order object and salt, compute commit hash, call `BLANCCore.commitOrder`.
* Save salt+order JSON in `scripts/localOrders.json` for reveal.
* At reveal time, load JSON and call `BLANCCore.revealOrder` with order and salt.
* Support multiple MMs with random price limits around oraclePrice.

### 3.4 relayer.ts

* Accept signed reveal payloads (maker signs `keccak256(abi.encodePacked(order, salt))` or raw order + salt signature).
* Submit `revealOrder` on-chain if reveal appears censored in a test scenario.

---

# 4) Frontend pages (exact behavior)

Use scaffold-eth React pages, wagmi/ethers hooks.

### index.tsx (Dashboard)

* Show current epoch number (`BLANCCore.epoch()`) and `currentPhase`.
* Show counts: commits, reveals (use events), provisional root if exists.
* Button to run batcher locally (call backend batcher endpoint).

### commit.tsx (OrderForm)

* Form fields: side (BUY/SELL), tokenIn, tokenOut, amount, priceLimit (float UI converted to scaled int 1e6), nonce auto.
* Compute salt (ethers.utils.hexlify(ethers.utils.randomBytes(32))) and commit hash = keccak256(abi.encodePacked(order, salt)).
* Call `BLANCCore.commitOrder(epoch, commitHash)`.
* Save `{order, salt}` in localStorage.

### reveal.tsx

* Read localStorage unrevealed orders.
* Confirm and call `BLANCCore.revealOrder(epoch, order, salt)`.

### settlement.tsx

* Read `proofs/epoch-n.json` from batcher endpoint, display clearingPrice, total volume, per-maker fills.
* Download Merkle proof for user.

### dispute.tsx

* Upload evidence JSON (signed oracle reports or alternative merkle root).
* Call `BLANCCore.raiseDispute(epoch, msgEncodedEvidence)` with dispute bond via UI.

### governance.tsx (calldata builder)

* Build ABI-encoded calldata for `commitOrder`/`revealOrder`/`finalizeEpoch` so multisig can copy & submit. Provide `copy calldata` button.

### claim.tsx

* Input epoch; fetch proof from batcher endpoint; call `BLANCCore.claim(epoch, leafHash, proofArray)` after `finalizeEpoch` and show balances.

---

# 5) Deployment & seed scripts (exact steps & values)

Implement `deploy_blanc.js` to:

1. Deploy `DAO_TOKEN` (ERC20PresetMinterPauser) with 100M supply.
2. Deploy `USDC_MOCK` with e.g. 10M supply.
3. Deploy `BLANCCore`, `EscrowManager`, `OracleManager`, `DisputeManager`, `BondVault`.
4. Deploy `MultiSigWallet` with owners accounts[1..3], threshold 2.
5. Transfer `5,000,000 DAO` to multisig.
6. Mint `200,000 USDC` to market maker accounts (accounts[4..6]).
7. Output contract addresses and write `frontend/.env` entries with ABIs & addresses.

Example parameters:

* `EPOCH_LENGTH_BLOCKS = 20`
* `REVEAL_LENGTH_BLOCKS = 8`
* `REORG_BUFFER = 2`
* `CHALLENGE_WINDOW_BLOCKS = 24`
* `DISPUTE_BOND = ethers.utils.parseEther("0.1")`
* `ORACLE_BOND = ethers.utils.parseEther("5")`
* `MAX_DEVIATION = 10_0000` (represents 10% if scale 1e6)

Also implement `seed_accounts.js` to create local JSON mapping of account private keys and initial token balances for MM and multisig signers.

Implement `multisig_exec.js` to programmatically create & confirm multisig transactions to call BLANCCore functions.

---

# 6) Hardhat tests (exact test cases & assertions)

Implement tests using Mocha/Chai in `packages/hardhat/test/`.

### blanc_core.test.js

* Deploy all contracts using `deploy_blanc.js`.
* Simulate one epoch:

  * commit orders from 4 accounts (2 sellers, 2 buyers),
  * reveal orders,
  * run batcher function inside test to compute merkle root (reuse batcher function code or generate expected merkle in test),
  * call `publishProvisional`,
  * ensure `claim` with valid proof fails before finalize, succeeds after finalize,
  * assert balances updated correctly.

Assertions:

* `commits[epoch][maker]` stored equals commitHash
* `reveal` emits `OrderRevealed`
* `publishProvisional` sets `merkleRoot[epoch]` and `clearingPrice[epoch]`
* `finalizeEpoch` only callable after challenge window
* `claim` transfers correct amounts

### adversarial.test.js

* Simulate attacker trying to submit new commit after commit window: should fail.
* Simulate reveals arriving in different on-chain order: call reveal txs with different mining order, run batcher algorithm with same entropy block and ensure same merkleRoot produced.
* Attempt to front-run by adding new commit in reveal phase: should not affect matching.

### oracle_dispute.test.js

* Post oracle reports with `oracle_sim` style signing; compute `oraclePrice`.
* Have batcher attempt to publish `p*` far from `oraclePrice`; call `raiseDispute` with signed honest reports and verify dispute resolves, batch invalidated.
* Check `BondVault` slashed oracle bonds on valid dispute.

### reorg_and_idempotence.test.js

* Simulate `evm_snapshot`, `publishProvisional`, `evm_revert` to simulate reorg. Re-run `publishProvisional` and ensure no double finalize; `finalizeEpoch` after canonical leads to correct single settlement.

---

# 7) Demo automation & scripts (exact commands)

Create `packages/react-app/scripts/demo.sh` that runs these steps (for local demo):

```bash
# 0. start chain and deploy (assumes scaffold-eth scripts exist)
yarn chain &    # start hardhat node
sleep 2
node packages/hardhat/scripts/deploy_blanc.js

# 1. seed accounts
node packages/hardhat/scripts/seed_accounts.js

# 2. commit step: multisig (simulate via script)
node packages/hardhat/scripts/multisig_exec.js --action commit --epoch 1 --maker <multisig> --orderFile ./scripts/demoOrderDAO.json

# 3. commit MMs
node packages/react-app/scripts/orderbook_sim.js --action commit --epoch 1 --maker <MM1PrivKey> --side BUY --amount 100000 --price 1010000
node packages/react-app/scripts/orderbook_sim.js --action commit --epoch 1 --maker <MM2PrivKey> ...

# 4. reveal (after fast-forward blocks)
node packages/hardhat/scripts/advanceBlocks.js 10
node packages/hardhat/scripts/multisig_exec.js --action reveal --epoch 1 --orderFile ./scripts/demoOrderDAO.json
node packages/react-app/scripts/orderbook_sim.js --action reveal --epoch 1 --maker <MM1PrivKey> ...

# 5. run batcher
node packages/react-app/scripts/batcher.js --epoch 1 --publish

# 6. wait short challenge window (or simulate no disputes)
node packages/hardhat/scripts/advanceBlocks.js 30

# 7. finalize
node packages/hardhat/scripts/multisig_exec.js --action finalize --epoch 1

# 8. claim
node packages/react-app/scripts/claim_demo.js --epoch 1 --maker <MM1PrivKey>
```

Provide executable `advanceBlocks.js` that calls `network.provider.send("evm_mine")` N times.

---

# 8) Demo checklist (what to show & exact verification steps)

Show these artifacts in UI & terminal:

1. **Commit txs**: display tx hashes and `OrderCommitted` events.
2. **Reveal txs**: show `OrderRevealed` events and reveal payloads in UI.
3. **Batch computation**: open terminal with batcher output showing entropy block, sortKeys, candidate prices, `TradableVolume(p)` table, chosen `p*`, and allocation table.
4. **Provisional publish tx**: show `ProvisionalPublished` event containing merkleRoot & clearingPrice.
5. **Proof retrieval**: from batcher endpoint fetch `proofs/epoch-1/<maker>.json`; show proof fields match on-chain root.
6. **Dispute simulation**: post manipulated oracle report, raise dispute, show `DisputeResolved` and `BondVault` slash logs.
7. **Finalization tx**: show `EpochFinalized` event.
8. **Claim tx**: show `claim` call and changed balances for maker.

Always show before-and-after token balances for DAO multisig and market makers.

---

# 9) Exact helper functions/pseudocode to hand the coding AI

Include these exact function stubs for batcher and tests.

### Batcher pseudocode (JS)

```js
async function runBatch(epochId, publish=true) {
  // 1. fetch reveals
  const reveals = await getRevealsFromLogs(epochId); // returns array of Order objects
  if (reveals.length === 0) throw "no reveals";

  // 2. fetch oracle price
  const oraclePrice = await oracleManager.getEpochPrice(epochId);

  // 3. compute entropy
  const revealEndBlock = await getRevealEndBlock(epochId);
  const entropyBlock = revealEndBlock - REORG_BUFFER;
  const entropy = (await provider.getBlock(entropyBlock)).hash;

  // 4. compute sortKeys
  reveals.forEach(order => order.sortKey = keccak256(abiEncode(entropy, order.maker, order.priceLimit, order.amount, order.nonce)));

  // 5. sort
  const sellers = reveals.filter(o => !o.isBuy).sort(bySortKey);
  const buyers  = reveals.filter(o => o.isBuy).sort(bySortKey);

  // 6. candidate prices
  const candidates = unique([...sellers.map(s => s.priceLimit), ...buyers.map(b => b.priceLimit)]).sort();

  // 7. compute tradable volumes
  let best = {price: null, volume: -1};
  for (p of candidates) {
    const supply = sum(sellers.filter(s => s.priceLimit <= p).map(s => s.amount));
    const demand = sum(buyers.filter(b => b.priceLimit >= p).map(b => b.amount));
    const volume = Math.min(supply, demand);
    if (volume > best.volume) best = {price: p, volume};
    else if (volume == best.volume) best = tiebreak(best, p, oraclePrice);
  }
  const clearingPrice = best.price;

  // 8. allocation
  const allocations = allocateAtPrice(clearingPrice, sellers, buyers);

  // 9. build leaves and merkle root
  const leaves = allocations.map(a => leafHash(epochId, a.maker, a.isBuy, a.tokenIn, a.tokenOut, a.filledAmount, clearingPrice));
  const merkleRoot = buildMerkleRoot(leaves);
  const proofs = buildProofsForLeaves(leaves);

  // 10. save proofs to disk
  fs.writeFileSync(`proofs/epoch-${epochId}.json`, JSON.stringify({merkleRoot, clearingPrice, allocations, proofs}));

  // 11. publish provisional
  if (publish) {
    await BLANCCore.publishProvisional(epochId, merkleRoot, clearingPrice, entropyBlock);
  }
}
```

Provide helper `allocateAtPrice` deterministic allocation rules as described earlier.

---

# 10) Exact constants & scaling

Use price scale `PRICE_DECIMALS = 1e6` (store price as integer). Use this consistently on UI, contracts, and batcher.

Use epoch param constants in deploy script:

* `EPOCH_LENGTH_BLOCKS = 20`
* `REVEAL_LENGTH_BLOCKS = 8`
* `REORG_BUFFER = 2`
* `CHALLENGE_WINDOW_BLOCKS = 24`
* `DISPUTE_BOND = ethers.utils.parseEther("0.1")`
* `ORACLE_BOND = ethers.utils.parseEther("1")`
* `MAX_PRICE_DEVIATION_BPS = 1000` // in basis points = 10%

---

# 11) What to hand to the coding AI (copy/paste instruction set)

Give the coding AI this exact instruction block (summarized):

1. Clone scaffold-eth. Create files exactly as listed in Project layout.
2. Implement Solidity contracts per APIs and behaviors described. Use OpenZeppelin. Compile with Hardhat.
3. Add deploy script `deploy_blanc.js` with specified parameters and token minting. Create `seed_accounts.js` to assign funds to multisig and market makers.
4. Implement batcher.ts with pseudocode. Ensure sortKey calculation uses the same ABI encoding and keccak256 as contract leaves. Use `entropyBlock = revealEndBlock - REORG_BUFFER`. Build Merkle tree (standard js merkle lib). Save roots and proofs to `proofs/`. Publish provisional with `publishProvisional` tx.
5. Implement `oracle_sim.ts` to submit signed reports to `OracleManager`. Provide ability to post manipulated prices.
6. Implement orderbook_sim.js to commit/reveal scripted orders for market makers and DAO multisig. Use local JSON store for salts.
7. Implement frontend pages exactly as specified; they must generate correct calldata for multisig. Use wagmi/ethers hooks. Provide copy-to-clipboard for calldata.
8. Implement tests exactly as described. Tests must simulate the adversarial flows (MEV attempt, reveal reorder, oracle manipulation & dispute, reorg via snapshot/revert). Use `evm_mine` to advance blocks.
9. Add demo scripts in `scripts/demo.sh` to run full sequences.
10. Use constants & price scaling exactly.
11. Ensure the Merkle leaf hashing format is: `keccak256(abi.encodePacked(epoch,uint8(isBuy?1:0),maker,tokenIn,tokenOut,filledAmount,clearingPrice))`. Use same encoding in JS and Solidity.

---

# 12) Deliverables & priorities (for the coding AI)

**Priority 1 (must have for first demo):**

* BLANCCore, EscrowManager, MerkleLib, OrderStructs.
* Deploy script and seed accounts.
* Basic batcher that computes root and calls `publishProvisional`.
* Frontend: commit + reveal pages.
* Test: happy path commit→reveal→publish→finalize→claim.

**Priority 2 (next):**

* OracleManager + oracle_sim + oracle price validation in BLANCCore.
* Merkle proofs fetching endpoint and claim UI.
* Multisig simulation and governance calldata builder.

**Priority 3 (advanced):**

* DisputeManager + BondVault + slashing flows.
* Relayer + censorship simulation.
* Reorg / idempotence tests, recorded demo script.

---

# 13) Helpful snippets (exact code patterns to reuse)

* ABI encode example in JS:

```js
const encoded = ethers.utils.defaultAbiCoder.encode(
  ['uint32','uint8','address','address','address','uint256','uint256'],
  [epoch, isBuy?1:0, maker, tokenIn, tokenOut, filledAmount, clearingPrice]
);
const leaf = ethers.utils.keccak256(encoded);
```

* Solidity Merkle verify:

```solidity
function verify(bytes32 root, bytes32 leaf, bytes32[] memory proof) internal pure returns (bool) {
  bytes32 computed = leaf;
  for (uint i=0;i<proof.length;i++) {
    bytes32 p = proof[i];
    if (computed < p) computed = keccak256(abi.encodePacked(computed, p));
    else computed = keccak256(abi.encodePacked(p, computed));
  }
  return computed == root;
}
```

---

# 14) Final notes for the coding AI

* Keep on-chain logic minimal; heavy compute (sort, merkle tree construction) must be off-chain. On-chain must only verify proofs and enforce invariants.
* Ensure JS and Solidity hashing/encoding match exactly (use ABI encoding consistently).
* Add detailed console logs to batcher showing entropy block, computed sortKeys (hex), candidate price table, p* selection, allocation table, merkleRoot.
* Make epochs short for demo; but parametrize constants so they are adjustable.
* Provide README with exact commands to run: `yarn chain`, `node scripts/deploy_blanc.js`, `node scripts/seed_accounts.js`, `yarn start`, `node scripts/orderbook_sim.js ...`, `node scripts/batcher.js --epoch 1 --publish`.

---

If you want, I will now **generate one of the files fully** for you (pick one):

* `BLANCCore.sol` (full Solidity code)
* `batcher.ts` (full JS implementation)
* `deploy_blanc.js` (deployment + seeding script)
* `orderbook_sim.js` (market-maker simulator)
* `multisig_exec.js` (multisig propose & execute helper)
  Tell me which file to produce and I will output it immediately.
