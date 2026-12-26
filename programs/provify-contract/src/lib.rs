pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("7px9KgeAgyrx8juwhcHfhzRc6fbkMT1gdMUtQpaDue7W");

#[program]
pub mod provify_contract {
    use super::*;

    pub fn create_campaign(
        ctx: Context<CreateCampaign>,
        title: String,
        description: String,
        image_uri: String,
        category: String,
        target_amount: u64,
        deadline: i64,
        milestone_count: u8,
    ) -> Result<()> {
        instructions::create_campaign::handle_create_campaign(
            ctx,
            title,
            description,
            image_uri,
            category,
            target_amount,
            deadline,
            milestone_count,
        )
    }

    pub fn create_milestone(
        ctx: Context<CreateMilestone>,
        index: u8,
        title: String,
        target_amount: u64,
    ) -> Result<()> {
        instructions::create_milestone::handle_create_milestone(ctx, index, title, target_amount)
    }

    pub fn donate(ctx: Context<Donate>, amount: u64) -> Result<()> {
        instructions::donate::handle_donate(ctx, amount)
    }

    pub fn submit_proof(ctx: Context<SubmitProof>, proof_uri: String) -> Result<()> {
        instructions::submit_proof::handle_submit_proof(ctx, proof_uri)
    }

    pub fn request_disbursement(ctx: Context<RequestDisbursement>) -> Result<()> {
        instructions::request_disbursement::handle_request_disbursement(ctx)
    }

    pub fn refund(ctx: Context<Refund>) -> Result<()> {
        instructions::refund::handle_refund(ctx)
    }

    pub fn close_campaign(ctx: Context<CloseCampaign>) -> Result<()> {
        instructions::close_campaign::handle_close_campaign(ctx)
    }
}
