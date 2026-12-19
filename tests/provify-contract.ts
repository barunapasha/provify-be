import * as anchor from "@anchor-lang/core";
import { Program } from "@anchor-lang/core";
import { ProvifyContract } from "../target/types/provify_contract";
import { expect } from "chai";

describe("provify-contract", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.ProvifyContract as Program<ProvifyContract>;

  const creator = provider.wallet;
  const donor1 = anchor.web3.Keypair.generate();
  const donor2 = anchor.web3.Keypair.generate();

  const campaignTitle =
    "Save the Forest " + Math.random().toString().slice(2, 8);

  // PDAs
  let campaignPda: anchor.web3.PublicKey;

  before(async () => {
    // Airdrop to donors
    const signature1 = await provider.connection.requestAirdrop(
      donor1.publicKey,
      2 * anchor.web3.LAMPORTS_PER_SOL
    );
    await provider.connection.confirmTransaction(signature1);

    const signature2 = await provider.connection.requestAirdrop(
      donor2.publicKey,
      2 * anchor.web3.LAMPORTS_PER_SOL
    );
    await provider.connection.confirmTransaction(signature2);

    // Derive campaign PDA
    [campaignPda] = anchor.web3.PublicKey.findProgramAddressSync(
      [
        Buffer.from("campaign"),
        creator.publicKey.toBuffer(),
        Buffer.from(campaignTitle),
      ],
      program.programId
    );
  });

  it("Creates a campaign", async () => {
    const targetAmount = new anchor.BN(1 * anchor.web3.LAMPORTS_PER_SOL);
    const deadline = new anchor.BN(Math.floor(Date.now() / 1000) + 3600); // 1 hour from now
    const milestoneCount = 2;

    await program.methods
      .createCampaign(
        campaignTitle,
        "Help us plant trees",
        "https://forest.img",
        "Environment",
        targetAmount,
        deadline,
        milestoneCount
      )
      .accounts({
        creator: creator.publicKey,
      })
      .rpc();

    const campaignAccount = await program.account.campaign.fetch(campaignPda);
    expect(campaignAccount.title).to.equal(campaignTitle);
    expect(campaignAccount.milestoneCount).to.equal(milestoneCount);
    expect(campaignAccount.donationCount.toString()).to.equal("0");
    expect(campaignAccount.currentAmount.toString()).to.equal("0");
  });

  it("Creates milestones", async () => {
    const milestone0Pda = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("milestone"), campaignPda.toBuffer(), Buffer.from([0])],
      program.programId
    )[0];

    const milestone1Pda = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("milestone"), campaignPda.toBuffer(), Buffer.from([1])],
      program.programId
    )[0];

    await program.methods
      .createMilestone(
        0,
        "Buy Seeds",
        new anchor.BN(0.4 * anchor.web3.LAMPORTS_PER_SOL)
      )
      .accounts({
        creator: creator.publicKey,
        campaign: campaignPda,
        milestone: milestone0Pda,
      })
      .rpc();

    await program.methods
      .createMilestone(
        1,
        "Plant Seeds",
        new anchor.BN(0.6 * anchor.web3.LAMPORTS_PER_SOL)
      )
      .accounts({
        creator: creator.publicKey,
        campaign: campaignPda,
        milestone: milestone1Pda,
      })
      .rpc();

    const m0 = await program.account.milestone.fetch(milestone0Pda);
    expect(m0.title).to.equal("Buy Seeds");
    expect(m0.index).to.equal(0);

    const m1 = await program.account.milestone.fetch(milestone1Pda);
    expect(m1.title).to.equal("Plant Seeds");
    expect(m1.index).to.equal(1);
  });

  it("Rejects a donation below 0.001 SOL", async () => {
    const campaignAccount = await program.account.campaign.fetch(campaignPda);
    const zeroDonationPda = anchor.web3.PublicKey.findProgramAddressSync(
      [
        Buffer.from("donation"),
        campaignPda.toBuffer(),
        donor1.publicKey.toBuffer(),
        campaignAccount.donationCount.toArrayLike(Buffer, "le", 8),
      ],
      program.programId
    )[0];

    try {
      await program.methods
        .donate(new anchor.BN(999_999))
        .accounts({
          donor: donor1.publicKey,
          campaign: campaignPda,
          donation: zeroDonationPda,
        })
        .signers([donor1])
        .rpc();
      expect.fail("Should have rejected a donation below the minimum");
    } catch (error: any) {
      expect(error.logs.toString()).to.include("InvalidAmount");
    }

    const after = await program.account.campaign.fetch(campaignPda);
    expect(after.donationCount.toString()).to.equal(
      campaignAccount.donationCount.toString()
    );
    expect(after.currentAmount.toString()).to.equal(
      campaignAccount.currentAmount.toString()
    );
  });

  it("Allows concurrent/multiple donations (Bug 1 Fix verification)", async () => {
    // Donation 1 by donor1
    const donation1Amount = new anchor.BN(0.5 * anchor.web3.LAMPORTS_PER_SOL);

    let campaignAccount = await program.account.campaign.fetch(campaignPda);
    const countBefore1 = campaignAccount.donationCount;

    const donation1Pda = anchor.web3.PublicKey.findProgramAddressSync(
      [
        Buffer.from("donation"),
        campaignPda.toBuffer(),
        donor1.publicKey.toBuffer(),
        countBefore1.toArrayLike(Buffer, "le", 8),
      ],
      program.programId
    )[0];

    await program.methods
      .donate(donation1Amount)
      .accounts({
        donor: donor1.publicKey,
        campaign: campaignPda,
        donation: donation1Pda,
      })
      .signers([donor1])
      .rpc();

    // Donation 2 by donor2
    const donation2Amount = new anchor.BN(0.5 * anchor.web3.LAMPORTS_PER_SOL);
    campaignAccount = await program.account.campaign.fetch(campaignPda);
    const countBefore2 = campaignAccount.donationCount;

    const donation2Pda = anchor.web3.PublicKey.findProgramAddressSync(
      [
        Buffer.from("donation"),
        campaignPda.toBuffer(),
        donor2.publicKey.toBuffer(),
        countBefore2.toArrayLike(Buffer, "le", 8),
      ],
      program.programId
    )[0];

    await program.methods
      .donate(donation2Amount)
      .accounts({
        donor: donor2.publicKey,
        campaign: campaignPda,
        donation: donation2Pda,
      })
      .signers([donor2])
      .rpc();

    campaignAccount = await program.account.campaign.fetch(campaignPda);
    expect(campaignAccount.donationCount.toString()).to.equal("2");
    expect(campaignAccount.currentAmount.toString()).to.equal(
      (1 * anchor.web3.LAMPORTS_PER_SOL).toString()
    );
  });

  it("Blocks closing campaign with active donations (Bug 3 Fix verification)", async () => {
    try {
      await program.methods
        .closeCampaign()
        .accounts({
          creator: creator.publicKey,
          campaign: campaignPda,
        })
        .rpc();
      expect.fail("Should have failed to close campaign with active donations");
    } catch (error: any) {
      expect(error.logs.toString()).to.include("HasActiveDonations");
    }
  });

  it("Verifies milestone duplicate bypass is blocked (Bug 2 Fix verification)", async () => {
    const milestone0Pda = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("milestone"), campaignPda.toBuffer(), Buffer.from([0])],
      program.programId
    )[0];

    const milestone1Pda = anchor.web3.PublicKey.findProgramAddressSync(
      [Buffer.from("milestone"), campaignPda.toBuffer(), Buffer.from([1])],
      program.programId
    )[0];

    // Submit proof for milestone 0
    await program.methods
      .submitProof("ipfs://proof0")
      .accounts({
        creator: creator.publicKey,
        campaign: campaignPda,
        milestone: milestone0Pda,
      })
      .rpc();

    // Disburse milestone 0 with duplicates in remaining accounts
    await program.methods
      .requestDisbursement()
      .accounts({
        creator: creator.publicKey,
        campaign: campaignPda,
        milestone: milestone0Pda,
      })
      .remainingAccounts([
        { pubkey: milestone0Pda, isWritable: false, isSigner: false },
        { pubkey: milestone0Pda, isWritable: false, isSigner: false },
      ])
      .rpc();

    let campaignAccount = await program.account.campaign.fetch(campaignPda);
    // Campaign should still be active because milestone 1 has not been released yet!
    expect(Object.keys(campaignAccount.status)[0]).to.equal("active");

    // Now submit proof and disburse milestone 1 properly
    await program.methods
      .submitProof("ipfs://proof1")
      .accounts({
        creator: creator.publicKey,
        campaign: campaignPda,
        milestone: milestone1Pda,
      })
      .rpc();

    await program.methods
      .requestDisbursement()
      .accounts({
        creator: creator.publicKey,
        campaign: campaignPda,
        milestone: milestone1Pda,
      })
      .remainingAccounts([
        { pubkey: milestone0Pda, isWritable: false, isSigner: false },
      ])
      .rpc();

    campaignAccount = await program.account.campaign.fetch(campaignPda);
    // Now it should be completed
    expect(Object.keys(campaignAccount.status)[0]).to.equal("completed");
  });
});
