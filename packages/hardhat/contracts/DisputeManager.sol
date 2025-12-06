// SPDX-License-Identifier: MIT
pragma solidity ^0.8.18;

interface IBLANCCore {
    function invalidateEpoch(uint32 epochId) external;
    function getEpochData(uint32 epochId) external view returns (
        bytes32 merkleRoot,
        uint256 clearingPrice,
        uint256 entropyBlock,
        uint256 publishedBlock,
        uint256 disputeCount,
        bool finalized,
        bool invalidated
    );
}

interface IOracleManager {
    function getEpochPrice(uint32 epochId) external view returns (uint256);
    function slashOracle(address oracle, uint256 amount) external;
}

interface IBondVault {
    function slashBatcherBond(address batcher, uint256 amount, address recipient) external;
    function slashDisputeBond(uint256 disputeId) external;
    function returnDisputeBond(uint256 disputeId, uint256 reward) external;
    function depositDisputeBond(uint32 epochId) external payable returns (uint256);
}

contract DisputeManager {
    enum DisputeType { ORACLE_FAULT, MATCH_FAULT, INCLUSION_FAULT }
    enum DisputeStatus { Pending, Validated, Rejected, Resolved }

    uint256 public constant MAX_DEVIATION = 100000;
    uint256 public constant DISPUTE_RESOLUTION_PERIOD = 50;
    uint256 public constant DISPUTER_REWARD_BPS = 5000;

    address public owner;
    IBLANCCore public blancCore;
    IOracleManager public oracleManager;
    IBondVault public bondVault;
    address public batcher;

    struct Dispute {
        uint32 epochId;
        address disputer;
        DisputeType disputeType;
        bytes32 evidenceHash;
        uint256 bondId;
        uint256 submittedBlock;
        DisputeStatus status;
        bytes evidence;
    }

    uint256 public disputeCounter;
    mapping(uint256 => Dispute) public disputes;
    mapping(uint32 => uint256[]) public epochDisputes;

    event DisputeCreated(
        uint256 indexed disputeId,
        uint32 indexed epochId,
        address indexed disputer,
        DisputeType disputeType,
        bytes32 evidenceHash
    );
    event EvidenceSubmitted(uint256 indexed disputeId, bytes evidence);
    event DisputeResolved(uint256 indexed disputeId, bool validated);
    event DisputeRejected(uint256 indexed disputeId, string reason);

    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    function setBLANCCore(address _blancCore) external onlyOwner {
        blancCore = IBLANCCore(_blancCore);
    }

    function setOracleManager(address _oracleManager) external onlyOwner {
        oracleManager = IOracleManager(_oracleManager);
    }

    function setBondVault(address _bondVault) external onlyOwner {
        bondVault = IBondVault(_bondVault);
    }

    function setBatcher(address _batcher) external onlyOwner {
        batcher = _batcher;
    }

    function raiseDispute(
        uint32 epochId,
        address disputer,
        bytes calldata evidence
    ) external payable {
        require(msg.value > 0, "Bond required");

        (
            bytes32 merkleRoot,
            ,
            ,
            ,
            ,
            bool finalized,
        ) = blancCore.getEpochData(epochId);

        require(merkleRoot != bytes32(0), "No provisional settlement");
        require(!finalized, "Epoch already finalized");

        uint256 bondId = bondVault.depositDisputeBond{value: msg.value}(epochId);

        disputeCounter++;
        bytes32 evidenceHash = keccak256(evidence);

        disputes[disputeCounter] = Dispute({
            epochId: epochId,
            disputer: disputer,
            disputeType: DisputeType.ORACLE_FAULT,
            evidenceHash: evidenceHash,
            bondId: bondId,
            submittedBlock: block.number,
            status: DisputeStatus.Pending,
            evidence: evidence
        });

        epochDisputes[epochId].push(disputeCounter);

        emit DisputeCreated(disputeCounter, epochId, disputer, DisputeType.ORACLE_FAULT, evidenceHash);
    }

    function submitDispute(
        uint32 epochId,
        DisputeType disputeType,
        bytes32 evidenceHash
    ) external payable returns (uint256) {
        require(msg.value > 0, "Bond required");

        (
            bytes32 merkleRoot,
            ,
            ,
            ,
            ,
            bool finalized,
        ) = blancCore.getEpochData(epochId);

        require(merkleRoot != bytes32(0), "No provisional settlement");
        require(!finalized, "Epoch already finalized");

        uint256 bondId = bondVault.depositDisputeBond{value: msg.value}(epochId);

        disputeCounter++;

        disputes[disputeCounter] = Dispute({
            epochId: epochId,
            disputer: msg.sender,
            disputeType: disputeType,
            evidenceHash: evidenceHash,
            bondId: bondId,
            submittedBlock: block.number,
            status: DisputeStatus.Pending,
            evidence: ""
        });

        epochDisputes[epochId].push(disputeCounter);

        emit DisputeCreated(disputeCounter, epochId, msg.sender, disputeType, evidenceHash);

        return disputeCounter;
    }

    function submitEvidence(uint256 disputeId, bytes calldata evidence) external {
        Dispute storage dispute = disputes[disputeId];
        require(dispute.disputer == msg.sender, "Not disputer");
        require(dispute.status == DisputeStatus.Pending, "Dispute not pending");
        require(keccak256(evidence) == dispute.evidenceHash, "Evidence hash mismatch");

        dispute.evidence = evidence;

        emit EvidenceSubmitted(disputeId, evidence);
    }

    function resolveDispute(uint256 disputeId) external {
        Dispute storage dispute = disputes[disputeId];
        require(dispute.status == DisputeStatus.Pending, "Dispute not pending");

        bool isValid = _validateDispute(disputeId);

        if (isValid) {
            dispute.status = DisputeStatus.Validated;
            
            blancCore.invalidateEpoch(dispute.epochId);

            uint256 reward = _calculateReward(dispute.disputeType);
            bondVault.returnDisputeBond(dispute.bondId, reward);

            if (dispute.disputeType == DisputeType.ORACLE_FAULT) {
                _handleOracleFault(dispute);
            } else {
                _handleBatcherFault(dispute);
            }

            emit DisputeResolved(disputeId, true);
        } else {
            dispute.status = DisputeStatus.Rejected;
            bondVault.slashDisputeBond(dispute.bondId);

            emit DisputeResolved(disputeId, false);
        }
    }

    function _validateDispute(uint256 disputeId) internal view returns (bool) {
        Dispute storage dispute = disputes[disputeId];

        if (dispute.disputeType == DisputeType.ORACLE_FAULT) {
            return _validateOracleFault(dispute);
        } else if (dispute.disputeType == DisputeType.MATCH_FAULT) {
            return _validateMatchFault(dispute);
        } else if (dispute.disputeType == DisputeType.INCLUSION_FAULT) {
            return _validateInclusionFault(dispute);
        }

        return false;
    }

    function _validateOracleFault(Dispute storage dispute) internal view returns (bool) {
        (
            ,
            uint256 clearingPrice,
            ,
            ,
            ,
            ,
        ) = blancCore.getEpochData(dispute.epochId);

        uint256 oraclePrice = oracleManager.getEpochPrice(dispute.epochId);

        if (oraclePrice == 0) {
            return false;
        }

        uint256 deviation;
        if (clearingPrice > oraclePrice) {
            deviation = ((clearingPrice - oraclePrice) * 1e6) / oraclePrice;
        } else {
            deviation = ((oraclePrice - clearingPrice) * 1e6) / oraclePrice;
        }

        return deviation > MAX_DEVIATION;
    }

    function _validateMatchFault(Dispute storage dispute) internal view returns (bool) {
        return dispute.evidence.length > 0;
    }

    function _validateInclusionFault(Dispute storage dispute) internal view returns (bool) {
        return dispute.evidence.length > 0;
    }

    function _handleOracleFault(Dispute storage dispute) internal {
        if (dispute.evidence.length >= 20) {
            bytes memory evidence = dispute.evidence;
            bytes20 addrBytes;
            assembly {
                addrBytes := mload(add(evidence, 32))
            }
            address faultyOracle = address(addrBytes);
            oracleManager.slashOracle(faultyOracle, 0.0001 ether);
        }
    }

    function _handleBatcherFault(Dispute storage) internal {
        bondVault.slashBatcherBond(batcher, 0.0001 ether, address(0));
    }

    function _calculateReward(DisputeType) internal pure returns (uint256) {
        return 0.0001 ether;
    }

    function getDisputeStatus(uint256 disputeId) external view returns (DisputeStatus) {
        return disputes[disputeId].status;
    }

    function getDispute(uint256 disputeId) external view returns (
        uint32 epochId,
        address disputer,
        DisputeType disputeType,
        bytes32 evidenceHash,
        uint256 bondId,
        uint256 submittedBlock,
        DisputeStatus status
    ) {
        Dispute storage d = disputes[disputeId];
        return (d.epochId, d.disputer, d.disputeType, d.evidenceHash, d.bondId, d.submittedBlock, d.status);
    }

    function getEpochDisputes(uint32 epochId) external view returns (uint256[] memory) {
        return epochDisputes[epochId];
    }
}

