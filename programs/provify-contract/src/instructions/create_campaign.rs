use anchor_lang::prelude::*;
use crate::constants::*;
use crate::error::ErrorCode;
use crate::state::{Campaign, CampaignStatus};

#[derive(Accounts)]
#[instruction(title: String)]
pub struct CreateCampaign<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    #[account(
        init,
        payer = creator,
        space = 8 + Campaign::INIT_SPACE,
        seeds = [
            CAMPAIGN_SEED,
            creator.key().as_ref(),
            title_seed(&title, 0),
            title_seed(&title, 1),
            title_seed(&title, 2),
            title_seed(&title, 3),
        ],
        bump,
    )]
    pub campaign: Account<'info, Campaign>,

    pub system_program: Program<'info, System>,
}

// A PDA seed holds at most 32 bytes, so the title is split into 32-byte parts.
// Empty parts do not change the address: titles up to 32 bytes keep their old PDA.
fn title_seed(title: &str, part: usize) -> &[u8] {
    title.as_bytes().chunks(32).nth(part).unwrap_or(&[])
}

pub fn handle_create_campaign(
    ctx: Context<CreateCampaign>,
    title: String,
    description: String,
    image_uri: String,
    category: String,
    target_amount: u64,
    deadline: i64,
    milestone_count: u8,
) -> Result<()> {
    require!(title.len() <= 100, ErrorCode::TitleTooLong);
    require!(description.len() <= 500, ErrorCode::DescriptionTooLong);
    require!(milestone_count > 0, ErrorCode::NoMilestones);

    let clock = Clock::get()?;
    require!(deadline > clock.unix_timestamp, ErrorCode::DeadlineInPast);

    let campaign = &mut ctx.accounts.campaign;
    campaign.creator = ctx.accounts.creator.key();
    campaign.title = title;
    campaign.description = description;
    campaign.image_uri = image_uri;
    campaign.category = category;
    campaign.target_amount = target_amount;
    campaign.current_amount = 0;
    campaign.deadline = deadline;
    campaign.milestone_count = milestone_count;
    campaign.donation_count = 0;
    campaign.status = CampaignStatus::Active;
    campaign.bump = ctx.bumps.campaign;

    msg!("Campaign created: {}", campaign.title);
    Ok(())
}
