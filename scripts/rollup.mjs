import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  EMPTY_INBOX_ACC, QledgerLedger, bytesToHex, decodeWireBytes, encodeQledgerTx,
  executeQledger, fetchQledgerEntries, inboxRangeHash, isCanonicalQorAddress, isRestNotFound,
  planQledgerBatch, qledgerAccumulate, qledgerKeypairFromSeed, qledgerWithdrawalProof,
  signQledgerTx,
} from '@qorechain/rdk';
import { CHAIN_ID, DIANA_REST, ROLLUP_ID, chainClient, exportRecovery } from '../src/recovery.js';
import { committed, connectSigner, mnemonicFor } from './signer.mjs';

const client = chainClient();
const operation = process.argv[2];
const rollupId = process.env.EXIT_KIT_ROLLUP || 'exit-kit-diana';
const environment = { chainId: CHAIN_ID, rollupId };

async function replay() {
  const ledger = new QledgerLedger();
  const batches = await client.rest.listBatches(rollupId);
  const indexed = new Map();
  const rest = {
    searchTxs(query) {
      if (!indexed.has(query)) indexed.set(query, client.rest.searchTxs(query));
      return indexed.get(query);
    },
    getPostedData: client.rest.getPostedData.bind(client.rest),
    getInbox: client.rest.getInbox.bind(client.rest),
  };
  let sequence = 0n;
  let acc = EMPTY_INBOX_ACC;
  const executed = new Map();
  for (const batch of batches) {
    const end = BigInt(batch.inboxEnd);
    if (BigInt(batch.inboxStart) !== sequence || end <= sequence) throw new Error('Chain inbox ranges are incomplete.');
    const entries = await fetchQledgerEntries(rest, { ...environment, from: sequence, to: end, accFrom: acc });
    const nextAcc = qledgerAccumulate({ ...environment, from: sequence, accFrom: acc, entries });
    const dataHash = inboxRangeHash({ ...environment, from: sequence, to: end, accFrom: acc, accTo: nextAcc });
    const result = executeQledger(environment, ledger, entries);
    if (bytesToHex(dataHash) !== bytesToHex(decodeWireBytes(batch.dataHash)) ||
        bytesToHex(result.stateRoot) !== bytesToHex(decodeWireBytes(batch.stateRoot)) ||
        bytesToHex(result.withdrawalsRoot) !== (batch.withdrawalsRoot ? bytesToHex(decodeWireBytes(batch.withdrawalsRoot)) : '')) {
      throw new Error('Published roots differ from independent replay at batch ' + batch.batchIndex);
    }
    executed.set(batch.batchIndex, result.withdrawals);
    sequence = end;
    acc = nextAcc;
  }
  return { ledger, batches, executed };
}

async function lookupRollup() {
  try { return await client.rest.getRollup(rollupId); }
  catch (error) { if (isRestNotFound(error)) return null; throw error; }
}

function sameBytes(a, b) {
  return Boolean(a && b) && a.length === b.length && a.every((byte, i) => byte === b[i]);
}

// Watchtower: seal a recovery file for every withdrawal in the replayed batches
// to its recipient's registered ML-KEM-1024 key. Recipients without a bound key
// are reported, never sealed to a guessed key.
async function sealWithdrawals(batches, executed, dir) {
  const { parseRecipientCard, resolveBoundRecipient, sealRecovery } = await import('../src/sealed-packet.js');
  await mkdir(dir, { recursive: true });
  const cardsDir = process.env.EXIT_KIT_CARDS_DIR;
  const packets = [];
  for (const batch of batches) {
    const withdrawals = executed.get(batch.batchIndex) ?? [];
    for (let position = 0; position < withdrawals.length; position++) {
      const entry = withdrawals[position];
      const name = [rollupId, batch.batchIndex, entry.index].join('-') + '.sealed';
      const record = { batch: batch.batchIndex, withdrawal: String(entry.index), recipient: entry.recipient, file: name };
      try {
        const proof = qledgerWithdrawalProof(CHAIN_ID, rollupId, withdrawals, position).map(bytesToHex);
        const file = await exportRecovery(client, DIANA_REST, { rollupId, batchIndex: String(batch.batchIndex),
          withdrawalIndex: String(entry.index), recipient: entry.recipient, amount: String(entry.amount), proof });
        let card;
        if (cardsDir) {
          try { card = parseRecipientCard(await readFile(join(cardsDir, entry.recipient + '.card.json'), 'utf8')); }
          catch (error) { if (error.code !== 'ENOENT') throw error; }
        }
        const bound = await resolveBoundRecipient({ rest: DIANA_REST, address: entry.recipient, card });
        record.binding = bound.binding;
        try {
          await writeFile(join(dir, name), sealRecovery(file, bound.recipient), { flag: 'wx' });
          record.status = 'sealed';
        } catch (error) {
          if (error.code !== 'EEXIST') throw error;
          record.status = 'exists';
        }
      } catch (error) {
        record.status = 'skipped';
        record.reason = error.message;
      }
      packets.push(record);
    }
  }
  return packets;
}

