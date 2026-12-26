// Black box test cases TC-01..TC-42 from the thesis (Bab III).
// Results are written to target/blackbox-results.json for the test tables in Bab IV.
import * as anchor from "@anchor-lang/core";
import { Program } from "@anchor-lang/core";
import { ProvifyContract } from "../target/types/provify_contract";
import { expect } from "chai";
import * as fs from "fs";

const { Keypair, PublicKey, SystemProgram, LAMPORTS_PER_SOL: SOL } = anchor.web3;
type Keypair = anchor.web3.Keypair;
type PublicKey = anchor.web3.PublicKey;

describe("Black box TC-01..TC-42", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.ProvifyContract as Program<ProvifyContract>;
  const { connection } = provider;

  const creator = Keypair.generate();
  const donor = Keypair.generate();
  const donor2 = Keypair.generate();
  const outsider = Keypair.generate();
  const results: any[] = [];

  const bn = (n: number) => new anchor.BN(n);
  const pda = (...seeds: Buffer[]) =>
    PublicKey.findProgramAddressSync(seeds, program.programId)[0];
  const campaignPda = (title: string) =>
    pda(Buffer.from("campaign"), creator.publicKey.toBuffer(),
      ...[0, 32, 64, 96].map((i) => Buffer.from(title).subarray(i, i + 32)));
  const milestonePda = (campaign: PublicKey, index: number) =>
    pda(Buffer.from("milestone"), campaign.toBuffer(), Buffer.from([index]));
  const getCampaign = (key: PublicKey) => program.account.campaign.fetch(key);
  const getMilestone = (key: PublicKey) => program.account.milestone.fetch(key);
  const status = (account: any) => Object.keys(account.status)[0];

  // The signer also pays the fee, as with a Phantom wallet.
  const send = async (builder: any, signer: Keypair) => {
    const tx = await builder.transaction();
    tx.feePayer = signer.publicKey;
    return anchor.web3.sendAndConfirmTransaction(connection, tx, [signer], {
      commitment: "confirmed",
    });
  };
  const costOf = async (signature: string) => {
    const tx = await connection.getTransaction(signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    return { fee: tx!.meta!.fee, units: tx!.meta!.computeUnitsConsumed };
  };

  const chainNow = async () => {
    const info = await connection.getAccountInfo(
      anchor.web3.SYSVAR_CLOCK_PUBKEY,
      "confirmed"
    );
    return Number(info!.data.readBigInt64LE(32));
  };
  // Surfpool's clock can be moved forward; solana-test-validator just waits.
  const waitUntil = async (timestamp: number) => {
    await fetch(connection.rpcEndpoint, {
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

  // --- instruction builders
  type CampaignArgs = {
    title: string;
    description?: string;
    target?: number;
    deadline?: number;
    milestones?: number;
    address?: PublicKey;
  };
  const createCampaign = async (a: CampaignArgs) =>
    program.methods
      .createCampaign(
        a.title,
        a.description ?? "Deskripsi",
        "ipfs://gambar",
        "Sosial",
        bn(a.target ?? SOL),
        bn(a.deadline ?? (await chainNow()) + 3600),
        a.milestones ?? 1
      )
      .accountsStrict({
        creator: creator.publicKey,
        campaign: a.address ?? campaignPda(a.title),
        systemProgram: SystemProgram.programId,
      });
  const createMilestone = (
    campaign: PublicKey,
    index: number,
    amount: number,
    signer = creator,
    title = "Tahap"
  ) =>
    program.methods.createMilestone(index, title, bn(amount)).accountsStrict({
      creator: signer.publicKey,
      campaign,
      milestone: milestonePda(campaign, index),
      systemProgram: SystemProgram.programId,
    });
  const donate = async (campaign: PublicKey, amount: number, signer = donor) => {
    const { donationCount } = await getCampaign(campaign);
    const donation = pda(
      Buffer.from("donation"),
      campaign.toBuffer(),
      signer.publicKey.toBuffer(),
      donationCount.toArrayLike(Buffer, "le", 8)
    );
    const builder = program.methods.donate(bn(amount)).accountsStrict({
      donor: signer.publicKey,
      campaign,
      donation,
      systemProgram: SystemProgram.programId,
    });
    return { donation, builder };
  };
  const submitProof = (
    campaign: PublicKey,
    milestone: PublicKey,
    uri = "ipfs://bukti",
    signer = creator
  ) =>
    program.methods
      .submitProof(uri)
      .accountsStrict({ creator: signer.publicKey, campaign, milestone });
  const disburse = (
    campaign: PublicKey,
    milestone: PublicKey,
    others: PublicKey[] = [],
    signer = creator
  ) =>
    program.methods
      .requestDisbursement()
      .accountsStrict({
        creator: signer.publicKey,
        campaign,
        milestone,
        systemProgram: SystemProgram.programId,
      })
      .remainingAccounts(
        others.map((pubkey) => ({ pubkey, isWritable: false, isSigner: false }))
      );
  const refund = (campaign: PublicKey, donation: PublicKey, signer = donor) =>
    program.methods
      .refund()
      .accountsStrict({ donor: signer.publicKey, campaign, donation });
  const close = (campaign: PublicKey, signer = creator) =>
    program.methods.closeCampaign().accountsStrict({
      creator: signer.publicKey,
      campaign,
      systemProgram: SystemProgram.programId,
    });

  // --- fixtures
  let serial = 0;
  const newCampaign = async (a: Partial<CampaignArgs> = {}) => {
    const title = a.title ?? `Uji ${++serial} ${Date.now() % 1e6}`;
    await send(await createCampaign({ ...a, title }), creator);
    return campaignPda(title);
  };
  const newMilestone = async (campaign: PublicKey, index: number, amount: number) => {
    await send(createMilestone(campaign, index, amount), creator);
    return milestonePda(campaign, index);
  };
  const give = async (campaign: PublicKey, amount: number, signer = donor) => {
    const { donation, builder } = await donate(campaign, amount, signer);
    await send(builder, signer);
    return donation;
  };

  // --- recorders
  const tc = (id: string, run: () => Promise<any>) =>
    it(id, async () => {
      const entry: any = { id, passed: false };
      results.push(entry);
      try {
        Object.assign(entry, await run());
        entry.passed = true;
      } catch (error: any) {
        entry.failure = String(error.message ?? error).slice(0, 300);
        throw error;
      }
    });
  const errorOf = (error: any): string => {
    const logs: string = (error.logs ?? error.transactionLogs ?? []).join("\n");
    return (
      logs.match(/Error Code: (\w+)/)?.[1] ??
      logs.match(/already in use/)?.[0] ??
      logs.split("\n").filter((l) => /fail|error|panick|bump/i.test(l)).join(" | ").slice(0, 300) ??
      ""
    ) || String(error.message).slice(0, 300);
  };
  // Rejected, with the expected code, and no watched account changed.
  const rejected = async (
    builder: any,
    signer: Keypair,
    watched: PublicKey[],
    code?: string
  ) => {
    const snapshot = async () =>
      JSON.stringify(
        (await connection.getMultipleAccountsInfo(watched, "confirmed")).map(
          (a) => a && [a.lamports, a.data.toString("base64")]
        )
      );
    const before = await snapshot();
    let failure: any;
    try {
      await send(builder, signer);
    } catch (error: any) {
      failure = error;
    }
    expect(failure, "transaksi diterima, seharusnya ditolak").to.not.equal(undefined);
    const actual = errorOf(failure);
    if (code) expect(actual).to.equal(code);
    expect(await snapshot(), "data akun berubah").to.equal(before);
    return { actual };
  };

  before(async () => {
    for (const wallet of [creator, donor, donor2, outsider]) {
      const signature = await connection.requestAirdrop(wallet.publicKey, 20 * SOL);
      await connection.confirmTransaction(signature, "confirmed");
    }
  });
  after(() => {
    fs.writeFileSync("target/blackbox-results.json", JSON.stringify(results, null, 1));
  });

  describe("create_campaign", () => {
    tc("TC-01", async () => {
      const title = `Lengkap ${Date.now() % 1e6}`;
      const signature = await send(await createCampaign({ title, milestones: 3 }), creator);
      const campaign = await getCampaign(campaignPda(title));
      expect(status(campaign)).to.equal("active");
      expect(campaign.currentAmount.toNumber()).to.equal(0);
      expect(campaign.donationCount.toNumber()).to.equal(0);
      expect(campaign.milestoneCount).to.equal(3);
      return costOf(signature);
    });
    tc("TC-02", async () => {
      const title = "x".repeat(101);
      return rejected(
        await createCampaign({ title }), creator, [campaignPda(title)], "TitleTooLong");
    });
    tc("TC-03", async () => {
      const title = "x".repeat(40);
      await send(await createCampaign({ title }), creator);
      expect((await getCampaign(campaignPda(title))).title).to.equal(title);
    });
    // Full length, and same first 96 bytes: the last part must still separate them.
    it("TC-03 with two 100-character titles", async () => {
      for (const end of ["aaaa", "bbbb"]) {
        const title = "y".repeat(96) + end;
        await send(await createCampaign({ title }), creator);
        expect((await getCampaign(campaignPda(title))).title).to.equal(title);
      }
    });
    const invalid = (id: string, args: () => Promise<Partial<CampaignArgs>>, code: string) =>
      tc(id, async () => {
        const title = `${id} ${Date.now() % 1e6}`;
        return rejected(
          await createCampaign({ title, ...(await args()) }), creator, [campaignPda(title)], code);
      });
    invalid("TC-04", async () => ({ description: "x".repeat(501) }), "DescriptionTooLong");
    invalid("TC-05", async () => ({ milestones: 0 }), "NoMilestones");
    invalid("TC-06", async () => ({ deadline: (await chainNow()) - 60 }), "DeadlineInPast");
    tc("TC-07", async () => {
      const title = `Sama ${Date.now() % 1e6}`;
      const campaign = await newCampaign({ title });
      return rejected(
        await createCampaign({ title, description: "Kedua" }), creator, [campaign], "already in use");
    });
  });

  describe("create_milestone", () => {
    let campaign: PublicKey;
    before(async () => {
      campaign = await newCampaign({ milestones: 2 });
    });
    tc("TC-08", async () => {
      const signature = await send(createMilestone(campaign, 0, 0.5 * SOL), creator);
      const milestone = await getMilestone(milestonePda(campaign, 0));
      expect(status(milestone)).to.equal("pending");
      expect(milestone.targetAmount.toNumber()).to.equal(0.5 * SOL);
      return costOf(signature);
    });
    tc("TC-09", () =>
      rejected(createMilestone(campaign, 2, SOL), creator,
        [campaign, milestonePda(campaign, 2)], "InvalidMilestoneIndex"));
    tc("TC-10", () =>
      rejected(createMilestone(campaign, 0, SOL), creator,
        [campaign, milestonePda(campaign, 0)], "already in use"));
    tc("TC-11", () =>
      rejected(createMilestone(campaign, 1, SOL, outsider), outsider,
        [campaign, milestonePda(campaign, 1)], "NotCampaignCreator"));
  });

  describe("donate", () => {
    let campaign: PublicKey;
    before(async () => {
      campaign = await newCampaign({ target: SOL });
    });
    tc("TC-12", async () => {
      const before = await connection.getBalance(campaign, "confirmed");
      const { donation, builder } = await donate(campaign, 0.2 * SOL);
      const signature = await send(builder, donor);
      expect(await connection.getBalance(campaign, "confirmed")).to.equal(before + 0.2 * SOL);
      const after = await getCampaign(campaign);
      expect(after.currentAmount.toNumber()).to.equal(0.2 * SOL);
      expect(after.donationCount.toNumber()).to.equal(1);
      const record = await program.account.donation.fetch(donation);
      expect(record.amount.toNumber()).to.equal(0.2 * SOL);
      expect(record.donor.equals(donor.publicKey)).to.equal(true);
      return costOf(signature);
    });
    tc("TC-13", async () => {
      const first = await give(campaign, 0.1 * SOL);
      const second = await give(campaign, 0.1 * SOL);
      expect(first.equals(second)).to.equal(false);
      expect((await program.account.donation.fetch(first)).amount.toNumber()).to.equal(0.1 * SOL);
      expect((await program.account.donation.fetch(second)).amount.toNumber()).to.equal(0.1 * SOL);
      expect((await getCampaign(campaign)).currentAmount.toNumber()).to.equal(0.4 * SOL);
    });
    // Runs before TC-14, which uses up the rest of the target.
    tc("TC-15", async () => {
      const { donation, builder } = await donate(campaign, 0.6 * SOL + 1);
      return rejected(builder, donor, [campaign, donation], "TargetReached");
    });
    tc("TC-19", async () => {
      const { donation, builder } = await donate(campaign, 999_999);
      return rejected(builder, donor, [campaign, donation], "InvalidAmount");
    });
    tc("TC-14", async () => {
      await give(campaign, 0.6 * SOL);
      const after = await getCampaign(campaign);
      expect(after.currentAmount.eq(after.targetAmount)).to.equal(true);
    });
    tc("TC-16", async () => {
      const { donation, builder } = await donate(campaign, 0.1 * SOL);
      return rejected(builder, donor, [campaign, donation], "TargetReached");
    });
    tc("TC-17", async () => {
      const deadline = (await chainNow()) + 20;
      const late = await newCampaign({ deadline });
      await waitUntil(deadline);
      const { donation, builder } = await donate(late, 0.1 * SOL);
      return rejected(builder, donor, [late, donation], "DeadlinePassed");
    });
    tc("TC-18", async () => {
      const closed = await newCampaign();
      await send(close(closed), creator);
      const { donation, builder } = await donate(closed, 0.1 * SOL);
      return rejected(builder, donor, [closed, donation], "CampaignNotActive");
    });
  });

  describe("submit_proof", () => {
    let campaign: PublicKey, milestone: PublicKey, pending: PublicKey;
    before(async () => {
      campaign = await newCampaign({ milestones: 3 });
      milestone = await newMilestone(campaign, 0, 0.5 * SOL);
      pending = await newMilestone(campaign, 1, 0.5 * SOL);
    });
    tc("TC-20", async () => {
      const cid = "ipfs://bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi";
      const signature = await send(submitProof(campaign, milestone, cid), creator);
      const after = await getMilestone(milestone);
      expect(status(after)).to.equal("proofSubmitted");
      expect(after.proofUri).to.equal(cid);
      return costOf(signature);
    });
    tc("TC-21", () =>
      rejected(submitProof(campaign, pending, "ipfs://x", outsider), outsider,
        [campaign, pending], "NotCampaignCreator"));
    tc("TC-22", async () => {
      const other = await newCampaign();
      const foreign = await newMilestone(other, 0, SOL);
      return rejected(submitProof(campaign, foreign), creator,
        [campaign, foreign], "InvalidMilestoneIndex");
    });
    tc("TC-23", () =>
      rejected(submitProof(campaign, milestone, "ipfs://lain"), creator,
        [campaign, milestone], "ProofAlreadySubmitted"));
    tc("TC-24", () =>
      rejected(submitProof(campaign, pending, "x".repeat(201)), creator,
        [campaign, pending], "ProofTooLong"));
    // Longest title and longest proof together must still fit in the account.
    it("TC-24 with a 200-character proof and a 100-character title", async () => {
      const full = milestonePda(campaign, 2);
      await send(createMilestone(campaign, 2, SOL, creator, "t".repeat(100)), creator);
      await send(submitProof(campaign, full, "x".repeat(200)), creator);
      expect((await getMilestone(full)).proofUri).to.have.lengthOf(200);
    });
  });

  describe("request_disbursement", () => {
    let campaign: PublicKey, m0: PublicKey, m1: PublicKey;
    before(async () => {
      campaign = await newCampaign({ target: SOL, milestones: 2 });
      m0 = await newMilestone(campaign, 0, 0.4 * SOL);
      m1 = await newMilestone(campaign, 1, 0.6 * SOL);
      await give(campaign, SOL);
      await send(submitProof(campaign, m0), creator);
    });
    tc("TC-29", () =>
      rejected(disburse(campaign, m0, [], outsider), outsider,
        [campaign, m0], "NotCampaignCreator"));
    tc("TC-25", async () => {
      const before = await connection.getBalance(creator.publicKey, "confirmed");
      const escrow = await connection.getBalance(campaign, "confirmed");
      const signature = await send(disburse(campaign, m0, [m1]), creator);
      const cost = await costOf(signature);
      expect(await connection.getBalance(creator.publicKey, "confirmed")).to.equal(
        before + 0.4 * SOL - cost.fee);
      expect(await connection.getBalance(campaign, "confirmed")).to.equal(escrow - 0.4 * SOL);
      expect(status(await getMilestone(m0))).to.equal("released");
      expect(status(await getCampaign(campaign))).to.equal("active");
      return cost;
    });
    tc("TC-26", () =>
      rejected(disburse(campaign, m1), creator, [campaign, m1], "ProofNotSubmitted"));
    tc("TC-27", () =>
      rejected(disburse(campaign, m0), creator, [campaign, m0], "ProofNotSubmitted"));
    tc("TC-28", async () => {
      const small = await newCampaign({ target: 0.1 * SOL });
      const large = await newMilestone(small, 0, 0.1 * SOL + 1);
      await give(small, 0.1 * SOL);
      await send(submitProof(small, large), creator);
      return rejected(disburse(small, large), creator, [small, large], "InsufficientEscrowBalance");
    });
    tc("TC-30", async () => {
      await send(submitProof(campaign, m1), creator);
      await send(disburse(campaign, m1, [m0]), creator);
      expect(status(await getMilestone(m1))).to.equal("released");
      expect(status(await getCampaign(campaign))).to.equal("completed");
      // Only the account deposit is left in escrow.
      const info = await connection.getAccountInfo(campaign, "confirmed");
      expect(info!.lamports).to.equal(
        await connection.getMinimumBalanceForRentExemption(info!.data.length));
    });
    tc("TC-31", async () => {
      const short = await newCampaign({ target: 0.1 * SOL });
      const milestone = await newMilestone(short, 0, 0.05 * SOL);
      await give(short, 0.1 * SOL - 1);
      await send(submitProof(short, milestone), creator);
      return rejected(disburse(short, milestone), creator, [short, milestone], "TargetNotReached");
    });
  });

  describe("refund", () => {
    let failed: PublicKey, funded: PublicKey;
    let mine: PublicKey, second: PublicKey, fundedDonation: PublicKey;
    let deadline: number;
    before(async () => {
      deadline = (await chainNow()) + 30;
      failed = await newCampaign({ target: SOL, deadline });
      funded = await newCampaign({ target: 0.1 * SOL, deadline });
      mine = await give(failed, 0.2 * SOL);
      second = await give(failed, 0.1 * SOL, donor2);
      fundedDonation = await give(funded, 0.1 * SOL);
    });
    tc("TC-33", () =>
      rejected(refund(failed, mine), donor, [failed, mine], "DeadlineNotReached"));
    tc("TC-34", async () => {
      await waitUntil(deadline);
      return rejected(refund(funded, fundedDonation), donor,
        [funded, fundedDonation], "TargetReached");
    });
    tc("TC-35", () =>
      rejected(refund(failed, mine, outsider), outsider, [failed, mine], "NotDonor"));
    tc("TC-37", () =>
      rejected(refund(failed, fundedDonation), donor,
        [failed, fundedDonation], "ConstraintHasOne"));
    tc("TC-32", async () => {
      const deposit = await connection.getBalance(mine, "confirmed");
      const before = await connection.getBalance(donor.publicKey, "confirmed");
      const escrow = await connection.getBalance(failed, "confirmed");
      const cost = await costOf(await send(refund(failed, mine), donor));
      expect(await connection.getBalance(donor.publicKey, "confirmed")).to.equal(
        before + 0.2 * SOL + deposit - cost.fee);
      expect(await connection.getBalance(failed, "confirmed")).to.equal(escrow - 0.2 * SOL);
      expect(await connection.getAccountInfo(mine, "confirmed")).to.equal(null);
      expect((await getCampaign(failed)).currentAmount.toNumber()).to.equal(0.1 * SOL);
      return cost;
    });
    tc("TC-36", () =>
      rejected(refund(failed, mine), donor, [failed, mine], "AccountNotInitialized"));
    tc("TC-42", async () => {
      await send(refund(failed, second, donor2), donor2);
      await send(close(failed), creator);
      const after = await getCampaign(failed);
      expect(after.currentAmount.toNumber()).to.equal(0);
      expect(status(after)).to.equal("closed");
    });
  });

  describe("close_campaign", () => {
    let campaign: PublicKey, held: PublicKey;
    before(async () => {
      campaign = await newCampaign();
      held = await newCampaign();
      await give(held, 0.1 * SOL);
    });
    tc("TC-40", () =>
      rejected(close(campaign, outsider), outsider, [campaign], "NotCampaignCreator"));
    tc("TC-38", async () => {
      const cost = await costOf(await send(close(campaign), creator));
      expect(status(await getCampaign(campaign))).to.equal("closed");
      return cost;
    });
    tc("TC-39", () => rejected(close(held), creator, [held], "HasActiveDonations"));
    tc("TC-41", () => rejected(close(campaign), creator, [campaign], "CampaignNotActive"));
  });
});
