#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, symbol_short,
    Address, BytesN, Env, String, Symbol, Vec,
};

const INSTANCE_TTL_THRESHOLD: u32 = 30 * 24 * 60 * 60 / 5;
const INSTANCE_TTL_EXTEND_TO: u32 = 120 * 24 * 60 * 60 / 5;
const RECORD_TTL_THRESHOLD: u32 = 60 * 24 * 60 * 60 / 5;
const RECORD_TTL_EXTEND_TO: u32 = 365 * 24 * 60 * 60 / 5;
const MAX_FUTURE_SECONDS: u64 = 300;
const MAX_INTENT_EXPIRY_SECONDS: u64 = 7 * 24 * 60 * 60;
const SYMBOL_ADMIN: Symbol = symbol_short!("admin");
const SYMBOL_INIT: Symbol = symbol_short!("init");
const SYMBOL_PAUSED: Symbol = symbol_short!("paused");
const SYMBOL_VERSION: Symbol = symbol_short!("version");
const SYMBOL_PUB_PREFIX: Symbol = symbol_short!("publisher");
const SYMBOL_REC_PREFIX: Symbol = symbol_short!("record");
const SYMBOL_INT_PREFIX: Symbol = symbol_short!("intent");

// ─── Types ──────────────────────────────────────────────

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Admin,
    Initialized,
    Paused,
    Version,
    Publisher(Address),
    Record(BytesN<32>, Symbol),
    Decision(BytesN<32>),
    Intent(BytesN<32>),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RiskRecord {
    pub asset_id: BytesN<32>,
    pub network: Symbol,
    pub asset_label: String,
    pub score: u32,
    pub verdict: Symbol,
    pub report_hash: BytesN<32>,
    pub evidence_uri: String,
    pub publisher: Address,
    pub updated_at: u64,
    pub ledger: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DecisionLog {
    pub decision_hash: BytesN<32>,
    pub risk_score: u32,
    pub publisher: Address,
    pub timestamp: u64,
    pub executed: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ExecutionIntent {
    pub intent_hash: BytesN<32>,
    pub decision_hash: BytesN<32>,
    pub params_hash: BytesN<32>,
    pub proposer: Address,
    pub expires_at: u64,
    pub consumed: bool,
}

// ─── Events ─────────────────────────────────────────────

#[contractevent]
pub struct VersionChanged {
    pub old_version: u32,
    pub new_version: u32,
}

#[contractevent]
pub struct RegistryInitialized {
    #[topic]
    pub admin: Address,
    pub version: u32,
}

#[contractevent]
pub struct PauseToggled {
    #[topic]
    pub admin: Address,
    pub paused: bool,
}

#[contractevent]
pub struct PublisherAuthorizationChanged {
    #[topic]
    pub publisher: Address,
    pub authorized: bool,
}

#[contractevent]
pub struct RiskPublished {
    #[topic]
    pub asset_id: BytesN<32>,
    #[topic]
    pub network: Symbol,
    #[topic]
    pub publisher: Address,
    pub score: u32,
    pub verdict: Symbol,
    pub report_hash: BytesN<32>,
    pub updated_at: u64,
}

#[contractevent]
pub struct DecisionLogged {
    #[topic]
    pub publisher: Address,
    #[topic]
    pub decision_hash: BytesN<32>,
    pub risk_score: u32,
    pub timestamp: u64,
}

#[contractevent]
pub struct IntentProposed {
    #[topic]
    pub proposer: Address,
    #[topic]
    pub intent_hash: BytesN<32>,
    pub decision_hash: BytesN<32>,
    pub expires_at: u64,
}

#[contractevent]
pub struct IntentConsumed {
    #[topic]
    pub proposer: Address,
    #[topic]
    pub intent_hash: BytesN<32>,
    pub timestamp: u64,
}

#[contractevent]
pub struct IntentRevoked {
    #[topic]
    pub admin: Address,
    #[topic]
    pub intent_hash: BytesN<32>,
    pub timestamp: u64,
}

// ─── Errors ─────────────────────────────────────────────

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum RegistryError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    UnauthorizedPublisher = 3,
    InvalidScore = 4,
    FutureTimestamp = 5,
    StaleReport = 6,
    ContractPaused = 7,
    DecisionExists = 8,
    DecisionNotFound = 9,
    IntentExists = 10,
    IntentNotFound = 11,
    IntentConsumed = 12,
    IntentExpired = 13,
    IntentRevokedByAdmin = 14,
    InvalidExpiry = 15,
    FutureExpiry = 16,
}

// ─── Contract ───────────────────────────────────────────

#[contract]
pub struct RiskRegistry;

fn bump_instance_ttl(env: &Env) {
    env.storage().instance().extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND_TO);
}

