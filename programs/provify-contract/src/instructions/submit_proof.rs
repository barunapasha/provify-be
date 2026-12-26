use anchor_lang::prelude::*;
use crate::error::ErrorCode;
use crate::state::{Campaign, Milestone, MilestoneStatus};

#[derive(Accounts)]
pub struct SubmitProof<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    #[account(
        has_one = creator @ ErrorCode::NotCampaignCreator,
    )]
    pub campaign: Account<'info, Campaign>,

    #[account(
        mut,
        constraint = milestone.campaign == campaign.key() @ ErrorCode::InvalidMilestoneIndex,
        constraint = milestone.status == MilestoneStatus::Pending @ ErrorCode::ProofAlreadySubmitted,
    )]
    pub milestone: Account<'info, Milestone>,
}

pub fn handle_submit_proof(ctx: Context<SubmitProof>, proof_uri: String) -> Result<()> {
    require!(proof_uri.len() <= 200, ErrorCode::ProofTooLong);

    let milestone = &mut ctx.accounts.milestone;
    milestone.proof_uri = proof_uri;
    milestone.status = MilestoneStatus::ProofSubmitted;

    msg!(
        "Proof submitted for milestone {} of campaign {}",
        milestone.index,
        ctx.accounts.campaign.title
    );
    Ok(())
}
