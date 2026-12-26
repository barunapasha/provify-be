use anchor_lang::prelude::*;
use crate::error::ErrorCode;
use crate::state::{Campaign, Donation};

#[derive(Accounts)]
pub struct Refund<'info> {
    #[account(mut)]
    pub donor: Signer<'info>,

    #[account(mut)]
    pub campaign: Account<'info, Campaign>,

    // closing the donation account prevents a second refund
    // and returns its deposit to the donor
    #[account(
        mut,
        close = donor,
        has_one = campaign,
        has_one = donor @ ErrorCode::NotDonor,
    )]
    pub donation: Account<'info, Donation>,
}

pub fn handle_refund(ctx: Context<Refund>) -> Result<()> {
    let clock = Clock::get()?;
    let campaign = &ctx.accounts.campaign;

    require!(
        clock.unix_timestamp >= campaign.deadline,
        ErrorCode::DeadlineNotReached
    );
    require!(
        campaign.current_amount < campaign.target_amount,
        ErrorCode::TargetReached
    );

    let amount = ctx.accounts.donation.amount;

    **ctx.accounts.campaign.to_account_info().try_borrow_mut_lamports()? -= amount;
    **ctx.accounts.donor.to_account_info().try_borrow_mut_lamports()? += amount;

    let campaign = &mut ctx.accounts.campaign;
    campaign.current_amount = campaign
        .current_amount
        .checked_sub(amount)
        .unwrap();

    msg!("Refunded {} lamports from campaign {}", amount, campaign.title);
    Ok(())
}