fn require_initialized(env: &Env) -> Result<(), RegistryError> {
    if env.storage().instance().has(&DataKey::Initialized) {
        bump_instance_ttl(env);
        Ok(())
    } else {
        Err(RegistryError::NotInitialized)
    }
}

fn require_not_paused(env: &Env) -> Result<(), RegistryError> {
    if env.storage().instance().get::<DataKey, bool>(&DataKey::Paused).unwrap_or(false) {
        Err(RegistryError::ContractPaused)
    } else {
        Ok(())
    }
}

#[contractimpl]
impl RiskRegistry {
    // ──────── Initialization ────────

    pub fn initialize(env: Env, admin: Address, publishers: Vec<Address>) -> Result<(), RegistryError> {
        if env.storage().instance().has(&DataKey::Initialized) {
            return Err(RegistryError::AlreadyInitialized);
        }

        admin.require_auth();
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Initialized, &true);
        env.storage().instance().set(&DataKey::Paused, &false);
        env.storage().instance().set(&DataKey::Version, &2u32);

        for publisher in publishers.iter() {
            let key = DataKey::Publisher(publisher.clone());
            env.storage().persistent().set(&key, &true);
            env.storage().persistent().extend_ttl(&key, RECORD_TTL_THRESHOLD, RECORD_TTL_EXTEND_TO);
        }

