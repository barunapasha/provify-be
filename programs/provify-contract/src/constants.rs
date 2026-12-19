use anchor_lang::prelude::*;

#[constant]
pub const CAMPAIGN_SEED: &[u8] = b"campaign";

#[constant]
pub const MILESTONE_SEED: &[u8] = b"milestone";

#[constant]
pub const DONATION_SEED: &[u8] = b"donation";

// 0.001 SOL, same as MIN_SOL in the frontend donate page
#[constant]
pub const MIN_DONATION_LAMPORTS: u64 = 1_000_000;
