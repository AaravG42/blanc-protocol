// SPDX-License-Identifier: MIT
pragma solidity ^0.8.18;

struct Order {
    address maker;
    bool isBuy;
    address tokenIn;
    address tokenOut;
    uint256 amount;
    uint256 priceLimit;
    uint256 nonce;
    uint256 epoch;
}

library OrderLib {
    function hash(Order memory order, bytes32 salt) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(
            order.maker,
            order.isBuy,
            order.tokenIn,
            order.tokenOut,
            order.amount,
            order.priceLimit,
            order.nonce,
            order.epoch,
            salt
        ));
    }

    function computeLeaf(
        uint256 epoch,
        bool isBuy,
        address maker,
        address tokenIn,
        address tokenOut,
        uint256 filledAmount,
        uint256 clearingPrice
    ) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(
            epoch,
            uint8(isBuy ? 1 : 0),
            maker,
            tokenIn,
            tokenOut,
            filledAmount,
            clearingPrice
        ));
    }
}


