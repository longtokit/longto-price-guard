#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    IntoVal,
};

const NOW: u64 = 1_800_000_000;
const DEV: u32 = 1;
const TEAM: u32 = 2;
const DEV_PRICE: i128 = 290_000_000; // 29.0000000
const TEAM_PRICE: i128 = 1_990_000_000; // 199.0000000

struct T<'a> {
    env: Env,
    c: SubscriptionContractClient<'a>,
    token: TokenClient<'a>,
    treasury: Address,
    payer: Address,
}

fn cerr(e: Error) -> soroban_sdk::Error {
    soroban_sdk::Error::from_contract_error(e as u32)
}

fn setup<'a>() -> T<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().with_mut(|l| l.timestamp = NOW);
    let admin = Address::generate(&env);
    let treasury = Address::generate(&env);
    let payer = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone()).address();
    StellarAssetClient::new(&env, &sac).mint(&payer, &100_000_000_000);
    let id = env.register(SubscriptionContract, (admin, sac.clone(), treasury.clone()));
    let c = SubscriptionContractClient::new(&env, &id);
    c.set_plan(&DEV, &Plan { price: DEV_PRICE, seats: 2, open: true });
    c.set_plan(&TEAM, &Plan { price: TEAM_PRICE, seats: 10, open: true });
    T { token: TokenClient::new(&env, &sac), env, c, treasury, payer }
}

#[test]
fn individual_pays_and_expires() {
    let t = setup();
    let s = t.c.subscribe(&t.payer, &t.payer, &DEV, &1, &DEV_PRICE);
    assert_eq!(s.expires_at, NOW + PERIOD_SECS);
    assert_eq!(t.token.balance(&t.treasury), DEV_PRICE);
    assert_eq!(t.token.balance(&t.c.address), 0); // never holds funds
    assert!(t.c.is_active(&t.payer));
    t.env.ledger().with_mut(|l| l.timestamp = NOW + PERIOD_SECS);
    assert!(!t.c.is_active(&t.payer));
}

#[test]
fn treasury_pays_for_org_and_renewal_stacks() {
    let t = setup();
    let org = Address::generate(&t.env);
    t.c.subscribe(&t.payer, &org, &TEAM, &3, &(TEAM_PRICE * 3));
    let s = t.c.subscribe(&t.payer, &org, &TEAM, &1, &TEAM_PRICE);
    assert_eq!(s.expires_at, NOW + 4 * PERIOD_SECS);
    assert!(t.c.is_active(&org));
    assert!(!t.c.is_active(&t.payer));
}

#[test]
fn renewal_after_expiry_starts_now() {
    let t = setup();
    t.c.subscribe(&t.payer, &t.payer, &DEV, &1, &DEV_PRICE);
    let later = NOW + 5 * PERIOD_SECS;
    t.env.ledger().with_mut(|l| l.timestamp = later);
    let s = t.c.subscribe(&t.payer, &t.payer, &DEV, &1, &DEV_PRICE);
    assert_eq!(s.expires_at, later + PERIOD_SECS);
}

#[test]
fn upgrade_converts_unused_time_by_value() {
    let t = setup();
    t.c.subscribe(&t.payer, &t.payer, &DEV, &1, &DEV_PRICE);
    let s = t.c.subscribe(&t.payer, &t.payer, &TEAM, &1, &TEAM_PRICE);
    let credit = (PERIOD_SECS as i128 * DEV_PRICE / TEAM_PRICE) as u64;
    assert_eq!(s, Subscription { plan: TEAM, expires_at: NOW + PERIOD_SECS + credit, price: TEAM_PRICE });
}

#[test]
fn price_rise_does_not_inflate_old_credit() {
    let t = setup();
    t.c.subscribe(&t.payer, &t.payer, &DEV, &1, &DEV_PRICE);
    t.c.set_plan(&DEV, &Plan { price: DEV_PRICE * 2, seats: 2, open: true });
    let s = t.c.subscribe(&t.payer, &t.payer, &DEV, &1, &(DEV_PRICE * 2));
    assert_eq!(s.price, DEV_PRICE);
}

#[test]
fn stranger_cannot_change_someones_plan() {
    let t = setup();
    let org = Address::generate(&t.env);
    t.c.subscribe(&t.payer, &org, &TEAM, &1, &TEAM_PRICE);
    let before = t.token.balance(&t.payer);
    // Only the payer signs: enough to pay, not enough to move `org` to another plan.
    let r = t
        .c
        .mock_auths(&[MockAuth {
            address: &t.payer,
            invoke: &MockAuthInvoke {
                contract: &t.c.address,
                fn_name: "subscribe",
                args: (&t.payer, &org, DEV, 1u32, DEV_PRICE).into_val(&t.env),
                sub_invokes: &[MockAuthInvoke {
                    contract: &t.token.address,
                    fn_name: "transfer",
                    args: (&t.payer, &t.treasury, DEV_PRICE).into_val(&t.env),
                    sub_invokes: &[],
                }],
            },
        }])
        .try_subscribe(&t.payer, &org, &DEV, &1, &DEV_PRICE);
    assert!(r.is_err());
    assert_eq!(t.c.subscription(&org).unwrap().plan, TEAM);
    assert_eq!(t.token.balance(&t.payer), before);
}

#[test]
fn rejects_bad_requests_without_charging() {
    let t = setup();
    let p = &t.payer;
    assert_eq!(t.c.try_subscribe(p, p, &9, &1, &DEV_PRICE), Err(Ok(cerr(Error::PlanNotFound))));
    assert_eq!(t.c.try_subscribe(p, p, &DEV, &0, &DEV_PRICE), Err(Ok(cerr(Error::InvalidPeriods))));
    assert_eq!(t.c.try_subscribe(p, p, &DEV, &13, &i128::MAX), Err(Ok(cerr(Error::InvalidPeriods))));
    assert_eq!(t.c.try_subscribe(p, p, &DEV, &1, &(DEV_PRICE - 1)), Err(Ok(cerr(Error::PriceTooHigh))));
    t.c.set_plan(&DEV, &Plan { price: DEV_PRICE, seats: 2, open: false });
    assert_eq!(t.c.try_subscribe(p, p, &DEV, &1, &DEV_PRICE), Err(Ok(cerr(Error::PlanClosed))));
    assert_eq!(t.token.balance(&t.treasury), 0);
}

#[test]
fn cannot_pay_without_funds() {
    let t = setup();
    let poor = Address::generate(&t.env);
    assert!(t.c.try_subscribe(&poor, &poor, &DEV, &1, &DEV_PRICE).is_err());
    assert_eq!(t.c.subscription(&poor), None);
}

#[test]
fn set_plan_is_admin_only_and_validated() {
    let t = setup();
    let bad = Plan { price: 0, seats: 1, open: true };
    assert_eq!(t.c.try_set_plan(&3, &bad), Err(Ok(cerr(Error::InvalidPlan))));
    let ok = Plan { price: 1, seats: 1, open: true };
    assert!(t.c.mock_auths(&[]).try_set_plan(&3, &ok).is_err());
}
