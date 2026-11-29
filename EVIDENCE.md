# Verification

## Public Diana compatibility checks

These checks use rollups built by other Fest teams, credited here: **Vigil** by Manuel-dev01 and **SkyProof**. Exit Kit only reads their public Diana data; it did not build or operate them.

- Exit Kit independently verified the published Vigil payout for `vigil-pay-1`, batch 18, withdrawal 4. The rebuilt proof matched Diana’s withdrawals root, the signed receipt verified at anchor height 10,686,374, and Diana’s payout index returned the original 0.1 QOR transaction. [Recovery file](evidence/vigil-payout.json) · [Diana payout](https://explore.qore.network/tx/258430D7FA0F4DB3CA8D2ABFF50C3247B1FF66058D02AFB293775ADDBD51A21C) · [Vigil evidence](https://github.com/Manuel-dev01/Vigil/blob/main/EVIDENCE.md)
- The browser recovered the same historical paid withdrawal, downloaded its file, rejected a modified amount, and reopened the receipt by transaction hash. A separate live-chain verifier run rejected changes to both the amount and the recipient against the same withdrawal root. [Exit Kit](https://exit-kit-alpha.vercel.app/)
- On 28 November 2026 at 03:01 UTC, the signerless watchtower replayed all 12 finalized batches of `skyproof-1`, checked their signed receipts and roots, and reached inbox sequence 96. Set `EXIT_KIT_ROLLUP=skyproof-1` and run `node scripts/rollup.mjs watch` while the required Diana history is available. [Watchtower report](evidence/skyproof-watch.json) · [SkyProof project](https://build.qorechain.io/p/skyproof)

```sh
node scripts/claim.mjs evidence/vigil-payout.json
node scripts/check-diana.mjs
```

## Sealed exit packet (Encrypted Apps)

- On 29 November 2026 the recipient `qor1cply049ldnppjzam2sp59wr0vhph9w8s3qk262` derived its QoreSeal key from its Diana signer and signed a recipient card with its ML-DSA-87 key. The CLI verified the card against the ML-DSA-87 and ML-KEM-1024 keys Diana has registered for the account before saving it. [Recipient card](evidence/sealed/recipient.card.json) · [Recipient KEM registration](https://explore.qore.network/tx/74F1CF0EA8AB33759EE086967D05B67ABB1461FA600A0324842EEC5BFAF52028)
- `seal-recovery` verified the public recovery file against Diana (state: paid), resolved the recipient through the card (`binding: recipient-card`), and sealed it with hybrid ML-KEM-1024 + X25519. [Sealed packet](evidence/sealed/exit-kit-diana-1-0.sealed)
- The signerless watchtower (`EXIT_KIT_SEAL_DIR=sealed EXIT_KIT_CARDS_DIR=evidence/sealed node scripts/rollup.mjs watch`) replayed both `exit-kit-diana` batches, verified their signed receipts, and sealed batch 1, withdrawal 0 to the recipient with `binding: recipient-card`. [Watchtower report](evidence/exit-kit-watch-sealed.json)
- `open-recovery` opened the packet with the recipient's seal key, confirmed the key matches the ML-KEM-1024 key registered on Diana, and returned withdrawal 0 of batch 1. The seal key stays outside the repository.

```sh
node scripts/rollup.mjs open-recovery evidence/sealed/exit-kit-diana-1-0.sealed <seal-key.secret.json> <out.recovery.json>
```

## Local tests

`npm test` checks Qledger tree compatibility, tamper rejection, numeric boundaries, network binding, message construction, and the public-read proxy allowlist. It also seals and opens an ML-KEM responder note through the operator CLI’s envelope helper and rejects the wrong recipient key and rollup ID. The ML-KEM test uses ephemeral keys.

## Exit Kit-owned Diana run

- On 28 November 2026, the operator created `exit-kit-diana`. The Diana registry reports an active Qledger v1 rollup with a registered sidechain layer. The layer was listed as proposed at the time of the check. [Rollup creation transaction](https://explore.qore.network/tx/E6B2BA463C17901CA986F72CC079A1A6CE914387909190042A76534E2BA8823B)
- The same operator registered its ML-KEM key on Diana. The CLI fetched that registered key, encrypted a local rehearsal note, and decrypted it successfully with the recipient’s local key. Both plaintext copies had SHA-256 `89454776138d4854d72002624afd616cddaf654c98d842a7b72e55aa22cff5f4`. [KEM registration transaction](https://explore.qore.network/tx/DEA04DE1A5CEBB552166F3918FD26C59094A96A38CF28618CEFA45EB2B64C493)
- After the second testnet top-up, the operator posted the 1,000 QOR submitter bond and deposited 2 QOR into its L2 account. Batch 0 anchored the deposit. [Bond](https://explore.qore.network/tx/442748CB15E1BFA70DE70A15264E7598B5581F75EC16D7B509DD935B88B59EE3) · [Deposit](https://explore.qore.network/tx/904DCDF1681B4B2B26AE805BB47863650F4513A288AD1ACADEE0710D1A090025) · [Batch 0](https://explore.qore.network/tx/6665380CAF324F8E4F6A1C84A6193C0ECECADB170D0D8FF9D4F4778019FABBCC)
- The operator requested a 1 QOR withdrawal to the independent recipient `qor1cply049ldnppjzam2sp59wr0vhph9w8s3qk262`. The signerless watchtower replayed the inbox, matched batch 1’s withdrawals root, and verified its ML-DSA receipt at anchor height 10,892,745. [Withdrawal request](https://explore.qore.network/tx/AE9E52BF1C4A794475C5D15F15A1238DFD9F7563572418953EDC1E4128A48BD0) · [Signed withdrawal batch](https://explore.qore.network/tx/3B34F8C270637F8FF9F3B3C512791EB7362BB1180B4029E55F5815338759CD9E) · [Watchtower report](evidence/exit-kit-watch-pending.json)
- The independent recipient registered its own ML-KEM key on Diana. A note for batch 1, withdrawal 0 was sealed using its registered key and opened locally. The original and decoded handoff both had SHA-256 `e8a08ad340f981888ef8c9bb6b84c5b45ab0c944e25b59752b139ddaf08ba244`. [Recipient funding](https://explore.qore.network/tx/E84F98B8D1508E111388C800469C82ADABADE8123874DA3FAA11E629D372DDE5) · [Recipient KEM registration](https://explore.qore.network/tx/74F1CF0EA8AB33759EE086967D05B67ABB1461FA600A0324842EEC5BFAF52028)
- After the batch-submitting session ended, the browser and CLI verified the same exported file against Diana. Both rejected separate changes to the amount and recipient against Diana’s root. Diana then finalized batch 1 at height 10,895,265.
- Both clients verified the saved file as ready after finality. The independent recipient submitted a native hybrid-signed withdrawal with the CLI while the operator’s batch-submitting session remained closed. Diana accepted it at block 10,895,310 and recorded a verified ML-DSA-87 signature for the independent submitter. Reopening the original file in the browser displayed **Already claimed**, **1 QOR**, and the matching payout link. [Public recovery file](evidence/exit-kit-payout.json) · [Diana payout](https://explore.qore.network/tx/53FE5467F53408563288ACFF77C58A3791E0CFF52C916201905A220CDFDF8705) · [Finalized watchtower report](evidence/exit-kit-watch-finalized.json)

```sh
node scripts/claim.mjs evidence/exit-kit-payout.json
node scripts/check-diana.mjs 53FE5467F53408563288ACFF77C58A3791E0CFF52C916201905A220CDFDF8705
```

[Recorded browser verification](evidence/operator-offline.mp4) · [Operator-offline runbook](DIANA_RUN.md)
