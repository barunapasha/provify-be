use anchor_lang::prelude::*;
use anchor_lang::system_program;
use crate::constants::*;
use crate::error::ErrorCode;
use crate::state::{Campaign, CampaignStatus, Donation};

#[derive(Accounts)]
pub struct Donate<'info> {
    #[account(mut)]
    pub donor: Signer<'info>,

    #[account(
        mut,
        constraint = campaign.status == CampaignStatus::Active @ ErrorCode::CampaignNotActive,
    )]
    pub campaign: Account<'info, Campaign>,

    #[account(
        init,
        payer = donor,
        space = 8 + Donation::INIT_SPACE,
        seeds = [
            DONATION_SEED,
            campaign.key().as_ref(),
            donor.key().as_ref(),
            &campaign.donation_count.to_le_bytes(),
        ],
        bump,
    )]
    pub donation: Account<'info, Donation>,

    pub system_program: Program<'info, System>,
}

pub fn handle_donate(ctx: Context<Donate>, amount: u64) -> Result<()> {
    require!(amount >= MIN_DONATION_LAMPORTS, ErrorCode::InvalidAmount);

    let clock = Clock::get()?;
    let campaign = &ctx.accounts.campaign;

    require!(
        clock.unix_timestamp < campaign.deadline,
        ErrorCode::DeadlinePassed
    );

    // reject donations once the funding target is reached
    require!(
        campaign.current_amount < campaign.target_amount,
        ErrorCode::TargetReached
    );

    // reject a donation that would overshoot the target
    require!(
        campaign
            .current_amount
            .checked_add(amount)
            .unwrap() <= campaign.target_amount,
        ErrorCode::TargetReached
    );

    system_program::transfer(
        CpiContext::new(
            ctx.accounts.system_program.key(),
            system_program::Transfer {
                from: ctx.accounts.donor.to_account_info(),
                to: ctx.accounts.campaign.to_account_info(),
            },
        ),
        amount,
    )?;

    let campaign = &mut ctx.accounts.campaign;
    campaign.current_amount = campaign
        .current_amount
        .checked_add(amount)
        .unwrap();
    campaign.donation_count = campaign
        .donation_count
        .checked_add(1)
        .unwrap();

    let donation = &mut ctx.accounts.donation;
    donation.campaign = campaign.key();
    donation.donor = ctx.accounts.donor.key();
    donation.amount = amount;
    donation.timestamp = clock.unix_timestamp;
    donation.bump = ctx.bumps.donation;

    msg!("Donated {} lamports to campaign {}", amount, campaign.title);
    Ok(())
}
