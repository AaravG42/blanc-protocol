// SPDX-License-Identifier: MIT
pragma solidity ^0.8.18;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

contract EscrowManager {
    using SafeERC20 for IERC20;

    address public owner;
    address public blancCore;

    struct Reservation {
        address token;
        uint256 amount;
        bool released;
    }

    mapping(address => mapping(address => uint256)) public deposits;
    mapping(uint32 => mapping(address => Reservation)) public reservations;
    mapping(uint32 => bool) public epochFinalized;

    event Deposited(address indexed user, address indexed token, uint256 amount);
    event Reserved(uint32 indexed epochId, address indexed maker, address token, uint256 amount);
    event Released(address indexed to, address indexed token, uint256 amount);
    event Withdrawn(address indexed user, address indexed token, uint256 amount);

    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    modifier onlyBLANCCore() {
        require(msg.sender == blancCore, "Not BLANCCore");
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    function setBLANCCore(address _blancCore) external onlyOwner {
        blancCore = _blancCore;
    }

    function deposit(address token, uint256 amount) external {
        require(amount > 0, "Amount must be > 0");
        
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        deposits[msg.sender][token] += amount;

        emit Deposited(msg.sender, token, amount);
    }

    function depositForEpoch(uint32 epochId, address token, uint256 amount) external {
        require(amount > 0, "Amount must be > 0");
        
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        deposits[msg.sender][token] += amount;

        reservations[epochId][msg.sender] = Reservation({
            token: token,
            amount: amount,
            released: false
        });

        emit Deposited(msg.sender, token, amount);
        emit Reserved(epochId, msg.sender, token, amount);
    }

    function reserveForEpoch(
        uint32 epochId,
        address maker,
        address token,
        uint256 amount
    ) external onlyBLANCCore {
        require(deposits[maker][token] >= amount, "Insufficient deposit");
        
        deposits[maker][token] -= amount;
        reservations[epochId][maker] = Reservation({
            token: token,
            amount: amount,
            released: false
        });

        emit Reserved(epochId, maker, token, amount);
    }

    function release(address to, address token, uint256 amount) external onlyBLANCCore {
        require(amount > 0, "Amount must be > 0");
        
        IERC20(token).safeTransfer(to, amount);

        emit Released(to, token, amount);
    }

    function withdrawUnmatched(uint32 epochId, address maker) external {
        require(msg.sender == maker || msg.sender == blancCore, "Not authorized");
        
        Reservation storage res = reservations[epochId][maker];
        require(!res.released, "Already released");
        require(res.amount > 0, "No reservation");

        res.released = true;
        IERC20(res.token).safeTransfer(maker, res.amount);

        emit Withdrawn(maker, res.token, res.amount);
    }

    function withdraw(address token, uint256 amount) external {
        require(deposits[msg.sender][token] >= amount, "Insufficient balance");
        
        deposits[msg.sender][token] -= amount;
        IERC20(token).safeTransfer(msg.sender, amount);

        emit Withdrawn(msg.sender, token, amount);
    }

    function getDeposit(address user, address token) external view returns (uint256) {
        return deposits[user][token];
    }

    function getReservation(uint32 epochId, address maker) external view returns (
        address token,
        uint256 amount,
        bool released
    ) {
        Reservation storage res = reservations[epochId][maker];
        return (res.token, res.amount, res.released);
    }
}


