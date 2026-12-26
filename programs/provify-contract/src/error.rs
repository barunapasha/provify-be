use anchor_lang::prelude::*;

#[error_code]
pub enum ErrorCode {
    #[msg("Campaign is not active")]
    CampaignNotActive,

    #[msg("Campaign deadline has passed")]
    DeadlinePassed,

    #[msg("Only the campaign creator can perform this action")]
    NotCampaignCreator,

    #[msg("Milestone has already been released")]
    MilestoneAlreadyReleased,

    #[msg("Proof must be submitted before disbursement")]
    ProofNotSubmitted,

    #[msg("Insufficient escrow balance for disbursement")]
    InsufficientEscrowBalance,

    #[msg("Milestone index is out of bounds")]
    InvalidMilestoneIndex,

    #[msg("Campaign funding target has been reached")]
    TargetReached,

    #[msg("Title exceeds maximum length of 100 characters")]
    TitleTooLong,

    #[msg("Description exceeds maximum length of 500 characters")]
    DescriptionTooLong,

    #[msg("Campaign must have at least one milestone")]
    NoMilestones,

    #[msg("Proof has already been submitted for this milestone")]
    ProofAlreadySubmitted,

    #[msg("Deadline must be in the future")]
    DeadlineInPast,

    #[msg("Campaign has active donations and cannot be closed")]
    HasActiveDonations,

    #[msg("Donation amount is below the minimum of 0.001 SOL")]
    InvalidAmount,

    #[msg("Campaign funding target has not been reached")]
    TargetNotReached,

    #[msg("Campaign deadline has not passed yet")]
    DeadlineNotReached,

    #[msg("Only the donor of this donation can request the refund")]
    NotDonor,

    #[msg("Proof reference exceeds maximum length of 200 characters")]
    ProofTooLong,
}
