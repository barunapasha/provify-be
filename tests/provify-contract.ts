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
        campaign: campaignPda,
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

  describe("Target gate and refund", () => {
    const SOL = anchor.web3.LAMPORTS_PER_SOL;
    const pda = (...seeds: Buffer[]) =>
      anchor.web3.PublicKey.findProgramAddressSync(seeds, program.programId)[0];

    const chainNow = async () => {
      const info = await provider.connection.getAccountInfo(
        anchor.web3.SYSVAR_CLOCK_PUBKEY,
        "confirmed"
      );
      return Number(info!.data.readBigInt64LE(32));
    };

    // Surfpool's clock can be moved forward; solana-test-validator just waits.
    const waitUntil = async (timestamp: number) => {
      await fetch(provider.connection.rpcEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "surfnet_timeTravel",
          params: [{ absoluteTimestamp: (timestamp + 1) * 1000 }],
        }),
      });
      for (let i = 0; i < 80 && (await chainNow()) < timestamp; i++) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      expect(await chainNow()).to.be.at.least(timestamp);
    };

    const expectError = async (call: Promise<unknown>, code: string) => {
      let failure: any;
      try {
        await call;
      } catch (error: any) {
        failure = error;
      }
      expect(failure, `expected ${code}`).to.not.equal(undefined);
      expect(`${failure} ${failure.logs}`).to.include(code);
    };

    // One campaign with a single milestone that already has proof.
    const setupCampaign = async (label: string, target: number) => {
      const title = `${label} ${Math.random().toString().slice(2, 8)}`;
      const deadline = (await chainNow()) + 20;
      const campaign = pda(
        Buffer.from("campaign"),
        creator.publicKey.toBuffer(),
        Buffer.from(title)
      );
      const milestone = pda(
        Buffer.from("milestone"),
        campaign.toBuffer(),
        Buffer.from([0])
      );
      await program.methods
        .createCampaign(
          title,
          "desc",
          "img",
          "Social",
          new anchor.BN(target),
          new anchor.BN(deadline),
          1
        )
        .accounts({ creator: creator.publicKey, campaign } as any)
        .rpc();
      // The milestone is smaller than the target, so escrow alone could pay it.
      await program.methods
        .createMilestone(0, "Only milestone", new anchor.BN(0.1 * SOL))
        .accounts({ creator: creator.publicKey, campaign, milestone } as any)
        .rpc();
      await program.methods
        .submitProof("ipfs://proof")
        .accounts({ creator: creator.publicKey, campaign, milestone } as any)
        .rpc();
      return { campaign, milestone, deadline };
    };

    const donate = async (
      campaign: anchor.web3.PublicKey,
      donor: anchor.web3.Keypair,
      amount: number
    ) => {
      const { donationCount } = await program.account.campaign.fetch(campaign);
      const donation = pda(
        Buffer.from("donation"),
        campaign.toBuffer(),
        donor.publicKey.toBuffer(),
        donationCount.toArrayLike(Buffer, "le", 8)
      );
      await program.methods
        .donate(new anchor.BN(amount))
        .accounts({ donor: donor.publicKey, campaign, donation } as any)
        .signers([donor])
        .rpc();
      return donation;
    };

    const refund = (
      campaign: anchor.web3.PublicKey,
      donation: anchor.web3.PublicKey,
      donor: anchor.web3.Keypair
    ) =>
      program.methods
        .refund()
        .accounts({ donor: donor.publicKey, campaign, donation } as any)
        .signers([donor])
        .rpc();

    const disburse = (
      campaign: anchor.web3.PublicKey,
      milestone: anchor.web3.PublicKey
    ) =>
      program.methods
        .requestDisbursement()
        .accounts({ creator: creator.publicKey, campaign, milestone } as any)
        .rpc();

    let failed: Awaited<ReturnType<typeof setupCampaign>>;
    let funded: Awaited<ReturnType<typeof setupCampaign>>;
    let failedDonation1: anchor.web3.PublicKey;
    let failedDonation2: anchor.web3.PublicKey;
    let fundedDonation: anchor.web3.PublicKey;

    before(async () => {
      failed = await setupCampaign("Failed", 0.5 * SOL);
      funded = await setupCampaign("Funded", 0.1 * SOL);
      failedDonation1 = await donate(failed.campaign, donor1, 0.2 * SOL);
      failedDonation2 = await donate(failed.campaign, donor2, 0.1 * SOL);
      fundedDonation = await donate(funded.campaign, donor1, 0.1 * SOL);
    });

    it("Blocks disbursement while the target is not reached", async () => {
      await expectError(
        disburse(failed.campaign, failed.milestone),
        "TargetNotReached"
      );
    });

    it("Blocks refund before the deadline", async () => {
      await expectError(
        refund(failed.campaign, failedDonation1, donor1),
        "DeadlineNotReached"
      );
    });

    it("Blocks refund of someone else's donation", async () => {
      await waitUntil(Math.max(failed.deadline, funded.deadline));
      await expectError(
        refund(failed.campaign, failedDonation1, donor2),
        "NotDonor"
      );
    });

    it("Blocks refund with a donation from another campaign", async () => {
      await expectError(
        refund(failed.campaign, fundedDonation, donor1),
        "ConstraintHasOne"
      );
    });

    it("Still blocks disbursement after a failed campaign ends", async () => {
      await expectError(
        disburse(failed.campaign, failed.milestone),
        "TargetNotReached"
      );
    });

    it("Refunds the donation and its account deposit to the donor", async () => {
      const { connection } = provider;
      const deposit = await connection.getBalance(failedDonation1);
      const donorBefore = await connection.getBalance(donor1.publicKey);
      const escrowBefore = await connection.getBalance(failed.campaign);

      // Donation 1 holds 0.2 SOL in escrow; its account holds only the deposit.
      await refund(failed.campaign, failedDonation1, donor1);

      expect(await connection.getBalance(donor1.publicKey)).to.equal(
        donorBefore + 0.2 * SOL + deposit
      );
      expect(await connection.getBalance(failed.campaign)).to.equal(
        escrowBefore - 0.2 * SOL
      );
      expect(await connection.getAccountInfo(failedDonation1)).to.equal(null);
      const campaign = await program.account.campaign.fetch(failed.campaign);
      expect(campaign.currentAmount.toNumber()).to.equal(0.1 * SOL);
    });

    it("Blocks refunding the same donation twice", async () => {
      await expectError(
        refund(failed.campaign, failedDonation1, donor1),
        "AccountNotInitialized"
      );
    });

    it("Lets the creator close the campaign after every refund", async () => {
      await refund(failed.campaign, failedDonation2, donor2);
      await program.methods
        .closeCampaign()
        .accounts({ creator: creator.publicKey, campaign: failed.campaign })
        .rpc();
      const campaign = await program.account.campaign.fetch(failed.campaign);
      expect(campaign.currentAmount.toNumber()).to.equal(0);
      expect(Object.keys(campaign.status)[0]).to.equal("closed");
    });

    it("Blocks refund but allows disbursement when the target was reached", async () => {
      await expectError(
        refund(funded.campaign, fundedDonation, donor1),
        "TargetReached"
      );
      await disburse(funded.campaign, funded.milestone);
      const campaign = await program.account.campaign.fetch(funded.campaign);
      expect(Object.keys(campaign.status)[0]).to.equal("completed");
    });
  });
});
