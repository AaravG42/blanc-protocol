⭐ BLANC: Blockchain-Linked Adversarial-Neutral Commitments
A Fair-Order, MEV-Resistant, Oracle-Validated Settlement Protocol for DAO Treasury Swaps
Whitepaper v1.0
Abstract

Decentralized Autonomous Organizations (DAOs) routinely perform large asset swaps to diversify treasuries, fund operations, and enter strategic arrangements. Existing execution paths expose these trades to MEV extraction, slippage, price manipulation, and a lack of verifiable guarantees. We present BLANC, a settlement protocol featuring (1) deterministic fair ordering via commit–reveal batch auctions, (2) oracle-validated clearing price selection, (3) partial finality with a dispute window, (4) cryptographic integrity through Merkle commitments, and (5) a clear adversarial threat model. BLANC enables DAOs to execute large swaps safely, without dependence on continuous-time AMMs or centralized OTC desks, and with guarantees robust against malicious validators, oracle manipulation, and strategic traders.

1. Introduction

DAO treasuries collectively hold billions of dollars in ERC-20 tokens.
To fund grants, diversify risk, operate liquidity programs, or finance public goods, DAOs must routinely exchange large quantities of one token for another.

Today, they rely on:

DEX Execution: Transparent orderflow results in frontrunning, sandwiching, and severe slippage from insufficient liquidity.

Centralized OTC Desks: Trust-based execution, opaque pricing, limited recourse, and exposure to MEV during final settlement.

Ad-hoc Peer-to-Peer Swaps: No fairness guarantees, unverifiable pricing, and no dispute mechanism.

These methods fail to provide fair ordering, oracle-aligned pricing, or adversarial safety.
BLANC addresses these gaps by providing a verifiable settlement layer, not a liquidity source, enabling DAOs and counterparties to settle trades safely.

2. Design Goals

Fair Ordering
Execution must be independent of validator ordering or transaction arrival time.

Oracle-Aligned Execution
Settlement price must remain bounded to real market conditions.

Deterministic Settlement
Identical inputs must yield identical outputs.

Partial Finality
Settlements must be reversible during a bounded challenge window.

Adversarial Resistance
Robustness against oracle manipulation, MEV actors, malicious batchers, and strategic traders.

Cryptographic Audibility
Each settlement must be independently verifiable using Merkle proofs.

3. System Overview

BLANC is a batched settlement engine operating in discrete epochs.
Each epoch proceeds through five phases:

Commit Phase – Users submit order hashes; order details remain hidden.

Reveal Phase – Users reveal order details; BLANC validates commit consistency.

Batch & Match Phase – Off-chain batcher deterministically computes the clearing price and settlement allocation.

Challenge Window – Settlement remains provisional; oracle and settlement correctness may be disputed.

Finalization – Upon no valid dispute, settlements are finalized and escrowed tokens are distributed.

BLANC does not provide liquidity; instead, it ensures fair, adversarial-resilient settlement between voluntary participants, including DAOs and market makers.

4. Order Format and Commit–Reveal Scheme

Each order consists of:

maker
side ∈ {BUY, SELL}
tokenIn, tokenOut
amount
priceLimit (minPrice for SELL, maxPrice for BUY)
nonce


To prevent MEV exploitation, BLANC adopts a commit–reveal scheme:

During commit phase, users submit:
commitHash = keccak256(orderData || salt)

During reveal, they submit orderData and salt.

BLANC verifies:

keccak256(revealedOrder || salt) == commitHash


This mechanism ensures:

Intent confidentiality during commit

No trader can adjust their order after observing others

Validators cannot frontrun or reorder meaningful information

5. Deterministic Fair Ordering

Following reveal, BLANC must ensure validators cannot influence order execution.

A deterministic sort key is computed:

sortKey = H(entropy || maker || priceLimit || amount || nonce)


Where:

entropy is derived from a past blockhash sufficiently deep to prevent validator manipulation (reorg-resistant).

The sortKey list determines fixed ordering for both buyers and sellers in allocation decisions.

This removes:

Ordering-based MEV

Censorship-based manipulation

Race conditions from transaction timing

6. Clearing Price Computation

BLANC uses a uniform clearing price batch auction.

6.1 Candidate price set

Consider all distinct price limits:

P = {all seller minPrices} ∪ {all buyer maxPrices}


Each p ∈ P is a potential clearing price.

6.2 Supply and Demand at p

Supply(p) = sum of seller amounts where minPrice ≤ p.

Demand(p) = sum of buyer amounts where maxPrice ≥ p.

TradableVolume(p) = min(Supply(p), Demand(p)).

6.3 Selecting the clearing price

BLANC selects:

p* = argmax_p TradableVolume(p)


If multiple p tie, deterministic tie-breaking is used:

Price nearest oracle median TWAP.

If still tied, median of tied prices.

If still tied, lowest price.

6.4 Example

Given orders:

Sellers:
S1: 100 @ min 1.00
S2: 50 @ min 0.95

Buyers:
B1: 60 @ max 1.10
B2: 140 @ max 1.00

Candidate prices: {0.95, 1.00, 1.10}

