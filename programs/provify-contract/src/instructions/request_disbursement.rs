use anchor_lang::prelude::*;
use crate::error::ErrorCode;
use crate::state::{Campaign, CampaignStatus, Milestone, MilestoneStatus};

#[derive(Accounts)]
pub struct RequestDisbursement<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,

    #[account(
        mut,
        has_one = creator @ ErrorCode::NotCampaignCreator,
    )]
    pub campaign: Account<'info, Campaign>,

    #[account(
        mut,
        constraint = milestone.campaign == campaign.key() @ ErrorCode::InvalidMilestoneIndex,
        constraint = milestone.status == MilestoneStatus::ProofSubmitted @ ErrorCode::ProofNotSubmitted,
    )]
    pub milestone: Account<'info, Milestone>,

    /// Remaining accounts: pass ALL other milestone accounts for this campaign
    /// so we can check if every milestone has been released.
    /// CHECK: We only read lamports/data, validated inside handler.
    pub system_program: Program<'info, System>,
}

pub fn handle_request_disbursement(ctx: Context<RequestDisbursement>) -> Result<()> {
    let milestone = &ctx.accounts.milestone;
    let campaign = &ctx.accounts.campaign;

    require!(
        milestone.status != MilestoneStatus::Released,
        ErrorCode::MilestoneAlreadyReleased
    );

    // below the target the money belongs to the donors (see refund)
    require!(
        campaign.current_amount >= campaign.target_amount,
        ErrorCode::TargetNotReached
    );

    let campaign_lamports = campaign.to_account_info().lamports();
    let rent = Rent::get()?;
    let min_rent = rent.minimum_balance(campaign.to_account_info().data_len());
    let available = campaign_lamports.saturating_sub(min_rent);

    require!(
        available >= milestone.target_amount,
        ErrorCode::InsufficientEscrowBalance
    );

    let transfer_amount = milestone.target_amount;

    **ctx.accounts.campaign.to_account_info().try_borrow_mut_lamports()? -= transfer_amount;
    **ctx.accounts.creator.to_account_info().try_borrow_mut_lamports()? += transfer_amount;

    let milestone = &mut ctx.accounts.milestone;
    milestone.released_amount = milestone.target_amount;
    milestone.status = MilestoneStatus::Released;

    let campaign = &mut ctx.accounts.campaign;
    let mut released_count: u8 = 1;
    let mut seen_indexes: Vec<u8> = vec![milestone.index];

    for account_info in ctx.remaining_accounts.iter() {
        let data = account_info.try_borrow_data()?;
        if data.len() < 8 {
            continue;
        }
        let mut disc_bytes = [0u8; 8];
        disc_bytes.copy_from_slice(&data[..8]);
        if disc_bytes != Milestone::DISCRIMINATOR {
            continue;
        }
        if let Ok(other_milestone) = Milestone::try_deserialize(&mut &data[..]) {
            if other_milestone.campaign == campaign.key()
                && other_milestone.status == MilestoneStatus::Released
                && !seen_indexes.contains(&other_milestone.index)
            {
                seen_indexes.push(other_milestone.index);
                released_count += 1;
            }
        }
    }

    if released_count >= campaign.milestone_count {
        campaign.status = CampaignStatus::Completed;
        msg!("All milestones released — campaign marked as Completed");
    }

    msg!(
        "Disbursed {} lamports for milestone {}",
        transfer_amount,
        milestone.index
    );
    Ok(())
}