function positiveAmount(value, label) {
  if (!/^[1-9][0-9]{0,17}$/.test(value || '')) throw new Error(label + ' must be a positive amount in uQOR.');
  return BigInt(value);
}

async function run() {
  if (!ROLLUP_ID.test(rollupId)) throw new Error('EXIT_KIT_ROLLUP must be a valid Diana rollup ID.');
  if (operation === 'watch') {
    const rollup = await lookupRollup();
    if (rollup?.executionVm !== 'qledger-v1') throw new Error('The configured Diana rollup has not been provisioned.');
    const { batches, executed } = await replay();
    const { buildSettlementReceipt, verifySettlementReceipt } = await import('@qorechain/rdk');
    const statuses = [];
    for (const batch of batches) {
      const receipt = await buildSettlementReceipt(client, rollupId, batch.batchIndex);
      if (!(await verifySettlementReceipt(receipt, { client })).valid) throw new Error('Unverifiable anchor on batch ' + batch.batchIndex);
      statuses.push({
        batch: batch.batchIndex, status: batch.status, signedReceipt: true, anchorHeight: receipt.mainChainHeight,
        stateRoot: receipt.stateRoot,
        withdrawalsRoot: batch.withdrawalsRoot ? bytesToHex(decodeWireBytes(batch.withdrawalsRoot)) : null,
      });
    }
    const inbox = await client.rest.getInbox(rollupId);
    const sealDir = process.env.EXIT_KIT_SEAL_DIR;
    const packets = sealDir ? await sealWithdrawals(batches, executed, sealDir) : undefined;
    console.log(JSON.stringify({ rollupId, batches: statuses, inboxHead: inbox.headSequence,
      consumedThrough: inbox.consumedSequence, ...(packets ? { packets } : {}),
      checkedAt: new Date().toISOString() }, null, 2));
    return;
  }
  if (operation === 'export') {
    const [batchText, claimText, filePath] = process.argv.slice(3);
    if (!/^\d+$/.test(batchText || '') || !/^\d+$/.test(claimText || '') || !filePath) {
      throw new Error('Usage: node scripts/rollup.mjs export <batch-index> <withdrawal-index> <output.recovery.json>');
    }
    const { executed } = await replay();
    const withdrawals = executed.get(Number(batchText));
    const position = withdrawals?.findIndex(item => item.index === BigInt(claimText)) ?? -1;
    if (position < 0) throw new Error('Withdrawal does not appear in the independently replayed batch.');
    const entry = withdrawals[position];
    const proof = qledgerWithdrawalProof(CHAIN_ID, rollupId, withdrawals, position).map(bytesToHex);
    const file = await exportRecovery(client, DIANA_REST, { rollupId, batchIndex: String(Number(batchText)),
      withdrawalIndex: String(entry.index), recipient: entry.recipient, amount: String(entry.amount), proof });
    await writeFile(filePath, JSON.stringify(file, null, 2) + '\n', { flag: 'wx' });
    console.log('Recovery file created for batch ' + file.batchIndex + ', withdrawal ' + file.withdrawalIndex);
    return;
  }
  if (operation === 'seal-note') {
    const [recipient, input, output] = process.argv.slice(3);
    if (!isCanonicalQorAddress(recipient || '') || !input || !output) throw new Error('Usage: node scripts/rollup.mjs seal-note <recipient> <input-file> <output-file>');
    const { sealResponderNote } = await import('./responder-note.mjs');
    const { fetchMlkemPublicKey } = await import('@qorechain/qoreseal/network');
    const mlkemPublicKey = await fetchMlkemPublicKey({ address: recipient, rest: DIANA_REST });
    const envelope = sealResponderNote(rollupId, mlkemPublicKey, await readFile(input));
    await writeFile(output, envelope + '\n', { flag: 'wx' });
    return;
  }
  if (operation === 'seal-recovery') {
    const [input, output, cardPath] = process.argv.slice(3);
    if (!input || !output) throw new Error('Usage: node scripts/rollup.mjs seal-recovery <file.recovery.json> <output.sealed> [recipient.card.json]');
    const { parseRecipientCard, resolveBoundRecipient, sealRecovery } = await import('../src/sealed-packet.js');
    const { parseRecovery, verifyRecovery } = await import('../src/recovery.js');
    const file = parseRecovery(await readFile(input, 'utf8'));
    const status = await verifyRecovery(client, DIANA_REST, file);
    if (!['ready', 'pending', 'paid'].includes(status.state)) throw new Error('The recovery file does not verify on Diana (' + status.state + ').');
    const card = cardPath ? parseRecipientCard(await readFile(cardPath, 'utf8')) : undefined;
    const bound = await resolveBoundRecipient({ rest: DIANA_REST, address: file.recipient, card });
    await writeFile(output, sealRecovery(file, bound.recipient), { flag: 'wx' });
    console.log('Sealed to ' + bound.address + ' (' + bound.binding + ', ' + status.state + ')');
    return;
  }
  if (operation === 'open-recovery') {
    const [input, keyPath, output] = process.argv.slice(3);
    if (!input || !keyPath || !output) throw new Error('Usage: node scripts/rollup.mjs open-recovery <input.sealed> <seal-key.secret.json> <output.recovery.json>');
    const { keyMatchesChain, openSealedPacket, parseSealKeyFile, parseSealedPacket } = await import('../src/sealed-packet.js');
    const packet = parseSealedPacket(await readFile(input, 'utf8'));
    const { address, keys } = parseSealKeyFile(await readFile(keyPath, 'utf8'));
    if (address !== packet.header.recipient) throw new Error('This seal key belongs to ' + address + ', not the packet recipient.');
    const file = openSealedPacket(packet, keys);
    if (!(await keyMatchesChain({ rest: DIANA_REST, address, keys }))) {
      console.error('Warning: this seal key is not the ML-KEM-1024 key Diana currently has registered for ' + address + '.');
    }
    await writeFile(output, JSON.stringify(file, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    console.log('Opened withdrawal ' + file.withdrawalIndex + ' of batch ' + file.batchIndex);
    return;
  }
  const mnemonic = await mnemonicFor(process.env.QORE_SIGNER_FILE);
  if (operation === 'seal-key' || operation === 'card') {
    const [output] = process.argv.slice(3);
    if (!output) throw new Error('Usage: node scripts/rollup.mjs ' + operation + ' <output-file>');
    const { signerFromEnv } = await import('@qorechain/rdk');
    const [account] = await (await signerFromEnv({ QORE_MNEMONIC: mnemonic })).getAccounts();
    const { deriveSealKeys, sealSeedFromMnemonic, signRecipientCard } = await import('@qorechain/qoreseal');
    if (operation === 'seal-key') {
      const { sealKeyFile } = await import('../src/sealed-packet.js');
      await writeFile(output, sealKeyFile({ address: account.address, seed: sealSeedFromMnemonic({ mnemonic }) }),
        { flag: 'wx', mode: 0o600 });
      console.log('Seal key for ' + account.address + ' written. Keep it private; it opens every packet sealed to you.');
      return;
    }
    const { deriveCanonicalPqKey, deriveClassicalKey } = await import('@qorechain/qoresign');
    const { fetchPqKeyStatus } = await import('@qorechain/qoresign/network');
    const pqKey = deriveCanonicalPqKey({ mnemonic, address: account.address });
    const registered = await fetchPqKeyStatus({ rest: DIANA_REST, address: account.address });
    if (!registered.registered || !sameBytes(registered.publicKey, pqKey.publicKey)) {
      throw new Error('The ML-DSA-87 key on Diana for ' + account.address + ' is not the canonical key of this mnemonic. Sign the card with the wallet that registered it.');
    }
    const card = signRecipientCard({ chainId: CHAIN_ID, address: account.address, keys: deriveSealKeys({ mnemonic }),
      classicalKey: deriveClassicalKey({ mnemonic }), pqKey });
    const { resolveBoundRecipient } = await import('../src/sealed-packet.js');
    await resolveBoundRecipient({ rest: DIANA_REST, address: account.address, card });
    await writeFile(output, JSON.stringify(card, null, 2) + '\n', { flag: 'wx' });
    console.log('Recipient card for ' + account.address + ' signed with ML-DSA-87 and verified against Diana.');
    return;
  }
  if (operation === 'open-note') {
    const [input, output] = process.argv.slice(3);
    if (!input || !output) throw new Error('Usage: node scripts/rollup.mjs open-note <input-file> <output-file>');
    const { deriveSealKeys } = await import('@qorechain/qoreseal');
    const { openResponderNote } = await import('./responder-note.mjs');
    const plaintext = openResponderNote(rollupId, deriveSealKeys({ mnemonic }), await readFile(input, 'utf8'));
    await writeFile(output, plaintext, { flag: 'wx', mode: 0o600 });
    return;
  }
  if (!['create', 'bond', 'deposit', 'request-withdrawal', 'batch', 'register-kem'].includes(operation)) {
    throw new Error('Use create, bond, deposit, request-withdrawal, batch, export, watch, register-kem, seal-key, card, seal-recovery, open-recovery, seal-note, or open-note.');
  }
  const tx = await connectSigner(client, mnemonic);
  const keys = qledgerKeypairFromSeed(createHash('sha256').update('exit-kit-diana-qledger\0' + mnemonic).digest());
  let response;
  if (operation === 'create') {
    if (await lookupRollup()) throw new Error('This rollup already exists.');
    const params = await client.params();
    response = await tx.createRollup({ rollupId, profile: 'nft', vmType: 'cosmwasm',
      stakeAmount: params.minStakeForRollup, executionVm: 'qledger-v1', sequencing: 'based' });
  } else {
    if (operation !== 'register-kem' && (await lookupRollup())?.creator !== tx.address) {
      throw new Error('This operator command requires the configured rollup’s creator account.');
    }
    if (operation === 'bond') {
      const params = await client.params();
      const current = await client.rest.getSubmitterBond(rollupId, tx.address);
      const shortage = BigInt(params.minSubmitterBond) - BigInt(current.amount);
      if (shortage <= 0n) { console.log('Operator bond already covers the minimum.'); return; }
      response = await tx.bondRollupSubmitter({ rollupId, amount: shortage });
    } else if (operation === 'register-kem') {
      const { deriveSealKeys } = await import('@qorechain/qoreseal');
      response = await tx.registerKemKey({ publicKey: deriveSealKeys({ mnemonic }).mlkemPublicKey });
    } else if (operation === 'deposit') {
      response = await tx.depositToRollup({ rollupId, account: keys.accountId, amount: positiveAmount(process.argv[3], 'Deposit') });
    } else if (operation === 'request-withdrawal') {
      const recipient = process.argv[4] || tx.address;
      if (!isCanonicalQorAddress(recipient)) throw new Error('Provide a valid Diana recipient.');
      const { ledger } = await replay();
      const amount = positiveAmount(process.argv[3], 'Withdrawal');
      const account = ledger.get(keys.accountId);
      if (account.balance < amount) throw new Error('The settled L2 balance does not cover this withdrawal.');
      const withdrawal = signQledgerTx({ ...environment, ...keys, recipient, amount, nonce: account.nonce });
      response = await tx.postRollupData({ rollupId, data: encodeQledgerTx(withdrawal) });
    } else {
      const { ledger } = await replay();
      const plan = await planQledgerBatch(client.rest, { ...environment, submitter: tx.address, ledger });
      response = await tx.submitBatch(plan.input, { anchor: 'require' });
    }
  }
  console.log('https://explore.qore.network/tx/' + committed(response));
}

try { await run(); }
catch (error) { console.error(error.message); process.exitCode = 1; }
