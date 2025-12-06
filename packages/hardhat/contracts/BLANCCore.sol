// SPDX-License-Identifier: MIT
pragma solidity ^0.8.18;

import "./libraries/OrderStructs.sol";
import "./libraries/MerkleLib.sol";

interface IEscrowManager {
    function reserveForEpoch(uint32 epochId, address maker, address token, uint256 amount) external;
    function release(address to, address token, uint256 amount) external;
}

interface IDisputeManager {
    function raiseDispute(uint32 epochId, address disputer, bytes calldata evidence) external payable;
}

contract BLANCCore {
    using MerkleLib for bytes32;
    using OrderLib for Order;

    enum Phase { Commit, Reveal, Published, Challenge, Disputed, RecomputeRequired, Finalized }

    uint32 public constant EPOCH_LENGTH_BLOCKS = 7;
    uint32 public constant REVEAL_LENGTH_BLOCKS = 10;
    uint32 public constant REORG_BUFFER = 1;
    uint32 public constant CHALLENGE_WINDOW_BLOCKS = 2;
    uint256 public constant DISPUTE_BOND = 0.0000000001 ether;
    uint256 public constant MAX_DISPUTES_PER_EPOCH = 5;

    address public owner;
    address public batcher;
    IEscrowManager public escrowManager;
    IDisputeManager public disputeManager;

    uint32 public currentEpoch;
    uint256 public epochStartBlock;

    struct EpochData {
        bytes32 merkleRoot;
        uint256 clearingPrice;
        uint256 entropyBlock;
        uint256 publishedBlock;
        uint256 disputeCount;
        bool finalized;
        bool invalidated;
    }

    mapping(uint32 => mapping(address => bytes32[])) public commits;
    mapping(uint32 => mapping(address => mapping(uint256 => bool))) public revealed;
    mapping(uint32 => mapping(address => Order[])) public revealedOrders;
    mapping(uint32 => address[]) public epochMakers;
    mapping(uint32 => EpochData) public epochs;
    mapping(uint32 => mapping(address => mapping(uint256 => bool))) public claimed;

    event OrderCommitted(uint32 indexed epochId, address indexed maker, bytes32 commitHash);
    event OrderRevealed(uint32 indexed epochId, address indexed maker, Order order);
    event ProvisionalPublished(uint32 indexed epochId, bytes32 merkleRoot, uint256 clearingPrice, uint256 entropyBlock);
    event DisputeRaised(uint32 indexed epochId, address indexed disputer);
    event EpochInvalidated(uint32 indexed epochId);
    event EpochFinalized(uint32 indexed epochId);
    event Claimed(uint32 indexed epochId, address indexed maker, uint256 amount);
    event EpochAdvanced(uint32 indexed newEpoch, uint256 startBlock);

    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    modifier onlyBatcher() {
        require(msg.sender == batcher, "Not batcher");
        _;
    }

    constructor() {
        owner = msg.sender;
        batcher = msg.sender;
        currentEpoch = 1;
        epochStartBlock = block.number;
    }

    function setEscrowManager(address _escrowManager) external onlyOwner {
        escrowManager = IEscrowManager(_escrowManager);
    }

    function setDisputeManager(address _disputeManager) external onlyOwner {
        disputeManager = IDisputeManager(_disputeManager);
    }

    function setBatcher(address _batcher) external onlyOwner {
        batcher = _batcher;
    }

    function advanceEpoch() external onlyOwner {
        require(epochs[currentEpoch].finalized || currentEpoch == 1, "Current epoch not finalized");
        currentEpoch++;
        epochStartBlock = block.number;
        emit EpochAdvanced(currentEpoch, epochStartBlock);
    }

    function resetEpochStart() external {
        require(epochs[currentEpoch].merkleRoot == bytes32(0), "Epoch already has settlement");
        require(epochs[currentEpoch].finalized == false, "Epoch already finalized");
        epochStartBlock = block.number;
        emit EpochAdvanced(currentEpoch, epochStartBlock);
    }

    function currentPhase(uint32 epochId) public view returns (Phase) {
        EpochData storage data = epochs[epochId];
        
        if (data.finalized) {
            return Phase.Finalized;
        }
        
        if (data.invalidated) {
            return Phase.RecomputeRequired;
        }

        if (data.merkleRoot != bytes32(0)) {
            if (data.disputeCount > 0) {
                return Phase.Disputed;
            }
            return Phase.Challenge;
        }

        if (epochId != currentEpoch) {
            return Phase.Finalized;
        }

        uint256 commitEnd = epochStartBlock + EPOCH_LENGTH_BLOCKS;
        uint256 revealEnd = commitEnd + REVEAL_LENGTH_BLOCKS;

        if (block.number < commitEnd) {
            return Phase.Commit;
        }
        if (block.number < revealEnd) {
            return Phase.Reveal;
        }
        return Phase.Published;
    }

    function commitOrder(uint32 epochId, bytes32 commitHash) external {
        require(epochId == currentEpoch, "Invalid epoch");
        require(currentPhase(epochId) == Phase.Commit, "Not commit phase");

        if (commits[epochId][msg.sender].length == 0) {
            epochMakers[epochId].push(msg.sender);
        }
        
        commits[epochId][msg.sender].push(commitHash);

        emit OrderCommitted(epochId, msg.sender, commitHash);
    }

    function revealOrder(uint32 epochId, Order calldata order, bytes32 salt, uint256 commitIndex) external {
        require(epochId == currentEpoch, "Invalid epoch");
        require(currentPhase(epochId) == Phase.Reveal, "Not reveal phase");
        require(order.maker == msg.sender, "Not order maker");
        require(order.epoch == epochId, "Order epoch mismatch");
        require(commitIndex < commits[epochId][msg.sender].length, "Invalid commit index");
        require(!revealed[epochId][msg.sender][commitIndex], "Already revealed");

        bytes32 commitHash = commits[epochId][msg.sender][commitIndex];
        require(commitHash != bytes32(0), "No commit found");

        bytes32 computedHash = order.hash(salt);
        require(computedHash == commitHash, "Commit hash mismatch");

        revealed[epochId][msg.sender][commitIndex] = true;
        revealedOrders[epochId][msg.sender].push(order);

        emit OrderRevealed(epochId, msg.sender, order);
    }

    function publishProvisional(
        uint32 epochId,
        bytes32 merkleRoot_,
        uint256 clearingPrice_,
        uint256 entropyBlock_
    ) external onlyBatcher {
        require(epochId == currentEpoch, "Invalid epoch");
        Phase phase = currentPhase(epochId);
        require(
            phase == Phase.Published || phase == Phase.RecomputeRequired,
            "Cannot publish in current phase"
        );
        require(entropyBlock_ < block.number - REORG_BUFFER, "Entropy block too recent");

        EpochData storage data = epochs[epochId];
        data.merkleRoot = merkleRoot_;
        data.clearingPrice = clearingPrice_;
        data.entropyBlock = entropyBlock_;
        data.publishedBlock = block.number;
        data.invalidated = false;

        emit ProvisionalPublished(epochId, merkleRoot_, clearingPrice_, entropyBlock_);
    }

    function raiseDispute(uint32 epochId, bytes calldata evidence) external payable {
        require(msg.value >= DISPUTE_BOND, "Insufficient dispute bond");
        require(currentPhase(epochId) == Phase.Challenge, "Not challenge phase");
        
        EpochData storage data = epochs[epochId];
        require(data.disputeCount < MAX_DISPUTES_PER_EPOCH, "Max disputes reached");
        
        data.disputeCount++;

        if (address(disputeManager) != address(0)) {
            disputeManager.raiseDispute{value: msg.value}(epochId, msg.sender, evidence);
        }

        emit DisputeRaised(epochId, msg.sender);
    }

    function invalidateEpoch(uint32 epochId) external {
        require(
            msg.sender == address(disputeManager) || msg.sender == owner,
            "Not authorized"
        );
        
        EpochData storage data = epochs[epochId];
        require(!data.finalized, "Already finalized");
        
        data.invalidated = true;
        data.merkleRoot = bytes32(0);

        emit EpochInvalidated(epochId);
    }

    function finalizeEpoch(uint32 epochId) external {
        require(currentPhase(epochId) == Phase.Challenge, "Not in challenge phase");
        
        EpochData storage data = epochs[epochId];
        require(data.merkleRoot != bytes32(0), "No provisional settlement");
        require(!data.finalized, "Already finalized");
        require(
            block.number >= data.publishedBlock + CHALLENGE_WINDOW_BLOCKS,
            "Challenge window not passed"
        );

        data.finalized = true;

        emit EpochFinalized(epochId);
    }

    function claim(
        uint32 epochId,
        address tokenOut,
        uint256 filledAmount,
        bool isBuy,
        bytes32[] calldata proof,
        uint256 orderIndex
    ) external {
        EpochData storage data = epochs[epochId];
        require(data.finalized, "Epoch not finalized");
        require(orderIndex < revealedOrders[epochId][msg.sender].length, "Invalid order index");
        require(!claimed[epochId][msg.sender][orderIndex], "Already claimed");

        Order storage order = revealedOrders[epochId][msg.sender][orderIndex];
        require(order.maker == msg.sender, "No order found");

        bytes32 leaf = OrderLib.computeLeaf(
            epochId,
            isBuy,
            msg.sender,
            order.tokenIn,
            tokenOut,
            filledAmount,
            data.clearingPrice
        );

        require(MerkleLib.verify(data.merkleRoot, leaf, proof), "Invalid proof");

        claimed[epochId][msg.sender][orderIndex] = true;
        escrowManager.release(msg.sender, tokenOut, filledAmount);

        emit Claimed(epochId, msg.sender, filledAmount);
    }

    function getEpochMakers(uint32 epochId) external view returns (address[] memory) {
        return epochMakers[epochId];
    }

    function getRevealedOrders(uint32 epochId, address maker) external view returns (Order[] memory) {
        return revealedOrders[epochId][maker];
    }

    function getRevealedOrder(uint32 epochId, address maker, uint256 index) external view returns (Order memory) {
        require(index < revealedOrders[epochId][maker].length, "Invalid index");
        return revealedOrders[epochId][maker][index];
    }

    function getCommitCount(uint32 epochId, address maker) external view returns (uint256) {
        return commits[epochId][maker].length;
    }

    function getEpochData(uint32 epochId) external view returns (
        bytes32 merkleRoot,
        uint256 clearingPrice,
        uint256 entropyBlock,
        uint256 publishedBlock,
        uint256 disputeCount,
        bool finalized,
        bool invalidated
    ) {
        EpochData storage data = epochs[epochId];
        return (
            data.merkleRoot,
            data.clearingPrice,
            data.entropyBlock,
            data.publishedBlock,
            data.disputeCount,
            data.finalized,
            data.invalidated
        );
    }

    function getCommitEndBlock() external view returns (uint256) {
        return epochStartBlock + EPOCH_LENGTH_BLOCKS;
    }

    function getRevealEndBlock() external view returns (uint256) {
        return epochStartBlock + EPOCH_LENGTH_BLOCKS + REVEAL_LENGTH_BLOCKS;
    }
}


