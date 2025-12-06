import { expect } from "chai";
import { ethers } from "hardhat";
import { keccak256, AbiCoder, solidityPackedKeccak256 } from "ethers";

describe("BLANCCore", function () {
  let blancCore: any;
  let escrowManager: any;
  let oracleManager: any;
  let bondVault: any;
  let daoToken: any;
  let usdc: any;
  let owner: any;
  let seller1: any;
  let seller2: any;
  let buyer1: any;
  let buyer2: any;

  const PRICE_DECIMALS = 1000000n;

  beforeEach(async function () {
    [owner, seller1, seller2, buyer1, buyer2] = await ethers.getSigners();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    daoToken = await MockERC20.deploy("DAO Token", "DAO", 18, ethers.parseUnits("100000000", 18));
    usdc = await MockERC20.deploy("USDC Mock", "USDC", 6, ethers.parseUnits("10000000", 6));

    const BLANCCore = await ethers.getContractFactory("BLANCCore");
    blancCore = await BLANCCore.deploy();

    const EscrowManager = await ethers.getContractFactory("EscrowManager");
    escrowManager = await EscrowManager.deploy();

    const OracleManager = await ethers.getContractFactory("OracleManager");
    oracleManager = await OracleManager.deploy();

    const BondVault = await ethers.getContractFactory("BondVault");
    bondVault = await BondVault.deploy();

    await blancCore.setEscrowManager(await escrowManager.getAddress());
    await escrowManager.setBLANCCore(await blancCore.getAddress());
    await oracleManager.registerOracle(owner.address);
    await oracleManager.bondOracle(owner.address, { value: ethers.parseEther("1") });

    await daoToken.mint(seller1.address, ethers.parseUnits("10000", 18));
    await daoToken.mint(seller2.address, ethers.parseUnits("10000", 18));
    await usdc.mint(buyer1.address, ethers.parseUnits("50000", 6));
    await usdc.mint(buyer2.address, ethers.parseUnits("50000", 6));
  });

  function hashOrder(order: any, salt: string): string {
    return solidityPackedKeccak256(
      ["address", "bool", "address", "address", "uint256", "uint256", "uint256", "uint256", "bytes32"],
      [
        order.maker,
        order.isBuy,
        order.tokenIn,
        order.tokenOut,
        order.amount,
        order.priceLimit,
        order.nonce,
        order.epoch,
        salt,
      ]
    );
  }

  function generateSalt(): string {
    return ethers.hexlify(ethers.randomBytes(32));
  }

  describe("Commit Phase", function () {
    it("should allow committing orders during commit phase", async function () {
      const epoch = await blancCore.currentEpoch();
      expect(await blancCore.currentPhase(epoch)).to.equal(0);

      const order = {
        maker: seller1.address,
        isBuy: false,
        tokenIn: await daoToken.getAddress(),
        tokenOut: await usdc.getAddress(),
        amount: ethers.parseUnits("100", 18),
        priceLimit: 1000000n,
        nonce: Date.now(),
        epoch: epoch,
      };

      const salt = generateSalt();
      const commitHash = hashOrder(order, salt);

      await expect(blancCore.connect(seller1).commitOrder(epoch, commitHash))
        .to.emit(blancCore, "OrderCommitted")
        .withArgs(epoch, seller1.address, commitHash);

      const commits = await blancCore.commits(epoch, seller1.address, 0);
      expect(commits).to.equal(commitHash);
    });

    it("should allow multiple commits from same address", async function () {
      const epoch = await blancCore.currentEpoch();
      const salt1 = generateSalt();
      const salt2 = generateSalt();

      await blancCore.connect(seller1).commitOrder(epoch, salt1);
      await blancCore.connect(seller1).commitOrder(epoch, salt2);

      const count = await blancCore.getCommitCount(epoch, seller1.address);
      expect(count).to.equal(2);
    });
  });

  describe("Reveal Phase", function () {
    it("should allow revealing orders during reveal phase", async function () {
      const epoch = await blancCore.currentEpoch();
      const epochStartBlock = await blancCore.epochStartBlock();
      const currentBlock = await ethers.provider.getBlockNumber();
      const commitEndBlock = Number(epochStartBlock) + 7;
      const blocksToMine = commitEndBlock - currentBlock + 1;

      const order = {
        maker: seller1.address,
        isBuy: false,
        tokenIn: await daoToken.getAddress(),
        tokenOut: await usdc.getAddress(),
        amount: ethers.parseUnits("100", 18),
        priceLimit: 1000000n,
        nonce: BigInt(Date.now()),
        epoch: epoch,
      };

      const salt = generateSalt();
      const commitHash = hashOrder(order, salt);

      await blancCore.connect(seller1).commitOrder(epoch, commitHash);

      for (let i = 0; i < blocksToMine; i++) {
        await ethers.provider.send("evm_mine", []);
      }

      expect(await blancCore.currentPhase(epoch)).to.equal(1);

      await expect(
        blancCore.connect(seller1).revealOrder(epoch, order, salt, 0)
      ).to.emit(blancCore, "OrderRevealed");

      expect(await blancCore.revealed(epoch, seller1.address, 0)).to.be.true;
    });

    it("should reject reveals with wrong hash", async function () {
      const epoch = await blancCore.currentEpoch();
      const epochStartBlock = await blancCore.epochStartBlock();
      const currentBlock = await ethers.provider.getBlockNumber();
      const commitEndBlock = Number(epochStartBlock) + 7;
      const blocksToMine = commitEndBlock - currentBlock + 1;

      const order = {
        maker: seller1.address,
        isBuy: false,
        tokenIn: await daoToken.getAddress(),
        tokenOut: await usdc.getAddress(),
        amount: ethers.parseUnits("100", 18),
        priceLimit: 1000000n,
        nonce: BigInt(Date.now()),
        epoch: epoch,
      };

      const salt = generateSalt();
      const wrongSalt = generateSalt();
      const commitHash = hashOrder(order, salt);

      await blancCore.connect(seller1).commitOrder(epoch, commitHash);

      for (let i = 0; i < blocksToMine; i++) {
        await ethers.provider.send("evm_mine", []);
      }

      await expect(
        blancCore.connect(seller1).revealOrder(epoch, order, wrongSalt, 0)
      ).to.be.revertedWith("Commit hash mismatch");
    });
  });

  describe("Publish Provisional", function () {
    it("should allow batcher to publish provisional settlement", async function () {
      const epoch = await blancCore.currentEpoch();
      const epochStartBlock = await blancCore.epochStartBlock();

      const order = {
        maker: seller1.address,
        isBuy: false,
        tokenIn: await daoToken.getAddress(),
        tokenOut: await usdc.getAddress(),
        amount: ethers.parseUnits("100", 18),
        priceLimit: 1000000n,
        nonce: BigInt(Date.now()),
        epoch: epoch,
      };

      const salt = generateSalt();
      const commitHash = hashOrder(order, salt);

      await blancCore.connect(seller1).commitOrder(epoch, commitHash);

      let currentBlock = await ethers.provider.getBlockNumber();
      const commitEndBlock = Number(epochStartBlock) + 7;
      let blocksToMine = commitEndBlock - currentBlock + 1;
      for (let i = 0; i < blocksToMine; i++) {
        await ethers.provider.send("evm_mine", []);
      }

      await blancCore.connect(seller1).revealOrder(epoch, order, salt, 0);

      currentBlock = await ethers.provider.getBlockNumber();
      const revealEndBlock = Number(epochStartBlock) + 14;
      blocksToMine = revealEndBlock - currentBlock + 1;
      for (let i = 0; i < blocksToMine; i++) {
        await ethers.provider.send("evm_mine", []);
      }

      currentBlock = await ethers.provider.getBlockNumber();
      const entropyBlock = currentBlock - 5;

      const merkleRoot = ethers.keccak256(ethers.toUtf8Bytes("test_merkle_root"));
      const clearingPrice = 1000000n;

      await expect(
        blancCore.publishProvisional(epoch, merkleRoot, clearingPrice, entropyBlock)
      ).to.emit(blancCore, "ProvisionalPublished");

      const epochData = await blancCore.getEpochData(epoch);
      expect(epochData[0]).to.equal(merkleRoot);
      expect(epochData[1]).to.equal(clearingPrice);
    });
  });

  describe("Finalize Epoch", function () {
    it("should finalize epoch after challenge window", async function () {
      const epoch = await blancCore.currentEpoch();
      const epochStartBlock = await blancCore.epochStartBlock();

      const order = {
        maker: seller1.address,
        isBuy: false,
        tokenIn: await daoToken.getAddress(),
        tokenOut: await usdc.getAddress(),
        amount: ethers.parseUnits("100", 18),
        priceLimit: 1000000n,
        nonce: BigInt(Date.now()),
        epoch: epoch,
      };

      const salt = generateSalt();
      const commitHash = hashOrder(order, salt);

      await blancCore.connect(seller1).commitOrder(epoch, commitHash);

      let currentBlock = await ethers.provider.getBlockNumber();
      const commitEndBlock = Number(epochStartBlock) + 7;
      let blocksToMine = commitEndBlock - currentBlock + 1;
      for (let i = 0; i < blocksToMine; i++) {
        await ethers.provider.send("evm_mine", []);
      }

      await blancCore.connect(seller1).revealOrder(epoch, order, salt, 0);

      currentBlock = await ethers.provider.getBlockNumber();
      const revealEndBlock = Number(epochStartBlock) + 14;
      blocksToMine = revealEndBlock - currentBlock + 1;
      for (let i = 0; i < blocksToMine; i++) {
        await ethers.provider.send("evm_mine", []);
      }

      currentBlock = await ethers.provider.getBlockNumber();
      const entropyBlock = currentBlock - 5;

      const merkleRoot = ethers.keccak256(ethers.toUtf8Bytes("test_merkle_root"));
      const clearingPrice = 1000000n;

      await blancCore.publishProvisional(epoch, merkleRoot, clearingPrice, entropyBlock);

      for (let i = 0; i < 3; i++) {
        await ethers.provider.send("evm_mine", []);
      }

      await expect(blancCore.finalizeEpoch(epoch)).to.emit(blancCore, "EpochFinalized");

      const epochData = await blancCore.getEpochData(epoch);
      expect(epochData[5]).to.be.true;
    });

    it("should reject finalization before challenge window ends", async function () {
      const epoch = await blancCore.currentEpoch();
      const epochStartBlock = await blancCore.epochStartBlock();

      const order = {
        maker: seller1.address,
        isBuy: false,
        tokenIn: await daoToken.getAddress(),
        tokenOut: await usdc.getAddress(),
        amount: ethers.parseUnits("100", 18),
        priceLimit: 1000000n,
        nonce: BigInt(Date.now()),
        epoch: epoch,
      };

      const salt = generateSalt();
      const commitHash = hashOrder(order, salt);

      await blancCore.connect(seller1).commitOrder(epoch, commitHash);

      let currentBlock = await ethers.provider.getBlockNumber();
      const commitEndBlock = Number(epochStartBlock) + 7;
      let blocksToMine = commitEndBlock - currentBlock + 1;
      for (let i = 0; i < blocksToMine; i++) {
        await ethers.provider.send("evm_mine", []);
      }

      await blancCore.connect(seller1).revealOrder(epoch, order, salt, 0);

      currentBlock = await ethers.provider.getBlockNumber();
      const revealEndBlock = Number(epochStartBlock) + 14;
      blocksToMine = revealEndBlock - currentBlock + 1;
      for (let i = 0; i < blocksToMine; i++) {
        await ethers.provider.send("evm_mine", []);
      }

      currentBlock = await ethers.provider.getBlockNumber();
      const entropyBlock = currentBlock - 5;

      const merkleRoot = ethers.keccak256(ethers.toUtf8Bytes("test_merkle_root"));
      const clearingPrice = 1000000n;

      await blancCore.publishProvisional(epoch, merkleRoot, clearingPrice, entropyBlock);

      await expect(blancCore.finalizeEpoch(epoch)).to.be.revertedWith(
        "Challenge window not passed"
      );
    });
  });
});

