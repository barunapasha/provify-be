use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Campaign {
    pub creator: Pubkey,
    #[max_len(100)]
    pub title: String,
    #[max_len(500)]
    pub description: String,
    #[max_len(200)]
    pub image_uri: String,
    #[max_len(50)]
    pub category: String,
    pub target_amount: u64,
    pub current_amount: u64,
    pub deadline: i64,
    pub milestone_count: u8,
    pub donation_count: u64,
    pub status: CampaignStatus,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum CampaignStatus {
    Active,
    Completed,
    Closed,
}