p=0.95 → supply=50, demand=200 → volume=50
p=1.00 → supply=150, demand=200 → volume=150  ← maximum
p=1.10 → supply=230, demand=60  → volume=60


Thus clearing price p* = 1.00.

6.5 Allocation Logic

At p*:

If supply < demand, buyers are filled by ascending sortKey priority until supply exhausted.

If demand < supply, sellers are filled by ascending sortKey priority until demand exhausted.

All trades execute at p*.

This ensures fully deterministic, MEV-neutral allocation.

7. Oracle Integration

Min/max limits ensure individual rationality but do not prevent system-level manipulation.

BLANC therefore integrates an oracle layer to guarantee realistic execution.

7.1 Oracle Input

BLANC fetches an epoch-wide price reference:

Median TWAP from multiple sources (Chainlink, Uniswap TWAP, internal price reporters).

Oracle reports are signed and bonded.

7.2 Oracle Validation of Clearing Price

Before accepting provisional settlement, BLANC verifies:

abs(clearingPrice - oraclePrice) ≤ MAX_DEVIATION


This prevents:

Fake clearing prices

Collusion between batchers and traders

Wash-trade manipulation

Attacks exploiting thin liquidity

7.3 Oracle Disputes

If a batcher or oracle manipulates data, disputers can submit:

Signed oracle reports

Off-chain price evidence

Proof of incorrect settlement entry

Successful disputes trigger:

Settlement invalidation

Oracle slashing

Re-computation of batch settlement

8. Merkle Commitment and Settlement Integrity

To avoid expensive on-chain storage of per-order settlement entries, BLANC commits to the full settlement using a Merkle root.

Process:

Each settlement record is hashed into a leaf.

Leaves are combined pairwise to form parent nodes.

The root hash is stored on-chain.

Users later present a Merkle proof (hash siblings) during claim, allowing the contract to verify:

MerkleVerify(leafHash, proof) == storedMerkleRoot


This achieves:

Cryptographic integrity

Minimal on-chain footprint

Efficient dispute references

Independent verifiability

9. Partial Finality and Dispute Mechanism

Settlement proceeds in two steps:

Provisional Settlement

Batcher publishes clearingPrice, merkleRoot, and summary.

EscrowManager locks required tokens.

Challenge Window
Participants may dispute based on:

Oracle deviation

Missing or misordered reveals

Incorrect Merkle root

Incorrect matching algorithm execution

If dispute is validated:

Settlement is invalidated

Malicious oracles/batcher are slashed

Re-computation required

After the challenge window without dispute:

Settlement becomes final

Users claim tokens via Merkle proofs

This mechanism ensures correctness while preserving finality.

10. DAO Workflow Compatibility

DAOs interact through governance proposals and multisig execution:

DAO proposes order parameters.

Governance passes proposal; multisig executes commitOrder().

DAO reveals during reveal window.

DAO may dispute or finalize.

Treasury receives settlement securely.

BLANC serves as a trust-minimized execution layer for DAO treasury actions.

11. Threat Model

BLANC is resilient to several adversarial actors.

11.1 Validators / MEV bots

Goals: alter ordering, perform sandwich attacks, exploit reveals.

Mitigations:

Commit–reveal hides intent

Deterministic sortKey removes ordering influence

Batch auction removes priority advantages

11.2 Malicious Batcher

Goals: submit incorrect matches, fake clearing price.

Mitigations:

Oracle validation

Merkle-root integrity

Dispute window

Slashing penalties

11.3 Malicious Oracles

Goals: distort TWAP to approve bad settlement.

Mitigations:

Multi-source aggregation

Bonding & slashing

Dispute evidence via signed reports

11.4 Strategic Traders

Goals: manipulate counterparties, submit extreme limits, influence clearing.

Mitigation:

Oracle bounds

Deterministic allocation

Public, verifiable batch logic

12. Invariants

BLANC enforces the following invariants at all times:

Asset Conservation
Total system tokens remain constant: no token is created or destroyed during settlement.

Price Validity
Clearing price must remain within oracle-validated deviation bound.

Deterministic Matching
Given identical revealed orders and entropy, all nodes must compute identical settlement.

Commit Consistency
Revealed order must hash to prior commit.

No Double Settlement
Settlement for an epoch is finalized exactly once.

Reorg Safety
Entropy derived from deep blockhash is stable under permitted reorg limits.

13. Conclusion

BLANC provides a secure, adversarial-resilient settlement protocol tailored for DAOs executing large swaps. Through commit–reveal privacy, oracle-validated clearing prices, deterministic fair ordering, cryptographic settlement integrity, and partial finality, BLANC bridges the gap between trustless execution and treasury-grade reliability.

BLANC is not an AMM or liquidity source. Instead, it is the execution engine that ensures large trades settle fairly, safely, and verifiably under adversarial conditions.


14. Dispute & Redressal Mechanism

(Full updated section — polished, formal, technical)

BLANC implements a bounded, permissionless dispute mechanism allowing any participant to challenge the correctness of a provisional settlement. Disputes ensure correctness under adversarial conditions and provide a safety layer before finality.

The dispute system addresses three classes of faults:

