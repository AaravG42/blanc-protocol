// SPDX-License-Identifier: MIT
pragma solidity ^0.8.18;

contract BondVault {
    address public owner;
    address public blancCore;
    address public disputeManager;
    address public oracleManager;

    mapping(address => uint256) public batcherBonds;
    mapping(address => uint256) public disputerBonds;
    mapping(uint256 => DisputeBond) public disputeBonds;
    uint256 public disputeCounter;

    struct DisputeBond {
        address disputer;
        uint32 epochId;
        uint256 amount;
        bool resolved;
        bool slashed;
    }

    event BondDeposited(address indexed user, uint256 amount, string bondType);
    event BondSlashed(address indexed user, uint256 amount, string reason);
    event BondReturned(address indexed user, uint256 amount);
    event DisputeBondCreated(uint256 indexed disputeId, address indexed disputer, uint32 epochId, uint256 amount);

    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    modifier onlyAuthorized() {
        require(
            msg.sender == owner || 
            msg.sender == blancCore || 
            msg.sender == disputeManager,
            "Not authorized"
        );
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    function setBLANCCore(address _blancCore) external onlyOwner {
        blancCore = _blancCore;
    }

    function setDisputeManager(address _disputeManager) external onlyOwner {
        disputeManager = _disputeManager;
    }

    function setOracleManager(address _oracleManager) external onlyOwner {
        oracleManager = _oracleManager;
    }

    function depositBatcherBond() external payable {
        require(msg.value > 0, "Must deposit > 0");
        batcherBonds[msg.sender] += msg.value;
        emit BondDeposited(msg.sender, msg.value, "batcher");
    }

    function depositDisputeBond(uint32 epochId) external payable returns (uint256) {
        require(msg.value > 0, "Must deposit > 0");
        
        disputeCounter++;
        disputeBonds[disputeCounter] = DisputeBond({
            disputer: msg.sender,
            epochId: epochId,
            amount: msg.value,
            resolved: false,
            slashed: false
        });

        emit DisputeBondCreated(disputeCounter, msg.sender, epochId, msg.value);
        return disputeCounter;
    }

    function slashBatcherBond(address batcher, uint256 amount, address recipient) external onlyAuthorized {
        require(batcherBonds[batcher] >= amount, "Insufficient batcher bond");
        
        batcherBonds[batcher] -= amount;
        
        if (recipient != address(0)) {
            payable(recipient).transfer(amount);
        }

        emit BondSlashed(batcher, amount, "batcher_fault");
    }

    function slashDisputeBond(uint256 disputeId) external onlyAuthorized {
        DisputeBond storage bond = disputeBonds[disputeId];
        require(!bond.resolved, "Already resolved");
        require(!bond.slashed, "Already slashed");

        bond.resolved = true;
        bond.slashed = true;

        emit BondSlashed(bond.disputer, bond.amount, "invalid_dispute");
    }

    function returnDisputeBond(uint256 disputeId, uint256 reward) external onlyAuthorized {
        DisputeBond storage bond = disputeBonds[disputeId];
        require(!bond.resolved, "Already resolved");

        bond.resolved = true;
        
        uint256 totalReturn = bond.amount + reward;
        payable(bond.disputer).transfer(totalReturn);

        emit BondReturned(bond.disputer, totalReturn);
    }

    function withdrawBatcherBond(uint256 amount) external {
        require(batcherBonds[msg.sender] >= amount, "Insufficient balance");
        
        batcherBonds[msg.sender] -= amount;
        payable(msg.sender).transfer(amount);

        emit BondReturned(msg.sender, amount);
    }

    function slashOracleBond(address oracle, uint256 amount, address recipient) external onlyAuthorized {
        (bool success, ) = oracleManager.call(
            abi.encodeWithSignature("slashOracle(address,uint256)", oracle, amount)
        );
        require(success, "Oracle slash failed");

        if (recipient != address(0) && amount > 0) {
            payable(recipient).transfer(amount);
        }

        emit BondSlashed(oracle, amount, "oracle_fault");
    }

    function getBatcherBond(address batcher) external view returns (uint256) {
        return batcherBonds[batcher];
    }

    function getDisputeBond(uint256 disputeId) external view returns (
        address disputer,
        uint32 epochId,
        uint256 amount,
        bool resolved,
        bool slashed
    ) {
        DisputeBond storage bond = disputeBonds[disputeId];
        return (bond.disputer, bond.epochId, bond.amount, bond.resolved, bond.slashed);
    }

    receive() external payable {
        emit BondDeposited(msg.sender, msg.value, "direct");
    }
}


