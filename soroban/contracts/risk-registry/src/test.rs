extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    vec, Address, BytesN, Env, String, Symbol,
};

fn setup() -> (Env, RiskRegistryClient<'static>, Address, Address) {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_700_000_000);
    let contract_id = env.register(RiskRegistry, ());
    let client = RiskRegistryClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let publisher = Address::generate(&env);
    let unknown = Address::generate(&env);
    client.initialize(&admin, &vec![&env, publisher.clone()]);
    (env, client, admin, publisher)
}

// ─── Initialization ──────────────────────────────────

#[test]
fn test_initialization() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_700_000_000);
    let contract_id = env.register(RiskRegistry, ());
    let client = RiskRegistryClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let publisher = Address::generate(&env);

    client.initialize(&admin, &vec![&env, publisher.clone()]);
    assert_eq!(client.version(), 2);
    assert!(!client.is_paused());
    assert!(client.is_publisher(&publisher));
    assert!(!client.is_paused());
}

#[test]
fn test_double_initialization_fails() {
    let (_env, client, _admin, _publisher) = setup();
    assert_eq!(
        client.try_initialize(&Address::generate(&_env), &vec![&_env]),
        Err(Ok(RegistryError::AlreadyInitialized))
    );
}

// ─── Pause ───────────────────────────────────────────

#[test]
fn test_toggle_pause() {
    let (env, client, _admin, publisher) = setup();
    assert!(!client.is_paused());

    client.toggle_pause();
    assert!(client.is_paused());

    client.toggle_pause();
    assert!(!client.is_paused());
}

#[test]
fn test_pause_blocks_risk_publishing() {
    let (env, client, _admin, publisher) = setup();
    client.toggle_pause();

    let asset_id = BytesN::from_array(&env, &[7; 32]);
    let report_hash = BytesN::from_array(&env, &[9; 32]);
    assert_eq!(
        client.try_publish_risk(
            &publisher,
            &asset_id,
            &Symbol::new(&env, "testnet"),
            &String::from_str(&env, "USDC"),
            &18,
            &Symbol::new(&env, "low"),
            &report_hash,
            &String::from_str(&env, "ipfs://report"),
            &1_700_000_000,
        ),
        Err(Ok(RegistryError::ContractPaused))
    );
}

#[test]
fn test_pause_blocks_decision_logging() {
    let (env, client, _admin, publisher) = setup();
    client.toggle_pause();

    let decision_hash = BytesN::from_array(&env, &[1; 32]);
    assert_eq!(
        client.try_log_decision(&publisher, &decision_hash, &42),
        Err(Ok(RegistryError::ContractPaused))
    );
}

// ─── Version ─────────────────────────────────────────

#[test]
fn test_bump_version() {
    let (env, client, _admin, _publisher) = setup();
    assert_eq!(client.version(), 2);

    client.bump_version();
    assert_eq!(client.version(), 3);

    client.bump_version();
    assert_eq!(client.version(), 4);
}

// ─── Publisher management ────────────────────────────

#[test]
fn test_admin_can_revoke_publisher() {
    let (_env, client, _admin, publisher) = setup();
    assert!(client.is_publisher(&publisher));
    client.set_publisher(&publisher, &false);
    assert!(!client.is_publisher(&publisher));
}

#[test]
fn test_revoked_publisher_cannot_publish() {
    let (env, client, admin, publisher) = setup();
    client.set_publisher(&publisher, &false);

    let asset_id = BytesN::from_array(&env, &[7; 32]);
    let report_hash = BytesN::from_array(&env, &[9; 32]);
    assert_eq!(
        client.try_publish_risk(
            &publisher,
            &asset_id,
            &Symbol::new(&env, "testnet"),
            &String::from_str(&env, "USDC"),
            &18,
            &Symbol::new(&env, "low"),
            &report_hash,
            &String::from_str(&env, "ipfs://report"),
            &1_700_000_000,
        ),
        Err(Ok(RegistryError::UnauthorizedPublisher))
    );
}

// ─── Risk publishing ─────────────────────────────────

#[test]
fn test_authorized_publisher_can_publish_and_update() {
    let (env, client, _, publisher) = setup();
    let asset_id = BytesN::from_array(&env, &[7; 32]);
    let report_hash = BytesN::from_array(&env, &[9; 32]);
    let network = Symbol::new(&env, "testnet");

    client.publish_risk(
        &publisher,
        &asset_id,
        &network,
        &String::from_str(&env, "USDC:issuer"),
        &18,
        &Symbol::new(&env, "low"),
        &report_hash,
        &String::from_str(&env, "ipfs://report"),
        &1_700_000_000,
    );

    let stored = client.get_risk(&asset_id, &network).unwrap();
    assert_eq!(stored.score, 18);
    assert_eq!(stored.publisher, publisher);

    // Update with newer timestamp
    client.publish_risk(
        &publisher,
        &asset_id,
        &network,
        &String::from_str(&env, "USDC:issuer"),
        &22,
        &Symbol::new(&env, "medium"),
        &report_hash,
        &String::from_str(&env, "ipfs://report-v2"),
        &1_700_100_000,
    );

    let updated = client.get_risk(&asset_id, &network).unwrap();
    assert_eq!(updated.score, 22);
}

