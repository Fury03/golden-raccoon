// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title GoldRaccoonVaultV2
 * @notice Non-custodial authorization and audit contract.
 *
 * V2 implements:
 *  - Owner-based authorization for agents.
 *  - Multi-agent support with per-agent permissions.
 *  - Revocation, emergency pause, and version tracking.
 *  - Decision, intent, and execution audit logging.
 *  - Replay/stale intent protection via nonce and expiry.
 *
 * The contract NEVER holds user funds or executes trades autonomously.
 */
contract GoldRaccoonVaultV2 {
    // ──────────────────────────────────────────────
    //  Types
    // ──────────────────────────────────────────────

    /// @notice Agent permission bitmask.
    /// @dev Bits: 0 = read, 1 = propose decision, 2 = execute, 3 = manage
    uint8 public constant PERMISSION_READ        = 1 << 0;
    uint8 public constant PERMISSION_PROPOSE     = 1 << 1;
    uint8 public constant PERMISSION_EXECUTE     = 1 << 2;
    uint8 public constant PERMISSION_MANAGE      = 1 << 3;

    /// @notice Stores agent info.
    struct AgentInfo {
        address agentAddress;
        uint8 permissions;
        uint64 authorizedAt;
        uint64 revokedAt;
    }

    /// @notice A recorded decision hash with metadata.
    struct DecisionRecord {
        bytes32 decisionHash;
        uint256 riskScore;
        uint64 timestamp;
        uint64 nonce;
        bool executed;
    }

    /// @notice An execution intent proposed by an agent.
    struct ExecutionIntent {
        bytes32 intentHash;
        address agent;
        bytes32 decisionHash;
        bytes32 paramsHash;
        uint64 expiresAt;
        bool consumed;
    }

    // ──────────────────────────────────────────────
    //  State
    // ──────────────────────────────────────────────

    address public owner;
    bool public paused;
    uint256 public version;
    uint64 public nonce;

    /// @notice All agents ever authorized (address -> AgentInfo).
    mapping(address => AgentInfo) public agents;

    /// @notice Active agent addresses list for enumeration.
    address[] private _activeAgents;

    /// @notice Decision records by hash.
    mapping(bytes32 => DecisionRecord) public decisions;

    /// @notice Execution intents by hash.
    mapping(bytes32 => ExecutionIntent) public intents;

    /// @notice Blocked intent hashes (for revocation before consumption).
    mapping(bytes32 => bool) public blockedIntents;

    // ──────────────────────────────────────────────
    //  Events
    // ──────────────────────────────────────────────

    /// @notice Contract version updated.
    event VersionChanged(uint256 indexed oldVersion, uint256 indexed newVersion);

    /// @notice Agent authorized.
    event AgentAuthorized(
        address indexed owner,
        address indexed agent,
        uint8 permissions,
        uint64 authorizedAt
    );

    /// @notice Agent revoked.
    event AgentRevoked(
        address indexed owner,
        address indexed agent,
        uint64 revokedAt
    );

    /// @notice Emergency pause toggled.
    event PauseToggled(address indexed caller, bool paused, uint64 timestamp);

    /// @notice Decision logged by an agent.
    event DecisionLogged(
        address indexed agent,
        bytes32 indexed decisionHash,
        uint256 riskScore,
        uint64 timestamp,
        uint64 nonce
    );

    /// @notice Execution intent proposed.
    event IntentProposed(
        address indexed agent,
        bytes32 indexed intentHash,
        bytes32 indexed decisionHash,
        bytes32 paramsHash,
        uint64 expiresAt
    );

    /// @notice Execution intent consumed (executed).
    event IntentConsumed(
        address indexed agent,
        bytes32 indexed intentHash,
        uint64 timestamp
    );

    /// @notice Execution intent revoked before consumption.
    event IntentRevoked(
        address indexed agent,
        bytes32 indexed intentHash,
        uint64 timestamp
    );

    // ──────────────────────────────────────────────
    //  Modifiers
    // ──────────────────────────────────────────────

    modifier onlyOwner() {
        require(msg.sender == owner, "VaultV2: not owner");
        _;
    }

    modifier onlyAgentWithPermission(uint8 requiredPermission) {
        AgentInfo storage agent = agents[msg.sender];
        require(agent.agentAddress == msg.sender, "VaultV2: not an agent");
        require(agent.revokedAt == 0, "VaultV2: agent revoked");
        require(agent.permissions & requiredPermission == requiredPermission, "VaultV2: missing permission");
        _;
    }

    modifier whenNotPaused() {
        require(!paused, "VaultV2: contract paused");
        _;
    }

    // ──────────────────────────────────────────────
    //  Constructor
    // ──────────────────────────────────────────────

    constructor() {
        owner = msg.sender;
        version = 2;
        emit VersionChanged(1, 2);
    }

    // ──────────────────────────────────────────────
    //  Owner management
    // ──────────────────────────────────────────────

    /// @notice Transfer ownership.
    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "VaultV2: zero owner");
        owner = newOwner;
    }

    /// @notice Increment version.
    function bumpVersion() external onlyOwner {
        uint256 oldVersion = version;
        unchecked { version++; }
        emit VersionChanged(oldVersion, version);
    }

    // ──────────────────────────────────────────────
    //  Pause
    // ──────────────────────────────────────────────

    /// @notice Toggle emergency pause. Only owner can pause/unpause.
    function togglePause() external onlyOwner {
        paused = !paused;
        emit PauseToggled(msg.sender, paused, uint64(block.timestamp));
    }

    // ──────────────────────────────────────────────
    //  Agent authorization
    // ──────────────────────────────────────────────

    /// @notice Authorize a new agent with given permissions.
    function authorizeAgent(address agentAddress, uint8 permissions) external onlyOwner {
        require(agentAddress != address(0), "VaultV2: zero agent");
        require(permissions > 0 && permissions <= 15, "VaultV2: invalid permissions");

        AgentInfo storage existing = agents[agentAddress];

        if (existing.agentAddress == address(0)) {
            // New agent
            _activeAgents.push(agentAddress);
        }

        existing.agentAddress = agentAddress;
        existing.permissions = permissions;
        existing.authorizedAt = uint64(block.timestamp);
        existing.revokedAt = 0;

        emit AgentAuthorized(msg.sender, agentAddress, permissions, existing.authorizedAt);
    }

    /// @notice Revoke an agent.
    function revokeAgent(address agentAddress) external onlyOwner {
        AgentInfo storage agent = agents[agentAddress];
        require(agent.agentAddress == agentAddress, "VaultV2: agent not found");
        require(agent.revokedAt == 0, "VaultV2: already revoked");

        agent.revokedAt = uint64(block.timestamp);
        agent.permissions = 0;

        emit AgentRevoked(msg.sender, agentAddress, agent.revokedAt);
    }

    /// @notice Get active agent count.
    function activeAgentCount() external view returns (uint256) {
        return _activeAgents.length;
    }

    /// @notice Check if an address is an active agent.
    function isActiveAgent(address agentAddress) external view returns (bool) {
        AgentInfo storage agent = agents[agentAddress];
        return agent.agentAddress == agentAddress && agent.revokedAt == 0;
    }

    // ──────────────────────────────────────────────
    //  Decision audit
    // ──────────────────────────────────────────────

    /// @notice Log a decision hash with risk score.
    /// @dev Reverts if decision hash was already logged (anti-replay).
    function logDecision(bytes32 decisionHash, uint256 riskScore)
        external
        onlyAgentWithPermission(PERMISSION_PROPOSE)
        whenNotPaused
    {
        require(decisionHash != bytes32(0), "VaultV2: empty hash");
        require(riskScore <= 100, "VaultV2: invalid risk");
        require(decisions[decisionHash].timestamp == 0, "VaultV2: decision exists");

        unchecked { nonce++; }

        decisions[decisionHash] = DecisionRecord({
            decisionHash: decisionHash,
            riskScore: riskScore,
            timestamp: uint64(block.timestamp),
            nonce: nonce,
            executed: false
        });

        emit DecisionLogged(msg.sender, decisionHash, riskScore, uint64(block.timestamp), nonce);
    }

    /// @notice Get a decision record.
    function getDecision(bytes32 decisionHash) external view returns (DecisionRecord memory) {
        return decisions[decisionHash];
    }

    // ──────────────────────────────────────────────
    //  Execution intent
    // ──────────────────────────────────────────────

    /// @notice Propose an execution intent for a previously logged decision.
    /// @dev The intent has an expiry to prevent stale execution.
    function proposeIntent(
        bytes32 decisionHash,
        bytes32 paramsHash,
        uint64 expiresAt
    )
        external
        onlyAgentWithPermission(PERMISSION_EXECUTE)
        whenNotPaused
        returns (bytes32 intentHash)
    {
        DecisionRecord storage decision = decisions[decisionHash];
        require(decision.timestamp > 0, "VaultV2: decision not found");
        require(!decision.executed, "VaultV2: decision executed");
        require(expiresAt > block.timestamp, "VaultV2: expiry in past");
        require(expiresAt <= block.timestamp + 7 days, "VaultV2: expiry too far");

        intentHash = keccak256(abi.encodePacked(decisionHash, paramsHash, expiresAt, nonce));
        require(intents[intentHash].agent == address(0), "VaultV2: intent exists");

        intents[intentHash] = ExecutionIntent({
            intentHash: intentHash,
            agent: msg.sender,
            decisionHash: decisionHash,
            paramsHash: paramsHash,
            expiresAt: expiresAt,
            consumed: false
        });

        emit IntentProposed(msg.sender, intentHash, decisionHash, paramsHash, expiresAt);
    }

    /// @notice Consume (execute) an intent. Marks both intent and decision as executed.
    /// @dev In V2 this is purely an audit record; actual swap/transfer occurs off-chain.
    function consumeIntent(bytes32 intentHash)
        external
        onlyAgentWithPermission(PERMISSION_EXECUTE)
        whenNotPaused
    {
        ExecutionIntent storage intent = intents[intentHash];
        require(intent.agent != address(0), "VaultV2: intent not found");
        require(!intent.consumed, "VaultV2: intent consumed");
        require(!blockedIntents[intentHash], "VaultV2: intent blocked");
        require(intent.expiresAt >= block.timestamp, "VaultV2: intent expired");
        require(intent.agent == msg.sender, "VaultV2: not intent proposer");

        intent.consumed = true;

        DecisionRecord storage decision = decisions[intent.decisionHash];
        decision.executed = true;

        emit IntentConsumed(msg.sender, intentHash, uint64(block.timestamp));
    }

    /// @notice Block an intent (owner override, e.g. if stale or suspicious).
    function blockIntent(bytes32 intentHash) external onlyOwner {
        ExecutionIntent storage intent = intents[intentHash];
        require(intent.agent != address(0), "VaultV2: intent not found");
        require(!intent.consumed, "VaultV2: already consumed");

        blockedIntents[intentHash] = true;

        emit IntentRevoked(intent.agent, intentHash, uint64(block.timestamp));
    }

    /// @notice Get an intent record.
    function getIntent(bytes32 intentHash) external view returns (ExecutionIntent memory) {
        return intents[intentHash];
    }
}
