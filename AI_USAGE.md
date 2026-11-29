# AI usage

The project owner selected the goal, product brief, references, and delivery requirements. Codex researched the protocol, implemented the recovery flow and operator commands, and exercised the checks below.

- The wallet integration review caught that QoreX expects protobuf bytes. The browser calls the same official registry used by the native RDK before handing the message to QoreX.
- The verifier tests a global withdrawal index greater than 32 bits against the official RDK tree. This catches accidental numeric bitwise truncation during proof verification.
- Tests replace the recipient and amount, cross the signed integer boundary, and supply a wrong-chain file. Run `npm test`.
- `node scripts/check-diana.mjs` re-reads the historical public transaction, rebuilds the signed receipt, validates the proof, and checks the indexed payout. It performs public reads only.

There are no AI decisions in the claim, verification, or signing paths. Human review and completion of the Exit Kit-owned withdrawal are tracked separately from these checks.

## Sealed exit packets (Encrypted Apps)

- The project owner chose to enter Encrypted Apps, set the product direction (seal the recovery file itself, keep the rollup and watchtower as depth), and defined the demo.
- Claude (Anthropic) read the QoreSeal and QoreSign sources, then wrote `src/sealed-packet.js`, the browser flows (open, seal, Connect QoreX, Try to break it), the `seal-key`, `card`, `seal-recovery` and `open-recovery` commands, watchtower sealing, the negative tests, CI and the threat-model table.
- Decisions made from the library sources rather than guesses: the packet header is QoreSeal AAD, so a relabeled packet fails to open; hybrid mode is used only when a recipient card verifies against the registered ML-DSA-87 and ML-KEM keys; the recipient card is checked against Diana before it is written.
- The owner runs `npm test`, `npm run build` and the on-chain sealing demo, and reviews every change before it ships. Cryptography comes from QoreSeal and QoreSign; Exit Kit does not implement its own primitives.