        bump_instance_ttl(&env);
        RegistryInitialized {
            admin,
            version: 2,
        }
        .publish(&env);
        Ok(())
    }

    // ──────── Pause ────────

    pub fn toggle_pause(env: Env) -> Result<(), RegistryError> {
        require_initialized(&env)?;
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();

        let paused = !env
            .storage()
            .instance()
            .get::<DataKey, bool>(&DataKey::Paused)
            .unwrap_or(false);
        env.storage().instance().set(&DataKey::Paused, &paused);
        PauseToggled {
            admin,
            paused,
        }
        .publish(&env);
        Ok(())
    }

    pub fn is_paused(env: Env) -> bool {
        env.storage()
            .instance()
            .get::<DataKey, bool>(&DataKey::Paused)
            .unwrap_or(false)
    }

    // ──────── Version ────────

    pub fn bump_version(env: Env) -> Result<(), RegistryError> {
        require_initialized(&env)?;
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();

        let old_version: u32 = env.storage().instance().get(&DataKey::Version).unwrap_or(1);
        let new_version = old_version + 1;
        env.storage().instance().set(&DataKey::Version, &new_version);
        VersionChanged {
            old_version,
            new_version,
        }
        .publish(&env);
        Ok(())
    }

    pub fn version(env: Env) -> u32 {
        env.storage()
            .instance()
            .get::<DataKey, u32>(&DataKey::Version)
            .unwrap_or(1)
    }

    // ──────── Publisher management ────────

    pub fn set_publisher(
        env: Env,
        publisher: Address,
        authorized: bool,
    ) -> Result<(), RegistryError> {
        require_initialized(&env)?;
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        let key = DataKey::Publisher(publisher.clone());

        if authorized {
            env.storage().persistent().set(&key, &true);
            env.storage()
                .persistent()
                .extend_ttl(&key, RECORD_TTL_THRESHOLD, RECORD_TTL_EXTEND_TO);
        } else {
            env.storage().persistent().remove(&key);
        }
        PublisherAuthorizationChanged {
            publisher,
            authorized,
        }
        .publish(&env);
        Ok(())
    }

    pub fn is_publisher(env: Env, publisher: Address) -> bool {
        env.storage()
            .persistent()
            .get(&DataKey::Publisher(publisher))
            .unwrap_or(false)
    }

    pub fn admin(env: Env) -> Result<Address, RegistryError> {
        require_initialized(&env)?;
        Ok(env.storage().instance().get(&DataKey::Admin).unwrap())
    }

    // ──────── Risk publishing ────────

    #[allow(clippy::too_many_arguments)]
    pub fn publish_risk(
        env: Env,
        publisher: Address,
        asset_id: BytesN<32>,
        network: Symbol,
        asset_label: String,
        score: u32,
        verdict: Symbol,
        report_hash: BytesN<32>,
        evidence_uri: String,
        updated_at: u64,
    ) -> Result<RiskRecord, RegistryError> {
        require_initialized(&env)?;
        require_not_paused(&env)?;
        publisher.require_auth();

        if !Self::is_publisher(env.clone(), publisher.clone()) {
            return Err(RegistryError::UnauthorizedPublisher);
        }
        if score > 100 {
            return Err(RegistryError::InvalidScore);
        }
        if updated_at > env.ledger().timestamp().saturating_add(MAX_FUTURE_SECONDS) {
            return Err(RegistryError::FutureTimestamp);
        }

        let key = DataKey::Record(asset_id.clone(), network.clone());
        if let Some(existing) = env.storage().persistent().get::<DataKey, RiskRecord>(&key) {
            if updated_at <= existing.updated_at {
                return Err(RegistryError::StaleReport);
            }
        }

        let record = RiskRecord {
            asset_id: asset_id.clone(),
            network: network.clone(),
            asset_label,
            score,
            verdict: verdict.clone(),
            report_hash: report_hash.clone(),
            evidence_uri,
            publisher: publisher.clone(),
            updated_at,
            ledger: env.ledger().sequence(),
        };
        env.storage().persistent().set(&key, &record);
        env.storage()
            .persistent()
            .extend_ttl(&key, RECORD_TTL_THRESHOLD, RECORD_TTL_EXTEND_TO);
        RiskPublished {
            asset_id,
            network,
            publisher,
            score,
            verdict,
            report_hash,
            updated_at,
        }
        .publish(&env);
        Ok(record)
    }

    // ──────── Risk reading ────────

    pub fn get_risk(
        env: Env,
        asset_id: BytesN<32>,
        network: Symbol,
    ) -> Option<RiskRecord> {
        let key = DataKey::Record(asset_id, network);
        let value = env.storage().persistent().get(&key);
        if value.is_some() {
            env.storage()
                .persistent()
                .extend_ttl(&key, RECORD_TTL_THRESHOLD, RECORD_TTL_EXTEND_TO);
        }
        value
    }

    // ──────── Decision audit ────────

    pub fn log_decision(
        env: Env,
        publisher: Address,
        decision_hash: BytesN<32>,
        risk_score: u32,
    ) -> Result<DecisionLog, RegistryError> {
        require_initialized(&env)?;
        require_not_paused(&env)?;
        publisher.require_auth();

        if !Self::is_publisher(env.clone(), publisher.clone()) {
            return Err(RegistryError::UnauthorizedPublisher);
        }
        if risk_score > 100 {
            return Err(RegistryError::InvalidScore);
        }

        let key = DataKey::Decision(decision_hash.clone());
        if env.storage().persistent().has(&key) {
            return Err(RegistryError::DecisionExists);
        }

        let log = DecisionLog {
            decision_hash: decision_hash.clone(),
            risk_score,
            publisher: publisher.clone(),
            timestamp: env.ledger().timestamp(),
            executed: false,
        };
        env.storage().persistent().set(&key, &log);
        env.storage()
            .persistent()
            .extend_ttl(&key, RECORD_TTL_THRESHOLD, RECORD_TTL_EXTEND_TO);

        DecisionLogged {
            publisher,
            decision_hash,
            risk_score,
            timestamp: env.ledger().timestamp(),
        }
        .publish(&env);
        Ok(log)
    }

    pub fn get_decision(env: Env, decision_hash: BytesN<32>) -> Option<DecisionLog> {
        let key = DataKey::Decision(decision_hash);
        let value = env.storage().persistent().get(&key);
        if value.is_some() {
            env.storage()
                .persistent()
                .extend_ttl(&key, RECORD_TTL_THRESHOLD, RECORD_TTL_EXTEND_TO);
        }
        value
    }

    // ──────── Execution intent ────────

    pub fn propose_intent(
        env: Env,
        proposer: Address,
        decision_hash: BytesN<32>,
        params_hash: BytesN<32>,
        expires_at: u64,
    ) -> Result<ExecutionIntent, RegistryError> {
        require_initialized(&env)?;
        require_not_paused(&env)?;
        proposer.require_auth();

        if !Self::is_publisher(env.clone(), proposer.clone()) {
            return Err(RegistryError::UnauthorizedPublisher);
        }

        let decision_key = DataKey::Decision(decision_hash.clone());
        let decision: DecisionLog = env
            .storage()
            .persistent()
            .get(&decision_key)
            .ok_or(RegistryError::DecisionNotFound)?;
        if decision.executed {
            return Err(RegistryError::DecisionNotFound);
        }

        if expires_at <= env.ledger().timestamp() {
            return Err(RegistryError::InvalidExpiry);
        }
        if expires_at > env.ledger().timestamp().saturating_add(MAX_INTENT_EXPIRY_SECONDS) {
            return Err(RegistryError::FutureExpiry);
        }

        // Compute intent hash
        let mut preimage = decision_hash.clone();
        preimage = preimage.xor(params_hash.clone());
        let intent_hash = env.crypto().sha256(&preimage.into());

        let intent_key = DataKey::Intent(intent_hash.clone());
        if env.storage().persistent().has(&intent_key) {
            return Err(RegistryError::IntentExists);
        }

        let intent = ExecutionIntent {
            intent_hash: intent_hash.clone(),
            decision_hash,
            params_hash,
            proposer: proposer.clone(),
            expires_at,
            consumed: false,
        };
        env.storage().persistent().set(&intent_key, &intent);
        env.storage()
            .persistent()
            .extend_ttl(&intent_key, RECORD_TTL_THRESHOLD, RECORD_TTL_EXTEND_TO);

        IntentProposed {
            proposer,
            intent_hash,
            decision_hash: intent.decision_hash.clone(),
            expires_at,
        }
        .publish(&env);
        Ok(intent)
    }

    pub fn consume_intent(env: Env, caller: Address, intent_hash: BytesN<32>) -> Result<(), RegistryError> {
        require_initialized(&env)?;
        require_not_paused(&env)?;
        caller.require_auth();

        let intent_key = DataKey::Intent(intent_hash.clone());
        let mut intent: ExecutionIntent = env
            .storage()
            .persistent()
            .get(&intent_key)
            .ok_or(RegistryError::IntentNotFound)?;

        if intent.consumed {
            return Err(RegistryError::IntentConsumed);
        }
        if intent.proposer != caller {
            return Err(RegistryError::UnauthorizedPublisher);
        }
        if intent.expires_at < env.ledger().timestamp() {
            return Err(RegistryError::IntentExpired);
        }

        intent.consumed = true;
        env.storage().persistent().set(&intent_key, &intent);

        // Mark the decision as executed
        let decision_key = DataKey::Decision(intent.decision_hash.clone());
        if let Some(mut decision) = env.storage().persistent().get::<DataKey, DecisionLog>(&decision_key) {
            decision.executed = true;
            env.storage().persistent().set(&decision_key, &decision);
        }

        IntentConsumed {
            proposer: caller,
            intent_hash,
            timestamp: env.ledger().timestamp(),
        }
        .publish(&env);
        Ok(())
    }

    pub fn revoke_intent(env: Env, intent_hash: BytesN<32>) -> Result<(), RegistryError> {
        require_initialized(&env)?;
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();

        let intent_key = DataKey::Intent(intent_hash.clone());
        let intent: ExecutionIntent = env
            .storage()
            .persistent()
            .get(&intent_key)
            .ok_or(RegistryError::IntentNotFound)?;

        if intent.consumed {
            return Err(RegistryError::IntentConsumed);
        }

        env.storage().persistent().remove(&intent_key);

        IntentRevoked {
            admin,
            intent_hash,
            timestamp: env.ledger().timestamp(),
        }
        .publish(&env);
        Ok(())
    }

    pub fn get_intent(env: Env, intent_hash: BytesN<32>) -> Option<ExecutionIntent> {
        let key = DataKey::Intent(intent_hash);
        let value = env.storage().persistent().get(&key);
        if value.is_some() {
            env.storage()
                .persistent()
                .extend_ttl(&key, RECORD_TTL_THRESHOLD, RECORD_TTL_EXTEND_TO);
        }
        value
    }
}

#[cfg(test)]
mod test;

