# Submission: QoreChain Developer Fest

**Project:** Exit Kit · **Category:** Encrypted Apps · **Team:** 1 member (Sithu Nyein, GitHub `thesithunyein`, Myanmar, student) · **Special awards:** Best AI-Native Build, Quantum Campus

**Live app:** https://exitkit.sithunyein.com · **Repository:** https://github.com/thesithunyein/exit-kit · **Demo video (≤ 3 min):** https://youtu.be/j9mf385Z60k

**One line:** a quantum-safe locked file (ML-KEM-1024) that only the withdrawal's owner can open, verified on QoreChain Diana, so a rollup withdrawal can be claimed even when the rollup's app or operator is offline.

## Encrypted Apps requirements

| Requirement | Implementation | Evidence |
| --- | --- | --- |
| ML-KEM-1024 encryption | `src/sealed-packet.js` seals the full recovery file with QoreSeal (ML-KEM-1024, FIPS 203); hybrid ML-KEM-1024 + X25519 when a recipient card verifies | `test/sealed-packet.test.js`; [sealed packet](evidence/sealed/exit-kit-diana-1-0.sealed) |
| Registered recipient keys | Keys are read only from Diana's KEM registry (`/qorechain/pqc/v1/kem/{address}`); sealing is refused when none is registered | [Recipient KEM registration tx](https://explore.qore.network/tx/74F1CF0EA8AB33759EE086967D05B67ABB1461FA600A0324842EEC5BFAF52028) · [Operator KEM registration tx](https://explore.qore.network/tx/DEA04DE1A5CEBB552166F3918FD26C59094A96A38CF28618CEFA45EB2B64C493) |
| ML-DSA key binding | QoreSign recipient card signed by the account's registered ML-DSA-87 key, naming its registered ML-KEM key, verified against Diana before sealing; without a card the account must hold an ML-DSA-87 key | [Recipient card](evidence/sealed/recipient.card.json); `resolveBoundRecipient`; card tests |
| Client-side encryption and decryption | Sealing (Tools → Lock a file for someone) and opening (Claim) run in the browser; keys and plaintext are never uploaded | Live app; `src/main.js`; [watchtower report](evidence/exit-kit-watch-sealed.json) for the CLI path |

## Submission checklist

| Rule | Status |
| --- | --- |
| Public GitHub repository, MIT or Apache-2.0 | ✅ Public, [MIT](LICENSE) |
| README | ✅ [README.md](README.md) |
| Video of up to 3 minutes | ✅ [Demo video](https://youtu.be/j9mf385Z60k) |
| Testnet addresses used | ✅ See below |
| Open-source libraries, kits and templates credited | ✅ [README credits](README.md#license-and-credits): QoreChain RDK, QoreSeal, QoreSign (Apache-2.0), Primer Octicons (MIT) |
| Built during the event (4 Nov – 2 Dec 2026) | ✅ First commit 27 Nov 2026; all commits 27–29 Nov 2026 |
| Original work | ✅ Exit Kit's own code and rollup. Vigil (`vigil-pay-1`) and SkyProof (`skyproof-1`) are other teams' rollups that Exit Kit only *reads* to show compatibility; they are credited in [EVIDENCE.md](EVIDENCE.md) |
| Deployed on QoreChain testnet | ✅ Diana (`qorechain-diana`) |
| Team size for the category (1–4) | ✅ 1 |
| AI usage documented (Best AI-Native Build) | ✅ [AI_USAGE.md](AI_USAGE.md) |

## Testnet addresses and identifiers (Diana, `qorechain-diana`)

| Address or ID | Role |
| --- | --- |
| `qor12tx7qgvat5ejy7fyzkr0979rh43lxgrn7m66ul` | Operator, creator of rollup `exit-kit-diana` |
| `qor1cply049ldnppjzam2sp59wr0vhph9w8s3qk262` | Recipient: registered ML-KEM-1024 key, signed recipient card, submitted the claim |
| `exit-kit-diana` | Exit Kit's Qledger v1 rollup |

Key transactions: [rollup creation](https://explore.qore.network/tx/E6B2BA463C17901CA986F72CC079A1A6CE914387909190042A76534E2BA8823B) · [signed withdrawal batch](https://explore.qore.network/tx/3B34F8C270637F8FF9F3B3C512791EB7362BB1180B4029E55F5815338759CD9E) · [payout claimed with the operator offline](https://explore.qore.network/tx/53FE5467F53408563288ACFF77C58A3791E0CFF52C916201905A220CDFDF8705). Full list: [EVIDENCE.md](EVIDENCE.md).

## Verify in two minutes

1. Open the [live app](https://exitkit.sithunyein.com) and click **Watch the attack demo**: a real withdrawal is locked with ML-KEM-1024 and six attacks are blocked, in the browser, with no key needed.
2. Click **See an example**: the real locked file shows its owner, protection (ML-KEM-1024 + X25519) and lock owner (ML-DSA-87 card).
3. `npm ci && npm test` runs 13 tests, including wrong key, tampered ciphertext, relabeled header, forged recipient and amount, and card binding.
4. `node scripts/claim.mjs evidence/exit-kit-payout.json` re-checks the payout against Diana without a signer.

## Scope and limits (stated plainly)

- Testnet only (Diana). QoreSeal 0.1.0 is pending external review.
- QoreSeal hides the payload; the file's header (owner, rollup, batch, withdrawal) and size stay visible.
- The web app reads Diana through an allowlisted proxy and is not a light client; the CLI queries the node directly. See [THREAT_MODEL.md](THREAT_MODEL.md).
