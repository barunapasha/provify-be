use anchor_lang::prelude::*;
use crate::constants::*;
use crate::error::ErrorCode;
use crate::state::{Campaign, Milestone, MilestoneStatus};

#[derive(Accounts)]
#[instruction(index: u8)]
pub struct CreateMilestone<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    #[account(
        has_one = creator @ ErrorCode::NotCampaignCreator,
    )]
    pub campaign: Account<'info, Campaign>,

    #[account(
        init,
        payer = creator,
        space = 8 + Milestone::INIT_SPACE,
        seeds = [
            MILESTONE_SEED,
            campaign.key().as_ref(),
            &[index],
        ],
        bump,
    )]
    pub milestone: Account<'info, Milestone>,

    pub system_program: Program<'info, System>,
}

pub fn handle_create_milestone(
    ctx: Context<CreateMilestone>,
    index: u8,
    title: String,
    target_amount: u64,
) -> Result<()> {
    require!(title.len() <= 100, ErrorCode::TitleTooLong);
    require!(
        index < ctx.accounts.campaign.milestone_count,
        ErrorCode::InvalidMilestoneIndex
    );

    let milestone = &mut ctx.accounts.milestone;
    milestone.campaign = ctx.accounts.campaign.key();
    milestone.index = index;
    milestone.title = title;
    milestone.target_amount = target_amount;
    milestone.released_amount = 0;
    milestone.proof_uri = String::new();
    milestone.status = MilestoneStatus::Pending;
    milestone.bump = ctx.bumps.milestone;

    msg!("Milestone {} created for campaign", index);
    Ok(())
}
