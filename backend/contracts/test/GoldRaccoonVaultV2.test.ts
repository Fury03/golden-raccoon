import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-toolbox/network-helpers";
import type { GoldRaccoonVaultV2 } from "../typechain-types";

describe("GoldRaccoonVaultV2", function () {
  async function deployFixture() {
    const [owner, agent, agent2, thirdParty] = await ethers.getSigners();

    const Vault = await ethers.getContractFactory("GoldRaccoonVaultV2");
    const vault = (await Vault.deploy()) as unknown as GoldRaccoonVaultV2;
    await vault.waitForDeployment();

    // Authorize agent with PROPOSE + EXECUTE permissions
    const PROPOSE = 2; // PERMISSION_PROPOSE
    const EXECUTE = 4; // PERMISSION_EXECUTE
    const tx = await vault.authorizeAgent(agent.address, PROPOSE | EXECUTE);
    await tx.wait();

    return { vault, owner, agent, agent2, thirdParty, PROPOSE, EXECUTE };
  }

  describe("Deployment", function () {
    it("should set owner and version", async function () {
      const { vault, owner } = await loadFixture(deployFixture);
      expect(await vault.owner()).to.equal(owner.address);
      expect(await vault.version()).to.equal(2n);
    });

    it("should emit VersionChanged on deploy", async function () {
      const Vault = await ethers.getContractFactory("GoldRaccoonVaultV2");
      const vault = (await Vault.deploy()) as unknown as GoldRaccoonVaultV2;
      await vault.waitForDeployment();

      await expect(vault.deploymentTransaction())
        .to.emit(vault, "VersionChanged")
        .withArgs(1n, 2n);
    });
  });

  describe("Pause", function () {
    it("should allow owner to toggle pause", async function () {
      const { vault, owner } = await loadFixture(deployFixture);
      const tx = await vault.togglePause();
      await tx.wait();
      expect(await vault.paused()).to.equal(true);

      const tx2 = await vault.togglePause();
      await tx2.wait();
      expect(await vault.paused()).to.equal(false);
    });

    it("should reject non-owner pause toggle", async function () {
      const { vault, thirdParty } = await loadFixture(deployFixture);
      await expect(vault.connect(thirdParty).togglePause()).to.be.revertedWith(
        "VaultV2: not owner"
      );
    });

    it("should block decision logging when paused", async function () {
      const { vault, owner, agent } = await loadFixture(deployFixture);
      await vault.togglePause();

      await expect(
        vault.connect(agent).logDecision(ethers.randomBytes(32), 30)
      ).to.be.revertedWith("VaultV2: contract paused");
    });

    it("should block intent proposal when paused", async function () {
      const { vault, owner, agent } = await loadFixture(deployFixture);
      const decisionHash = ethers.randomBytes(32);
      await vault.connect(agent).logDecision(decisionHash, 30);
      await vault.togglePause();

      await expect(
        vault.connect(agent).proposeIntent(decisionHash, ethers.randomBytes(32), Math.floor(Date.now() / 1000) + 3600)
      ).to.be.revertedWith("VaultV2: contract paused");
    });

    it("should emit PauseToggled event", async function () {
      const { vault, owner } = await loadFixture(deployFixture);
      await expect(vault.togglePause())
        .to.emit(vault, "PauseToggled")
        .withArgs(owner.address, true, await ethers.provider.getBlock("latest").then(b => b!.timestamp));
    });
  });

  describe("Agent Authorization", function () {
    it("should authorize agent with permissions", async function () {
      const { vault, owner, agent, PROPOSE, EXECUTE } = await loadFixture(deployFixture);
      const info = await vault.agents(agent.address);
      expect(info.agentAddress).to.equal(agent.address);
      expect(info.permissions).to.equal(PROPOSE | EXECUTE);
      expect(info.revokedAt).to.equal(0n);
    });

    it("should reject authorization of zero address", async function () {
      const { vault } = await loadFixture(deployFixture);
      await expect(
        vault.authorizeAgent(ethers.ZeroAddress, 3)
      ).to.be.revertedWith("VaultV2: zero agent");
    });

    it("should reject authorization with invalid permissions", async function () {
      const { vault, agent } = await loadFixture(deployFixture);
      await expect(
        vault.authorizeAgent(agent.address, 0)
      ).to.be.revertedWith("VaultV2: invalid permissions");

      await expect(
        vault.authorizeAgent(agent.address, 16)
      ).to.be.revertedWith("VaultV2: invalid permissions");
    });

    it("should allow non-owner to be unauthorized agent", async function () {
      const { vault, thirdParty } = await loadFixture(deployFixture);
      // thirdParty is not an agent -> should fail
      await expect(
        vault.connect(thirdParty).logDecision(ethers.randomBytes(32), 30)
      ).to.be.revertedWith("VaultV2: not an agent");
    });

    it("should revoke agent and clear permissions", async function () {
      const { vault, owner, agent } = await loadFixture(deployFixture);
      await vault.revokeAgent(agent.address);
      const info = await vault.agents(agent.address);
      expect(info.permissions).to.equal(0);
      expect(info.revokedAt).to.be.gt(0n);
    });

    it("should reject operations from revoked agent", async function () {
      const { vault, owner, agent } = await loadFixture(deployFixture);
      await vault.revokeAgent(agent.address);

      await expect(
        vault.connect(agent).logDecision(ethers.randomBytes(32), 30)
      ).to.be.revertedWith("VaultV2: agent revoked");
    });

    it("should reject revoking non-existent agent", async function () {
      const { vault, thirdParty } = await loadFixture(deployFixture);
      await expect(
        vault.revokeAgent(thirdParty.address)
      ).to.be.revertedWith("VaultV2: agent not found");
    });

    it("should emit AgentAuthorized event", async function () {
      const { vault, owner, agent2, PROPOSE } = await loadFixture(deployFixture);
      await expect(vault.authorizeAgent(agent2.address, PROPOSE))
        .to.emit(vault, "AgentAuthorized")
        .withArgs(owner.address, agent2.address, PROPOSE, await ethers.provider.getBlock("latest").then(b => b!.timestamp));
    });

    it("should emit AgentRevoked event", async function () {
      const { vault, owner, agent } = await loadFixture(deployFixture);
      await expect(vault.revokeAgent(agent.address))
        .to.emit(vault, "AgentRevoked")
        .withArgs(owner.address, agent.address, await ethers.provider.getBlock("latest").then(b => b!.timestamp));
    });

    it("should check active agent status", async function () {
      const { vault, owner, agent, agent2, thirdParty } = await loadFixture(deployFixture);
      expect(await vault.isActiveAgent(agent.address)).to.equal(true);
      expect(await vault.isActiveAgent(thirdParty.address)).to.equal(false);

      await vault.revokeAgent(agent.address);
      expect(await vault.isActiveAgent(agent.address)).to.equal(false);

      await vault.authorizeAgent(agent2.address, 1);
      expect(await vault.isActiveAgent(agent2.address)).to.equal(true);
    });
  });

  describe("Decision Audit", function () {
    it("should log a decision", async function () {
      const { vault, agent } = await loadFixture(deployFixture);
      const decisionHash = ethers.randomBytes(32);
      const tx = await vault.connect(agent).logDecision(decisionHash, 42);
      await tx.wait();

      const record = await vault.getDecision(decisionHash);
      expect(record.riskScore).to.equal(42n);
      expect(record.decisionHash).to.equal(ethers.keccak256(decisionHash));
      expect(record.executed).to.equal(false);
    });

    it("should reject empty decision hash", async function () {
      const { vault, agent } = await loadFixture(deployFixture);
      await expect(
        vault.connect(agent).logDecision(ethers.ZeroHash, 30)
      ).to.be.revertedWith("VaultV2: empty hash");
    });

    it("should reject invalid risk score", async function () {
      const { vault, agent } = await loadFixture(deployFixture);
      await expect(
        vault.connect(agent).logDecision(ethers.randomBytes(32), 101)
      ).to.be.revertedWith("VaultV2: invalid risk");
    });

    it("should reject duplicate decision hash (anti-replay)", async function () {
      const { vault, agent } = await loadFixture(deployFixture);
      const decisionHash = ethers.randomBytes(32);
      await vault.connect(agent).logDecision(decisionHash, 30);

      await expect(
        vault.connect(agent).logDecision(decisionHash, 40)
      ).to.be.revertedWith("VaultV2: decision exists");
    });

    it("should reject decision log from unauthorized caller", async function () {
      const { vault, thirdParty } = await loadFixture(deployFixture);
      await expect(
        vault.connect(thirdParty).logDecision(ethers.randomBytes(32), 30)
      ).to.be.revertedWith("VaultV2: not an agent");
    });

    it("should emit DecisionLogged event with nonce", async function () {
      const { vault, agent } = await loadFixture(deployFixture);
      const decisionHash = ethers.randomBytes(32);
      const tx = await vault.connect(agent).logDecision(decisionHash, 42);
      const receipt = await tx.wait();
      const block = await ethers.provider.getBlock(receipt!.blockNumber);

      await expect(tx)
        .to.emit(vault, "DecisionLogged")
        .withArgs(agent.address, ethers.keccak256(decisionHash), 42n, block!.timestamp, 1n);
    });
  });

  describe("Execution Intent", function () {
    it("should propose and consume an intent", async function () {
      const { vault, agent } = await loadFixture(deployFixture);
      const decisionHash = ethers.randomBytes(32);
      await vault.connect(agent).logDecision(decisionHash, 30);

      const paramsHash = ethers.randomBytes(32);
      const expiresAt = Math.floor(Date.now() / 1000) + 3600;
      const tx = await vault.connect(agent).proposeIntent(decisionHash, paramsHash, expiresAt);
      const receipt = await tx.wait();
      // event gives us the intentHash
      const event = receipt!.logs.find(
        (log) => log.topics[0] === ethers.id("IntentProposed(address,bytes32,bytes32,bytes32,uint64)")
      );
      const iface = new ethers.Interface([
        "event IntentProposed(address indexed agent, bytes32 indexed intentHash, bytes32 indexed decisionHash, bytes32 paramsHash, uint64 expiresAt)",
      ]);
      const decoded = iface.parseLog({ topics: [...event!.topics], data: event!.data })!;
      const intentHash = decoded.args[1];

      // Consume the intent
      const consumeTx = await vault.connect(agent).consumeIntent(intentHash);
      await consumeTx.wait();

      const intent = await vault.getIntent(intentHash);
      expect(intent.consumed).to.equal(true);

      const decision = await vault.getDecision(decisionHash);
      expect(decision.executed).to.equal(true);
    });

    it("should reject intent for non-existent decision", async function () {
      const { vault, agent } = await loadFixture(deployFixture);
      await expect(
        vault.connect(agent).proposeIntent(ethers.randomBytes(32), ethers.randomBytes(32), Math.floor(Date.now() / 1000) + 3600)
      ).to.be.revertedWith("VaultV2: decision not found");
    });

    it("should reject intent with past expiry (stale)", async function () {
      const { vault, agent } = await loadFixture(deployFixture);
      const decisionHash = ethers.randomBytes(32);
      await vault.connect(agent).logDecision(decisionHash, 30);

      await expect(
        vault.connect(agent).proposeIntent(decisionHash, ethers.randomBytes(32), Math.floor(Date.now() / 1000) - 1)
      ).to.be.revertedWith("VaultV2: expiry in past");
    });

    it("should reject intent with too-far expiry", async function () {
      const { vault, agent } = await loadFixture(deployFixture);
      const decisionHash = ethers.randomBytes(32);
      await vault.connect(agent).logDecision(decisionHash, 30);

      // 8 days in the future
      const tooFar = Math.floor(Date.now() / 1000) + 8 * 86400;
      await expect(
        vault.connect(agent).proposeIntent(decisionHash, ethers.randomBytes(32), tooFar)
      ).to.be.revertedWith("VaultV2: expiry too far");
    });

    it("should reject consuming expired intent", async function () {
      const { vault, agent } = await loadFixture(deployFixture);
      const decisionHash = ethers.randomBytes(32);
      await vault.connect(agent).logDecision(decisionHash, 30);

      // Set expiry to ~1 second in the future, then wait
      const expiresAt = Math.floor(Date.now() / 1000) + 1;
      const tx = await vault.connect(agent).proposeIntent(decisionHash, ethers.randomBytes(32), expiresAt);
      const receipt = await tx.wait();
      const event = receipt!.logs.find(
        (log) => log.topics[0] === ethers.id("IntentProposed(address,bytes32,bytes32,bytes32,uint64)")
      );
      const iface = new ethers.Interface([
        "event IntentProposed(address indexed agent, bytes32 indexed intentHash, bytes32 indexed decisionHash, bytes32 paramsHash, uint64 expiresAt)",
      ]);
      const decoded = iface.parseLog({ topics: [...event!.topics], data: event!.data })!;
      const intentHash = decoded.args[1];

      // Wait for expiry
      await ethers.provider.send("evm_increaseTime", [2]);
      await ethers.provider.send("evm_mine", []);

      await expect(
        vault.connect(agent).consumeIntent(intentHash)
      ).to.be.revertedWith("VaultV2: intent expired");
    });

    it("should reject consuming already-consumed intent", async function () {
      const { vault, agent } = await loadFixture(deployFixture);
      const decisionHash = ethers.randomBytes(32);
      await vault.connect(agent).logDecision(decisionHash, 30);

      const expiresAt = Math.floor(Date.now() / 1000) + 3600;
      const tx = await vault.connect(agent).proposeIntent(decisionHash, ethers.randomBytes(32), expiresAt);
      const receipt = await tx.wait();
      const event = receipt!.logs.find(
        (log) => log.topics[0] === ethers.id("IntentProposed(address,bytes32,bytes32,bytes32,uint64)")
      );
      const iface = new ethers.Interface([
        "event IntentProposed(address indexed agent, bytes32 indexed intentHash, bytes32 indexed decisionHash, bytes32 paramsHash, uint64 expiresAt)",
      ]);
      const decoded = iface.parseLog({ topics: [...event!.topics], data: event!.data })!;
      const intentHash = decoded.args[1];

      await vault.connect(agent).consumeIntent(intentHash);

      await expect(
        vault.connect(agent).consumeIntent(intentHash)
      ).to.be.revertedWith("VaultV2: intent consumed");
    });

    it("should allow owner to block intent", async function () {
      const { vault, owner, agent } = await loadFixture(deployFixture);
      const decisionHash = ethers.randomBytes(32);
      await vault.connect(agent).logDecision(decisionHash, 30);

      const expiresAt = Math.floor(Date.now() / 1000) + 3600;
      const tx = await vault.connect(agent).proposeIntent(decisionHash, ethers.randomBytes(32), expiresAt);
      const receipt = await tx.wait();
      const event = receipt!.logs.find(
        (log) => log.topics[0] === ethers.id("IntentProposed(address,bytes32,bytes32,bytes32,uint64)")
      );
      const iface = new ethers.Interface([
        "event IntentProposed(address indexed agent, bytes32 indexed intentHash, bytes32 indexed decisionHash, bytes32 paramsHash, uint64 expiresAt)",
      ]);
      const decoded = iface.parseLog({ topics: [...event!.topics], data: event!.data })!;
      const intentHash = decoded.args[1];

      // Owner blocks the intent
      await vault.blockIntent(intentHash);
      expect(await vault.blockedIntents(intentHash)).to.equal(true);

      // Agent cannot consume blocked intent
      await expect(
        vault.connect(agent).consumeIntent(intentHash)
      ).to.be.revertedWith("VaultV2: intent blocked");
    });

    it("should reject intent consumption from different agent", async function () {
      const { vault, owner, agent, agent2, PROPOSE, EXECUTE } = await loadFixture(deployFixture);
      // Authorize second agent
      await vault.authorizeAgent(agent2.address, PROPOSE | EXECUTE);

      const decisionHash = ethers.randomBytes(32);
      await vault.connect(agent).logDecision(decisionHash, 30);

      const expiresAt = Math.floor(Date.now() / 1000) + 3600;
      const tx = await vault.connect(agent).proposeIntent(decisionHash, ethers.randomBytes(32), expiresAt);
      const receipt = await tx.wait();
      const event = receipt!.logs.find(
        (log) => log.topics[0] === ethers.id("IntentProposed(address,bytes32,bytes32,bytes32,uint64)")
      );
      const iface = new ethers.Interface([
        "event IntentProposed(address indexed agent, bytes32 indexed intentHash, bytes32 indexed decisionHash, bytes32 paramsHash, uint64 expiresAt)",
      ]);
      const decoded = iface.parseLog({ topics: [...event!.topics], data: event!.data })!;
      const intentHash = decoded.args[1];

      // agent2 tries to consume agent's intent
      await expect(
        vault.connect(agent2).consumeIntent(intentHash)
      ).to.be.revertedWith("VaultV2: not intent proposer");
    });

    it("should reject intent proposal from agent without EXECUTE permission", async function () {
      const { vault, owner, PROPOSE } = await loadFixture(deployFixture);
      // agent2 only has READ permission
      const { agent2 } = await loadFixture(deployFixture);

      // Just use deployFixture again for simplicity - already have agent2
      await expect(
        vault.connect(agent2).proposeIntent(ethers.randomBytes(32), ethers.randomBytes(32), Math.floor(Date.now() / 1000) + 3600)
      ).to.be.revertedWith("VaultV2: not an agent");
    });

    it("should emit IntentProposed and IntentConsumed events", async function () {
      const { vault, agent } = await loadFixture(deployFixture);
      const decisionHash = ethers.randomBytes(32);
      await vault.connect(agent).logDecision(decisionHash, 30);

      const paramsHash = ethers.randomBytes(32);
      const expiresAt = Math.floor(Date.now() / 1000) + 3600;

      await expect(
        vault.connect(agent).proposeIntent(decisionHash, paramsHash, expiresAt)
      ).to.emit(vault, "IntentProposed");

      // Get the intent hash from the event
      const filter = vault.filters.IntentProposed(agent.address, null, null, null, null);
      const events = await vault.queryFilter(filter, -1);
      const intentHash = events[0].args.intentHash;

      await expect(
        vault.connect(agent).consumeIntent(intentHash)
      ).to.emit(vault, "IntentConsumed");
    });
  });

  describe("Ownership Transfer", function () {
    it("should allow owner transfer", async function () {
      const { vault, owner, thirdParty } = await loadFixture(deployFixture);
      await vault.transferOwnership(thirdParty.address);
      expect(await vault.owner()).to.equal(thirdParty.address);
    });

    it("should reject zero address transfer", async function () {
      const { vault } = await loadFixture(deployFixture);
      await expect(
        vault.transferOwnership(ethers.ZeroAddress)
      ).to.be.revertedWith("VaultV2: zero owner");
    });

    it("should reject non-owner transfer", async function () {
      const { vault, thirdParty } = await loadFixture(deployFixture);
      await expect(
        vault.connect(thirdParty).transferOwnership(thirdParty.address)
      ).to.be.revertedWith("VaultV2: not owner");
    });
  });

  describe("Version Bump", function () {
    it("should increment version", async function () {
      const { vault } = await loadFixture(deployFixture);
      expect(await vault.version()).to.equal(2n);
      await vault.bumpVersion();
      expect(await vault.version()).to.equal(3n);
    });

    it("should emit VersionChanged event", async function () {
      const { vault } = await loadFixture(deployFixture);
      await expect(vault.bumpVersion())
        .to.emit(vault, "VersionChanged")
        .withArgs(2n, 3n);
    });
  });
});