Price Validity Faults – Incorrect clearing price relative to oracle data.

Matching Faults – Settlement does not correspond to deterministic batch logic.

Inclusion/Exclusion Faults – Orders revealed in epoch were incorrectly omitted or fabricated.

Below we specify the mechanics in full detail.

14.1 Disputable Events

A provisional settlement may be disputed if any of the following conditions hold:

(A) Oracle Price Deviation Fault

The following inequality must hold at settlement:

abs(clearingPrice - oraclePrice) ≤ MAX_DEVIATION


A dispute may be raised if evidence shows:

The median oracle TWAP differs materially from the batcher’s clearingPrice.

Oracle reports used by batcher are stale, inconsistent, or manipulated.

Oracle signatures are invalid or non-majority.

Disputers provide:

A set of signed oracle reports ⟨price, timestamp, signature⟩

Block-number anchored TWAP proofs

Consistency proofs showing deviation beyond tolerance

(B) Deterministic Matching Violation

Given:

The full list of revealed orders

The recorded entropyBlockNumber

The clearing price p* published

The deterministic matching rules

A dispute is valid if:

TradableVolume(p*) ≠ maxTradableVolume

Allocation order differs from sortKey ordering

Partial fills are misallocated

Supply or demand calculation mismatches the deterministic rule

Evidence required:

A reconstructed settlement table

The correct Merkle root computed from deterministic logic

Proof that the published Merkle root differs

(C) Inclusion/Exclusion Fault

Disputer may show that:

An order was revealed correctly but omitted from settlement

A settlement entry corresponds to a non-existent or invalid reveal

Revealed order was mutated or misrepresented inside settlement

Evidence:

Full revealed order and salt

Inclusion proof showing it existed in revealed orders list

A Merkle proof demonstrating mismatch between expected and published settlement entries

14.2 Dispute Submission Procedure

A dispute is submitted via:

raiseDispute(epoch, disputeType, evidenceHash, bond)


Where:

disputeType ∈ {ORACLE_FAULT, MATCH_FAULT, INCLUSION_FAULT}

evidenceHash = keccak256(evidencePayload)

bond = fixed deposit to deter spam disputes

Full evidence is stored off-chain, but the contract may request fragments for verification.

Upon submission:

Epoch enters DISPUTED state

Timer clock resets to DISPUTE_RESOLUTION_PERIOD

Evidence verification is triggered

14.3 Evidence Verification Logic

The contract verifies:

(A) Oracle Evidence Validation

Contract checks:

All oracle reports are properly signed.

Timestamp windows match epoch boundaries.

Majority or median of oracle reports yields oraclePrice.

Clearing price deviation test fails:

abs(clearingPrice - oraclePrice) > MAX_DEVIATION


If oracle reported false data, responsible oracle(s) are slashed.

(B) Deterministic Recompute Procedure

Given:

Full set of revealed orders (stored on-chain)

Entropy block hash

Contract recomputes:

sortKey list

sorted order

supply/demand across candidate prices

clearing price p*

allocation tables

Merkle root

If:

recomputedRoot != publishedRoot 
OR
recomputedPrice != clearingPrice


→ dispute validated.

(C) Inclusion Fault Validation

Contract checks:

For allegedly omitted orders: verify commitHash and reveal correctness.

For allegedly fabricated entries: recompute leaf hash and check for Merkle proof mismatch.

Failure to authenticate → dispute validated.

14.4 Economic Redress & Slashing

Upon a validated dispute:

Batcher Penalties

If the batcher supplied incorrect settlement:

Bond posted by batcher (if required) is slashed

Reputation penalty (protocol-level if desired)

Must recompute and republish provisional settlement

Oracle Penalties

If oracle reports were incorrect:

Oracle bond is slashed

Oracle is deregistered

Disputer receives a reward from the slashed stake

Disputer Rewards

Honest disputer receives:

reward = disputerBond + portionOf(slashedOracleOrBatcherBond)

Malicious Disputers

If dispute invalid:

Disputer bond forfeited

Funds redistributed to batcher and protocol treasury

14.5 Redress Workflow

A validated dispute triggers the following:

Epoch enters RECOMPUTE_REQUIRED

Batcher must submit new settlement via:

publishProvisional(epoch, newClearingPrice, newMerkleRoot)


Reset challenge window

Repeat dispute phase if necessary

Once a dispute-free window elapses → proceed to Finalization

This ensures liveness while preserving correctness.

14.6 Liveness Guarantees

To prevent denial of service via dispute spamming:

Maximum disputes per epoch are capped

Disputers must post non-trivial bond

Each dispute must reference new evidence

Repeated invalid disputes are auto-rejected

Epoch must finalize within a bounded maximum number of cycles

This ensures BLANC maintains forward progress.

14.7 Security Guarantees

The dispute mechanism ensures:

No settlement can finalize with an incorrect clearing price

No malformed or manipulated settlement can pass verification

Any actor can challenge any inconsistency

Malicious oracles cannot approve invalid settlements

Batcher cannot fabricate or reorder trades

Finality is achieved only when settlement is provably correct

This creates trustless, fault-tolerant settlement under realistic adversarial conditions.