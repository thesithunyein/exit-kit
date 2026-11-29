<p align="center">
  <a href="https://exitkit.sithunyein.com/"><img src="public/brand/exit-kit-192.png" width="96" height="96" alt="Exit Kit logo"></a>
</p>

<h1 align="center">Exit Kit</h1>

<p align="center"><strong>Get your money out, even if the app is gone.</strong><br>A quantum-safe locked file only you can open, verified on QoreChain, so you can always claim your rollup withdrawal.</p>

<p align="center">
  <a href="https://exitkit.sithunyein.com/"><img alt="Live web app" src="https://img.shields.io/badge/Web_app-Live-92d6d3?style=flat-square&amp;logo=vercel&amp;logoColor=white&amp;labelColor=161c20"></a>
  <a href="https://exitkit.sithunyein.com/#guide"><img alt="Network: Diana testnet" src="https://img.shields.io/badge/Network-Diana_testnet-92d6d3?style=flat-square&amp;labelColor=161c20"></a>
  <a href="#quick-start"><img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-92d6d3?style=flat-square&amp;logo=nodedotjs&amp;logoColor=white&amp;labelColor=161c20"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-92d6d3?style=flat-square&amp;labelColor=161c20"></a>
</p>

<p align="center">
  <a href="https://exitkit.sithunyein.com/"><img src="docs/exit-kit-hero.webp" width="860" alt="Exit Kit home page: Always get your money out. Buttons to open a locked file, see an example, or watch the attack demo, and a real 1 QOR example claimed while the app was offline."></a>
</p>

<p align="center">
  <a href="https://exitkit.sithunyein.com/#recover">Claim</a> ·
  <a href="https://exitkit.sithunyein.com/#seal-packet">Lock a file</a> ·
  <a href="https://exitkit.sithunyein.com/#lab">Attack demo</a> ·
  <a href="#how-it-works">Architecture</a> ·
  <a href="EVIDENCE.md">Verification</a> ·
  <a href="SECURITY.md">Security</a>
</p>

## QoreChain Developer Fest · Encrypted Apps