#[test]
fn test_rejects_unauthorized_invalid_and_stale_reports() {
    let (env, client, _, publisher) = setup();
    let unknown = Address::generate(&env);
    let asset_id = BytesN::from_array(&env, &[1; 32]);
    let report_hash = BytesN::from_array(&env, &[2; 32]);
    let network = Symbol::new(&env, "testnet");
    let label = String::from_str(&env, "XLM");
    let verdict = Symbol::new(&env, "watch");
    let uri = String::from_str(&env, "https://example.invalid/report");

    assert_eq!(
        client.try_publish_risk(&unknown, &asset_id, &network, &label, &10, &verdict, &report_hash, &uri, &1_700_000_000),
        Err(Ok(RegistryError::UnauthorizedPublisher))
    );
    assert_eq!(
        client.try_publish_risk(&publisher, &asset_id, &network, &label, &101, &verdict, &report_hash, &uri, &1_700_000_000),
        Err(Ok(RegistryError::InvalidScore))
    );
    client.publish_risk(&publisher, &asset_id, &network, &label, &10, &verdict, &report_hash, &uri, &1_700_000_000);
    assert_eq!(
        client.try_publish_risk(&publisher, &asset_id, &network, &label, &11, &verdict, &report_hash, &uri, &1_700_000_000),
        Err(Ok(RegistryError::StaleReport))
    );
}

// ─── Decision audit ──────────────────────────────────

#[test]
fn test_log_decision() {
    let (env, client, _, publisher) = setup();
    let decision_hash = BytesN::from_array(&env, &[42; 32]);

    client.log_decision(&publisher, &decision_hash, &55);

    let log = client.get_decision(&decision_hash).unwrap();
    assert_eq!(log.risk_score, 55);
    assert_eq!(log.publisher, publisher);
    assert!(!log.executed);
}

#[test]
fn test_duplicate_decision_fails() {
    let (env, client, _, publisher) = setup();
    let decision_hash = BytesN::from_array(&env, &[42; 32]);

    client.log_decision(&publisher, &decision_hash, &55);
    assert_eq!(
        client.try_log_decision(&publisher, &decision_hash, &60),
        Err(Ok(RegistryError::DecisionExists))
    );
}

#[test]
fn test_unauthorized_publisher_cannot_log_decision() {
    let (env, client, _admin, _publisher) = setup();
    let unknown = Address::generate(&env);
    let decision_hash = BytesN::from_array(&env, &[42; 32]);

    assert_eq!(
        client.try_log_decision(&unknown, &decision_hash, &55),
        Err(Ok(RegistryError::UnauthorizedPublisher))
    );
}

#[test]
fn test_invalid_risk_score_rejected() {
    let (env, client, _, publisher) = setup();
    let decision_hash = BytesN::from_array(&env, &[42; 32]);

    assert_eq!(
        client.try_log_decision(&publisher, &decision_hash, &101),
        Err(Ok(RegistryError::InvalidScore))
    );
}

// ─── Execution intent ────────────────────────────────

#[test]
fn test_propose_and_consume_intent() {
    let (env, client, _, publisher) = setup();
    let decision_hash = BytesN::from_array(&env, &[42; 32]);
    let params_hash = BytesN::from_array(&env, &[1; 32]);

    client.log_decision(&publisher, &decision_hash, &55);

    let intent = client.propose_intent(
        &publisher,
        &decision_hash,
        &params_hash,
        &1_700_003_600, // 1 hour from base timestamp
    );

    assert!(!intent.consumed);
    assert_eq!(intent.proposer, publisher);
    assert_eq!(intent.decision_hash, decision_hash);

    // Consume the intent
    client.consume_intent(&publisher, &intent.intent_hash);

    let consumed_intent = client.get_intent(&intent.intent_hash).unwrap();
    assert!(consumed_intent.consumed);

    // Decision should also be marked executed
    let decision = client.get_decision(&decision_hash).unwrap();
    assert!(decision.executed);
}

