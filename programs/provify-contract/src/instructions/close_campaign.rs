use anchor_lang::prelude::*;
use crate::error::ErrorCode;
use crate::state::{Campaign, CampaignStatus};

#[derive(Accounts)]
pub struct CloseCampaign<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    #[account(
        mut,
        has_one = creator @ ErrorCode::NotCampaignCreator,
        constraint = campaign.status == CampaignStatus::Active @ ErrorCode::CampaignNotActive,
    )]
    pub campaign: Account<'info, Campaign>,

    pub system_program: Program<'info, System>,
}

pub fn handle_close_campaign(ctx: Context<CloseCampaign>) -> Result<()> {
    let campaign = &ctx.accounts.campaign;
    require!(campaign.current_amount == 0, ErrorCode::HasActiveDonations);

    let campaign_lamports = campaign.to_account_info().lamports();
    let rent = Rent::get()?;
    let min_rent = rent.minimum_balance(campaign.to_account_info().data_len());
    let remaining = campaign_lamports.saturating_sub(min_rent);

    if remaining > 0 {
        **ctx.accounts.campaign.to_account_info().try_borrow_mut_lamports()? -= remaining;
        **ctx.accounts.creator.to_account_info().try_borrow_mut_lamports()? += remaining;
    }

    let campaign = &mut ctx.accounts.campaign;
    campaign.status = CampaignStatus::Closed;

    msg!("Campaign closed, returned {} lamports to creator", remaining);
    Ok(())
}