Exit Kit is entered in the **Encrypted Apps** category (solo entry). **[SUBMISSION.md](SUBMISSION.md)** maps every rule and requirement to evidence on one page. **[Watch the demo video](https://youtu.be/j9mf385Z60k)**. Each required element maps to code and Diana evidence:

| Requirement | Where it is | Evidence |
| --- | --- | --- |
| ML-KEM-1024 encryption | `src/sealed-packet.js` seals the whole recovery file with QoreSeal (ML-KEM-1024, FIPS 203; hybrid ML-KEM-1024 + X25519 with a recipient card) | `test/sealed-packet.test.js`, **Try to break it** in the [web app](https://exitkit.sithunyein.com/#lab) |
| Registered recipient keys | Keys are read only from Diana's KEM registry (`/qorechain/pqc/v1/kem/{address}`); sealing is refused without one | [Operator KEM registration](https://explore.qore.network/tx/DEA04DE1A5CEBB552166F3918FD26C59094A96A38CF28618CEFA45EB2B64C493) · [Recipient KEM registration](https://explore.qore.network/tx/74F1CF0EA8AB33759EE086967D05B67ABB1461FA600A0324842EEC5BFAF52028) |
| ML-DSA key binding | Recipient card signed with the account's registered ML-DSA-87 key and naming its ML-KEM key, verified against Diana; without a card, the account must hold an ML-DSA-87 key and the registry entry comes from a hybrid-signed transaction | `resolveBoundRecipient`, card tests, `node scripts/rollup.mjs card` |
| Client-side encryption and decryption | Locking (**Tools → Lock a file for someone**) and unlocking (**Claim → Unlock with my key file**) run in the browser; the key file and unlocked details are never uploaded | [Web app](https://exitkit.sithunyein.com/) · `seal-recovery` / `open-recovery` CLI |

The packet protects a real rollup flow: Exit Kit runs its own Qledger v1 rollup on Diana, verifies ML-DSA-87 settlement receipts, and lets a recipient claim while the operator is offline ([payout](https://explore.qore.network/tx/53FE5467F53408563288ACFF77C58A3791E0CFF52C916201905A220CDFDF8705)).

| Testnet address | Role |
| --- | --- |
| `qor12tx7qgvat5ejy7fyzkr0979rh43lxgrn7m66ul` | Operator, creator of rollup `exit-kit-diana` |
| `qor1cply049ldnppjzam2sp59wr0vhph9w8s3qk262` | Independent recipient and claim submitter; registered ML-KEM key |
| `exit-kit-diana` | Qledger v1 rollup ID on Diana (`qorechain-diana`) |

**Sealed packet on Diana keys.** The real batch 1 payout is sealed with hybrid ML-KEM-1024 + X25519 to the recipient's registered ML-KEM key, using a recipient card signed by its ML-DSA-87 key and verified against Diana. Open [`evidence/sealed/exit-kit-diana-1-0.sealed`](evidence/sealed/exit-kit-diana-1-0.sealed) in the [web app](https://exitkit.sithunyein.com/#recover) to see its authenticated header; only the recipient's seal key decrypts it. [Recipient card](evidence/sealed/recipient.card.json)

## What is Exit Kit?

**Get your money out, even if the app is gone.** Exit Kit saves a rollup withdrawal as a locked file that only its owner can open. Open the file in the browser, unlock it with your key file, and Exit Kit checks it against QoreChain and lets you claim the funds, with no help from the rollup's own app or operator.

### Who it is for

- **People using rollup apps** on QoreChain (payments, games, trading) who want a guaranteed way out without learning how rollups work.
- **Rollup operators** who want to promise users "you can always leave, even if we go down". The watchtower locks a file for every withdrawal automatically.
- **Wallets and support teams** who need to hand someone their withdrawal details over email or chat without exposing them.

### Why it exists

- **Rollup apps can go offline.** When a rollup's website or servers stop, ordinary users cannot build the proof they need to withdraw, and their money looks stuck.
- **A plain backup file is not safe enough.** Anyone who sees it learns the amount and address, and someone could edit it to trick you.
- **Quantum computers change the threat.** QoreChain is built for a post-quantum future, so the lock uses ML-KEM-1024 (FIPS 203) and is tied to the owner's ML-DSA-87 (FIPS 204) signing key, so no one can swap in their own.

### How it keeps you safe

- Only your key file opens the locked file. Even the rollup operator's real key is refused.
- Change one byte or relabel the file and it no longer opens.
- After unlocking, the proof and signed settlement receipt are checked against QoreChain, so a fake or edited withdrawal is caught.
- The payout can only go to the address in the proof, and Diana pays each withdrawal once.
- Everything runs on your device. The file, the key, and the unlocked details are never uploaded.

### For rollup operators: the watchtower

Run `EXIT_KIT_SEAL_DIR=sealed node scripts/rollup.mjs watch` and Exit Kit replays every batch of your rollup, checks each signed settlement receipt against Diana, and writes a locked file for every withdrawal, sealed to its owner's registered key. No signer is needed. Owners without a registered key are listed as skipped, never sealed to a guessed key. On 29 November 2026 it replayed `exit-kit-diana` and sealed batch 1, withdrawal 0 to `qor1cply…k262` with the owner's ML-DSA-87 recipient card. [Watchtower report](evidence/exit-kit-watch-sealed.json)

### Try it in 30 seconds

1. Open [Exit Kit](https://exitkit.sithunyein.com/) and click **See an example**. It loads a real locked withdrawal from Diana.
2. Click **No key? Watch a demo**. Exit Kit locks a real withdrawal with a throwaway key and runs six attacks against it. All six are blocked.
3. Have a key file? Click **Unlock with my key file** to see the amount, the recipient, and the payout on Diana.

**In one line:** a quantum-safe locked file that only you can open, verified on QoreChain, so you can always claim your rollup withdrawal.

## Verify a Diana withdrawal

Open the [public recovery file](https://raw.githubusercontent.com/thesithunyein/exit-kit/main/evidence/exit-kit-payout.json) in [Exit Kit](https://exitkit.sithunyein.com/#recover). It shows **Already claimed** and **1 QOR** for batch 1, withdrawal 0 of `exit-kit-diana`. The independent CLI signer submitted the claim after the operator’s batch-submitting session ended.

After `npm ci`, verify the same file directly against Diana from the repository root.

```sh
node scripts/claim.mjs evidence/exit-kit-payout.json
```

[Diana payout transaction](https://explore.qore.network/tx/53FE5467F53408563288ACFF77C58A3791E0CFF52C916201905A220CDFDF8705) · [Recorded recovery](evidence/operator-offline.mp4) · [Evidence and verification scope](EVIDENCE.md)

## The problem

A rollup's interface can go offline while a withdrawal is still waiting to be claimed. Users who saved a Merkle proof and signed settlement receipt can check that withdrawal independently as long as Diana retains the state required to execute it. A withdrawal that has yet to enter an executable batch still depends on rollup progress.

| What you have | Where to start |
| --- | --- |
| A locked `.sealed` file and your key file | Open it in [Claim](https://exitkit.sithunyein.com/#recover). |
| A recovery JSON file | Open it in [Claim](https://exitkit.sithunyein.com/#recover), or lock it for its owner in [Tools](https://exitkit.sithunyein.com/#seal-packet). |
| The L1 hash of a completed payout | Open the receipt in [Tools](https://exitkit.sithunyein.com/#withdrawals). |
| Claim details and the Merkle proof for an unpaid withdrawal | Make a withdrawal file in [Tools](https://exitkit.sithunyein.com/#create-recovery-file). |
| A supported file and a local Diana signer | Use the [independent claim CLI](#independent-claim). |

## How it works

1. **Read the file on-device.** The browser validates the JSON format, supported network, amount, recipient, and proof fields.
2. **Verify against Diana.** Exit Kit recomputes the Qledger withdrawal leaf and its path to the on-chain root. The official RDK verifies the ML-DSA-87 settlement receipt for the same batch.
3. **Check whether it can be claimed.** A batch that is still finalizing shows as pending. After finality, the app checks for a matching indexed payout. Diana enforces single execution even if indexing is delayed.
4. **Approve a ready claim.** QoreX or the independent CLI signs and submits the native withdrawal transaction to Diana. The proof fixes the recipient and amount, and a separate account may pay the network fee.

~~~mermaid
flowchart TB
  subgraph Device["User device"]
    File["Recovery JSON<br/>Claim fields, Merkle proof, signed receipt"]
    Web["Browser verifier"]
    CLI["Independent CLI verifier"]
    Decision{"Verification and payout status"}
    Blocked["Invalid or unavailable<br/>Review the file or retry the read"]
    Pending["Waiting for batch finality"]
    Paid["Already claimed<br/>Display the payout transaction"]
    Ready["Ready to claim"]
    Wallet["QoreX approval"]
    Signer["Local Diana signer<br/>Explicit --broadcast"]
    File --> Web
    File --> CLI
    Web --> Decision
    CLI --> Decision
    Decision -->|Checks fail or required data is unavailable| Blocked
    Decision -->|Verified, awaiting finality| Pending
    Decision -->|Matching payout found| Paid
    Decision -->|Verified, finalized and no payout found| Ready
    Ready -->|Browser route| Wallet
    Ready -->|CLI route| Signer
  end

  Proxy["Exit Kit GET proxy<br/>Allowlisted public queries"]
  subgraph Diana["QoreChain Diana testnet"]
    State["Public REST<br/>Batch roots, receipt inputs and payout events"]
    Execute["Native withdrawal execution<br/>Proof-bound recipient and amount"]
  end

  Web <-->|Public chain queries and responses| Proxy
  Proxy <--> State
  CLI <-->|Direct public REST reads| State
  Wallet -->|Approved signed transaction| Execute
  Signer -->|Signed transaction| Execute
  Execute -->|Payout event| State
~~~

The browser sends public lookup parameters such as rollup and batch IDs or a payout hash through the proxy. The recovery file stays on-device. On approval, the signer submits the withdrawal transaction and its proof to Diana. The web verifier relies on public REST data for chain state. See the [threat model](THREAT_MODEL.md) for the trust assumptions and pruning limits.

## Quick start

Use Node.js 24.

~~~sh
git clone https://github.com/thesithunyein/exit-kit.git
cd exit-kit
npm ci
npm run dev
~~~

Open the local URL printed by Vite. The dev server mounts the same `/api/chain` handler deployed to Vercel. The production build goes to `dist/`.

| Command | Purpose |
| --- | --- |
| `npm test` | Check proof compatibility, input validation, transaction construction, and the proxy allowlist. |
| `npm run build` | Build the static frontend for production. |
| `node scripts/check-diana.mjs` | Reconstruct and verify Vigil's historical Diana payout using live chain data. |
| `node scripts/preflight.mjs <operator-qor1-address>` | Check the operator’s spendable test QOR and Diana’s live deployment requirements. |

## Recovery file format

Version 1 accepts up to 64 KB of JSON and binds the file to Qledger v1 on Diana.

| Field | Expected value |
| --- | --- |
| `format` | `exit-kit-recovery` |
| `version` | `1` |
| `chainId` | `qorechain-diana` |
| `rollupId` | Qledger rollup identifier |
| `batchIndex` | Decimal string within JavaScript's safe integer range |
| `withdrawalIndex` | Global Qledger withdrawal index as a uint64 decimal string |
| `recipient` | Canonical QoreChain Bech32 address |
| `denom` | `uqor` |
| `amount` | Positive int64 decimal string in uQOR |
| `proof` | Array of 32-byte siblings encoded as 64 hex characters each, in leaf-to-root order |
| `receipt` | [RDK v2 settlement receipt](https://docs.qorechain.io/rollups/settlement-receipts/) for the same batch |

The verifier uses the low bits of the global withdrawal index to determine where each sibling belongs in the Merkle path.

## Sealed exit packets

A sealed packet (`.sealed`) is a recovery file encrypted with [QoreSeal](https://github.com/qorechain/qoreseal) (ML-KEM-1024, FIPS 203) to the recipient's KEM key in Diana's registry (`/qorechain/pqc/v1/kem/{address}`). Sealing and opening run on the user's device, in the browser or the CLI.

- **Registered recipient keys.** Exit Kit reads the recipient's ML-KEM-1024 key and ML-DSA-87 key from Diana and refuses to seal if either is missing.
- **ML-DSA key binding.** With a QoreSign recipient card, signed by the account's registered ML-DSA-87 key and naming the registered ML-KEM key, the packet uses hybrid ML-KEM-1024 + X25519 (`binding: recipient-card`). Without a card it uses ML-KEM-1024 only, relying on the registry entry, which Diana accepts only from a hybrid (secp256k1 + ML-DSA-87) signed transaction (`binding: kem-registry`).
- **Authenticated header.** Rollup, batch, withdrawal, recipient, mode and binding are QoreSeal AAD. Editing them makes the packet fail to open. After decryption the file is validated again and must match its header.
- **Opening.** The seal key file holds the 32-byte QoreSeal seed. Exit Kit checks its ML-KEM key against the one Diana has registered for the recipient, then verifies the proof and signed receipt as for any recovery file.

| Command | Purpose |
| --- | --- |
| `node scripts/rollup.mjs register-kem` | Register the signer's ML-KEM-1024 key on Diana. |
| `node scripts/rollup.mjs seal-key <seal-key.secret.json>` | Write the signer's seal key file (keep it private). |
| `node scripts/rollup.mjs card <recipient.card.json>` | Sign a recipient card with the registered ML-DSA-87 key and verify it against Diana. |
| `node scripts/rollup.mjs seal-recovery <file.recovery.json> <out.sealed> [recipient.card.json]` | Verify a recovery file, then seal it to its recipient. |
| `node scripts/rollup.mjs open-recovery <in.sealed> <seal-key.secret.json> <out.recovery.json>` | Open a packet and check the key against Diana. |
| `EXIT_KIT_SEAL_DIR=sealed node scripts/rollup.mjs watch` | Watchtower: replay batches, then seal every withdrawal to its recipient. Set `EXIT_KIT_CARDS_DIR` to a folder of `<qor1-address>.card.json` cards for hybrid packets. |

In the web app, unlock a file from **Claim**, lock one from **Tools → Lock a file for someone**, and click **Watch the attack demo** to watch wrong keys, flipped ciphertext, relabeled headers, forged recipients and amounts, and a replayed claim get rejected.

QoreSeal hides the payload only. The header, its size and the timing stay visible, and envelopes are not signed: Exit Kit trusts a decrypted file only after verifying it against Diana. QoreSeal 0.1.0 is pending external review.

## Independent claim

Check a local file without a signer. If Diana has an indexed payout, the command prints its explorer link.

~~~sh
node scripts/claim.mjs path/to/file.recovery.json
~~~

For a ready claim, set `QORE_SIGNER_FILE` to the absolute path of a signer JSON outside this repository. The JSON needs one `mnemonic` property for a funded Diana-only account. Then run the command with `--broadcast` to submit the claim. Use this route if your QoreX build cannot display the RDK message.

~~~sh
node scripts/claim.mjs path/to/file.recovery.json --broadcast
~~~

## Rollup operations

Set `EXIT_KIT_ROLLUP` to choose a rollup ID. It defaults to `exit-kit-diana`. Signed operator actions use `QORE_SIGNER_FILE` and require Diana test QOR for the relevant stake, bond, deposits, and fees.

For the full payout and operator-offline verification sequence, see the [Diana runbook](DIANA_RUN.md).

| Step | Command | Purpose |
| --- | --- | --- |
| 1 | `node scripts/rollup.mjs create` | Register a based Qledger rollup. |
| 2 | `node scripts/rollup.mjs bond` | Bring the submitter bond up to the chain minimum. |
| 3 | `node scripts/rollup.mjs deposit 2000000` | Deposit 2 test QOR into the operator's L2 account. |
| 4 | `node scripts/rollup.mjs batch` | Publish a signed and anchored settlement batch. |
| 5 | `node scripts/rollup.mjs request-withdrawal 1000000 <qor1-recipient>` | Request a withdrawal of 1 test QOR, then run batch again to include it. |
| 6 | `node scripts/rollup.mjs export <batch> <global-index> <output.recovery.json>` | Replay the inbox, compare roots, and export the proof and signed receipt. |

Run `node scripts/rollup.mjs watch` to replay available batches and check signed anchors without a signer. Both watch and export require access to the relevant historical inbox data. For encrypted responder notes, the same CLI exposes `register-kem`, `seal-note`, and `open-note` through QoreSeal. These envelopes are separate from recovery files.

## Project structure

~~~text
exit-kit/
├── api/
│   └── chain.js                  Vercel API entry point
├── assets/
│   └── exit-kit-crystal-4k.mp4    Full-resolution brand animation
├── evidence/                     Public Diana verification artifacts
├── public/
│   ├── brand/                    App icons, chain mark, and web animation
│   ├── icons/                    Primer Octicons sprite and upstream license
│   └── manifest.webmanifest      App metadata
├── scripts/
│   ├── check-diana.mjs            Historical payout verification
│   ├── claim.mjs                  Independent verification and claim CLI
│   ├── preflight.mjs              Public Diana stake and balance checks
│   ├── responder-note.mjs         ML-KEM envelope helper
│   ├── rollup.mjs                 Rollup lifecycle, replay, exports, and notes
│   └── signer.mjs                 Local Diana signer and transaction checks
├── server/
│   └── chain.js                  Allowlisted Diana REST proxy
├── src/
│   ├── hero-motion.js             Hero playback and reduced-motion behavior
│   ├── main.js                    Browser routes, forms, and wallet handoff
│   ├── recovery-common.js         Shared recovery constants and formatting
│   ├── recovery.js                File validation, proof checks, and RDK calls
│   └── style.css                  Site styles
├── test/
│   ├── recovery.test.js           Recovery and proxy regression tests
│   └── responder-note.test.js     ML-KEM recipient and rollup binding tests
├── index.html                     Web application shell
├── package.json                   Commands and dependencies
├── package-lock.json              Dependency lockfile
├── vercel.json                    Deployment configuration and headers
├── vite.config.js                 Frontend build and local API middleware
├── .gitignore
├── README.md
├── CONTRIBUTING.md
├── CODE_OF_CONDUCT.md
├── SECURITY.md
├── THREAT_MODEL.md
├── EVIDENCE.md
├── DIANA_RUN.md
├── AI_USAGE.md
├── brand.md
└── LICENSE
~~~

## Verification and security

Exit Kit has a confirmed 1 QOR payout from its own Diana rollup, verified in the browser and via the independent signer after the operator’s batch-submitting session ended. The watchtower replayed the signed batch, and the recipient opened the ML-KEM handoff with its Diana-registered key. Compatibility checks also cover a historical Vigil payout and finalized SkyProof batches. [Evidence and test details](EVIDENCE.md)

Recovery files contain payout metadata and should be shared only when necessary. Use the private contact in the security policy for vulnerability reports. [Security policy](SECURITY.md) · [Threat model](THREAT_MODEL.md)

## Contributing

Bug reports, documentation fixes, and pull requests are welcome. [Contributing guide](CONTRIBUTING.md) · [Code of Conduct](CODE_OF_CONDUCT.md)

## License and credits

Exit Kit is released under the [MIT License](LICENSE). The bundled Primer Octicons have their own [MIT notice](public/icons/LICENSE). QoreChain's official RDK, QoreSeal (ML-KEM-1024 envelopes, recipient cards) and QoreSign (ML-DSA-87 key lookup and derivation), all Apache-2.0, provide the protocol, envelope and signing primitives. [QoreChain RDK](https://github.com/qorechain/qorechain-rdk) · [QoreSeal](https://github.com/qorechain/qoreseal) · [QoreSign](https://github.com/qorechain/qoresign) · [AI usage](AI_USAGE.md)

Feasy, Webflow Altitude, and Dribbble's Payment Management UI with Timeline View informed the design. [Brand notes](brand.md) · [4K crystal animation](assets/exit-kit-crystal-4k.mp4)
