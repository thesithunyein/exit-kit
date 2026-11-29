# Threat model

- **Operator outage.** A user who saved a supported proof can verify and claim it through a separate deployment or the CLI. A request that has not made it into an executable batch still depends on rollup progress.
- **File modification.** The file is untrusted. The app rebuilds the leaf and path, verifies the receipt against the chain, and submits the exact verified recipient and amount. It restricts files, proof depth, amounts, and supported network.
- **Duplicate submission.** Diana enforces one execution for a withdrawal. The UI treats a successful indexed payout event matching the withdrawal fields as paid. An unavailable index fails closed. In an indexing delay the chain remains the arbiter.
- **Network trust and pruning.** Local signature and Merkle checks use public node data received via the web proxy, or directly in the CLI. The web version is not a light client. A receipt does not recreate pruned execution state. Unavailable data prevents a ready result.
- **Key and data handling.** The recovery file contains payout metadata and no keys. QoreX and the independent CLI own their respective signing boundaries. KEM notes are confidential to holders of their recipient keys. ML-KEM alone does not authenticate a note's sender. Keep signer files outside the repository and separate from the recovery files.
- **Scope.** Diana test assets only. An invalid, unsupported, pending, or paid claim cannot be submitted by the normal web flow. The verifier supports the project’s Qledger v1 rollup and other compatible Diana rollups. [Deployment and verification evidence](EVIDENCE.md)

## Sealed exit packets

| Adversary or failure | Impact if unmitigated | Mitigation | Covered by | Residual risk |
| --- | --- | --- | --- | --- |
| Holder of a stolen packet (email, cloud, operator leak) | Learns amount, proof and receipt | QoreSeal ML-KEM-1024 (hybrid + X25519 with a card) to the recipient's registered key | `sealed-packet.test.js`: wrong key rejected | Header (recipient, rollup, batch, withdrawal) and size stay visible |
| Attacker relabels a packet's header | User misreads which withdrawal it holds | Header is AAD; decrypted file must match it | Relabel tests for each header field | None known |
| Ciphertext tampering | Corrupted or substituted payload | AES-256-GCM authentication fails closed | Flipped-byte test, Try to break it | None known |
| Sender seals a forged recovery file | User shown a fake withdrawal | After decrypting, proof and signed receipt are verified against Diana; envelopes are not trusted as authentic | `recovery.test.js`, forged recipient and amount tests | Same network trust as unsealed files |
| Sealing to an attacker's key | Attacker reads the payout data | Keys come only from Diana's registry; ML-DSA-87 key required; recipient card must verify with the registered ML-DSA-87 key and name the registered ML-KEM key | Card for another key, missing key, missing ML-DSA tests | A compromised Diana node or proxy could serve wrong keys; the CLI queries the node directly |
| Wrong or rotated seal key | Packet cannot be opened, or a stale key is trusted | Key file address must equal the recipient; its ML-KEM key is compared with Diana's registered key | `keyMatchesChain` tests | Old packets need the old seed after rotation |
| Seal key theft | Every packet sealed to the user can be read | Key file written with mode 0600 and never uploaded; claims still need the wallet signer | Manual | Equivalent to losing a private key |
| Replay of a paid claim | Duplicate payout attempt | Indexed payout check; Diana enforces one execution | Try to break it (live payout lookup) | Index delay shows as unavailable, not paid |

