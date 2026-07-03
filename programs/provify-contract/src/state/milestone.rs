use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Milestone {
    pub campaign: Pubkey,
    pub index: u8,
    #[max_len(100)]
    pub title: String,
    pub target_amount: u64,
    pub released_amount: u64,
    #[max_len(200)]
    pub proof_uri: String,
    pub status: MilestoneStatus,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum MilestoneStatus {
    Pending,
    ProofSubmitted,
    Released,
}
