# Provify Contract

Smart contract crowdfunding berbasis *milestone* pada jaringan Solana, ditulis dengan Rust dan Anchor. Repositori ini adalah objek utama skripsi *Rancang Bangun Sistem Crowdfunding Berbasis Smart Contract Pada Jaringan Solana*.

Aturan utama program:

- Donasi minimal 0,001 SOL dan tidak boleh melebihi sisa target.
- Dana dicairkan per *milestone* setelah kreator mencatat bukti (CID IPFS) dan target kampanye tercapai.
- Jika target tidak tercapai sampai batas waktu, donatur dapat menarik kembali donasinya (`refund`).

## Program ID

| Jaringan | Alamat |
|---|---|
| Devnet | [`7px9KgeAgyrx8juwhcHfhzRc6fbkMT1gdMUtQpaDue7W`](https://explorer.solana.com/address/7px9KgeAgyrx8juwhcHfhzRc6fbkMT1gdMUtQpaDue7W?cluster=devnet) |

Versi yang dibahas di skripsi: tag `v1.0-sidang`.

## Instruksi

| Instruksi | Pemanggil | Fungsi |
|---|---|---|
| `create_campaign` | Kreator | Membuat kampanye (judul, target, batas waktu, jumlah *milestone*) |
| `create_milestone` | Kreator | Menambah *milestone* beserta alokasi dananya |
| `donate` | Donatur | Mengirim SOL ke akun kampanye |
| `submit_proof` | Kreator | Mencatat CID bukti untuk satu *milestone* |
| `request_disbursement` | Kreator | Mencairkan alokasi *milestone* yang buktinya sudah dicatat |
| `refund` | Donatur | Mengambil kembali donasi jika kampanye gagal mencapai target |
| `close_campaign` | Kreator | Menutup kampanye yang tidak memegang donasi |

Alamat akun kampanye diturunkan dari judul yang dipecah per 32 byte, jadi klien harus mengirim alamat `campaign` sendiri (IDL tidak menurunkannya).

## Struktur

```text
programs/provify-contract/src/
├── lib.rs              # declare_id! dan daftar instruksi
├── constants.rs
├── error.rs            # kode error
├── instructions/       # satu berkas per instruksi
└── state/              # Campaign, Milestone, Donation
tests/
├── provify-contract.ts # alur utama
└── blackbox.ts         # kasus uji black box
```

## Versi

| Alat | Versi |
|---|---|
| Rust | 1.89.0 (`rust-toolchain.toml`) |
| Anchor CLI / `anchor-lang` | 1.0.1 |
| Solana CLI (Agave) | 4.3.0 |
| Node.js + Yarn | untuk tes TypeScript |

## Build dan tes

Devnet menolak program SBPF v0, jadi program dibuild sebagai SBPF v3. Jangan pakai `anchor build` atau `anchor test` biasa.

```bash
yarn install
cargo build-sbf --arch v3
anchor test --skip-build --validator legacy
```

## Deploy ke Devnet

`anchor deploy` sering *timeout*, jadi pakai Solana CLI langsung:

```bash
solana program deploy target/deploy/provify_contract.so \
  --program-id target/deploy/provify_contract-keypair.json \
  --url devnet
```

Berkas keypair (`target/deploy/*-keypair.json`, `~/.config/solana/id.json`) tidak disimpan di repositori ini.