#[test]
fn test_intent_for_nonexistent_decision_fails() {
    let (env, client, _, publisher) = setup();
    let decision_hash = BytesN::from_array(&env, &[42; 32]);
    let params_hash = BytesN::from_array(&env, &[1; 32]);

    assert_eq!(
        client.try_propose_intent(&publisher, &decision_hash, &params_hash, &1_700_003_600),
        Err(Ok(RegistryError::DecisionNotFound))
    );
}

#[test]
fn test_intent_with_past_expiry_fails() {
    let (env, client, _, publisher) = setup();
    let decision_hash = BytesN::from_array(&env, &[42; 32]);
    let params_hash = BytesN::from_array(&env, &[1; 32]);

    client.log_decision(&publisher, &decision_hash, &55);

    // Timestamp is 1_700_000_000, so this is in the past
    assert_eq!(
        client.try_propose_intent(&publisher, &decision_hash, &params_hash, &999_999_999),
        Err(Ok(RegistryError::InvalidExpiry))
    );
}

#[test]
fn test_intent_with_too_far_expiry_fails() {
    let (env, client, _, publisher) = setup();
    let decision_hash = BytesN::from_array(&env, &[42; 32]);
    let params_hash = BytesN::from_array(&env, &[1; 32]);

    client.log_decision(&publisher, &decision_hash, &55);

    // 8 days in the future (max is 7 days)
    let too_far = 1_700_000_000 + 8 * 86400;
    assert_eq!(
        client.try_propose_intent(&publisher, &decision_hash, &params_hash, &too_far),
        Err(Ok(RegistryError::FutureExpiry))
    );
}

#[test]
fn test_consume_expired_intent_fails() {
    let (env, client, _, publisher) = setup();
    let decision_hash = BytesN::from_array(&env, &[42; 32]);
    let params_hash = BytesN::from_array(&env, &[1; 32]);

    client.log_decision(&publisher, &decision_hash, &55);

    let intent = client.propose_intent(
        &publisher,
        &decision_hash,
        &params_hash,
        &1_700_000_001, // 1 second from now
    );

    // Advance time past expiry
    env.ledger().set_timestamp(1_700_000_010);

    assert_eq!(
        client.try_consume_intent(&publisher, &intent.intent_hash),
        Err(Ok(RegistryError::IntentExpired))
    );
}

#[test]
fn test_unauthorized_proposer_cannot_propose_intent() {
    let (env, client, _admin, publisher) = setup();
    let decision_hash = BytesN::from_array(&env, &[42; 32]);
    let params_hash = BytesN::from_array(&env, &[1; 32]);

    client.log_decision(&publisher, &decision_hash, &55);

    let unknown = Address::generate(&env);
    assert_eq!(
        client.try_propose_intent(&unknown, &decision_hash, &params_hash, &1_700_003_600),
        Err(Ok(RegistryError::UnauthorizedPublisher))
    );
}

#[test]
fn test_admin_can_revoke_intent() {
    let (env, client, admin, publisher) = setup();
    let decision_hash = BytesN::from_array(&env, &[42; 32]);
    let params_hash = BytesN::from_array(&env, &[1; 32]);

    client.log_decision(&publisher, &decision_hash, &55);
    let intent = client.propose_intent(
        &publisher,
        &decision_hash,
        &params_hash,
        &1_700_003_600,
    );

    // Admin revokes the intent
    client.revoke_intent(&intent.intent_hash);

    // Intent should no longer exist
    assert!(client.get_intent(&intent.intent_hash).is_none());
}

#[test]
fn test_already_consumed_intent_cannot_be_consumed_again() {
    let (env, client, _, publisher) = setup();
    let decision_hash = BytesN::from_array(&env, &[42; 32]);
    let params_hash = BytesN::from_array(&env, &[1; 32]);

    client.log_decision(&publisher, &decision_hash, &55);
    let intent = client.propose_intent(
        &publisher,
        &decision_hash,
        &params_hash,
        &1_700_003_600,
    );

    client.consume_intent(&publisher, &intent.intent_hash);
    assert_eq!(
        client.try_consume_intent(&publisher, &intent.intent_hash),
        Err(Ok(RegistryError::IntentConsumed))
    );
}

#[test]
fn test_different_proposer_cannot_consume_intent() {
    let (env, client, admin, publisher) = setup();
    let decision_hash = BytesN::from_array(&env, &[42; 32]);
    let params_hash = BytesN::from_array(&env, &[1; 32]);

    client.log_decision(&publisher, &decision_hash, &55);
    let intent = client.propose_intent(
        &publisher,
        &decision_hash,
        &params_hash,
        &1_700_003_600,
    );

    // Another publisher tries to consume
    let other = Address::generate(&env);
    client.set_publisher(&other, &true);
    assert_eq!(
        client.try_consume_intent(&other, &intent.intent_hash),
        Err(Ok(RegistryError::UnauthorizedPublisher))
    );
}
