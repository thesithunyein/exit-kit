// Sealed exit packets: a recovery file encrypted with QoreSeal (ML-KEM-1024,
// FIPS 203) to the recipient's KEM key registered on Diana, and bound to the
// recipient's ML-DSA-87 identity. Sealing and opening run on the user's device.
import {
  envelopeFromText, envelopeToText, isQoreSealError, open, seal, sealKeysFromSeed, verifyRecipientCard,
} from '@qorechain/qoreseal';
import { fetchMlkemPublicKey } from '@qorechain/qoreseal/network';
import { fetchPqKeyStatus } from '@qorechain/qoresign/network';
import { isCanonicalQorAddress } from '@qorechain/rdk';
import { CHAIN_ID, RecoveryError, SEALED_LIMIT } from './recovery-common.js';
import { ROLLUP_ID, parseRecovery } from './recovery.js';

export const SEALED_FORMAT = 'exit-kit-sealed';
export const KEY_FORMAT = 'exit-kit-seal-key';
export const PURPOSE = 'exit-kit-recovery';
export { SEALED_LIMIT };
const AAD_LABEL = 'exit-kit-sealed-v1|';
const BINDINGS = { hybrid: 'recipient-card', mlkem: 'kem-registry' };
const INDEX = /^(0|[1-9][0-9]{0,19})$/;
const SEED = /^[0-9a-f]{64}$/;

const encoder = new TextEncoder();

function hex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function bytesFromHex(text) {
  return Uint8Array.from(text.match(/../g), pair => parseInt(pair, 16));
}

function sameBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function headerFor(file, mode) {
  return { chainId: CHAIN_ID, rollupId: file.rollupId, batchIndex: file.batchIndex,
    withdrawalIndex: file.withdrawalIndex, recipient: file.recipient, mode, binding: BINDINGS[mode] };
}

// Every header field is authenticated as AAD: editing the visible header of a
// packet makes it fail to open rather than mislabel what is inside.
export function packetAad(header) {
  return encoder.encode(AAD_LABEL + JSON.stringify([header.chainId, header.rollupId, header.batchIndex,
    header.withdrawalIndex, header.recipient, header.mode, header.binding]));
}

function checkHeader(header) {
  if (!header || typeof header !== 'object' || header.chainId !== CHAIN_ID ||
      typeof header.rollupId !== 'string' || !ROLLUP_ID.test(header.rollupId) ||
      typeof header.batchIndex !== 'string' || !INDEX.test(header.batchIndex) ||
      typeof header.withdrawalIndex !== 'string' || !INDEX.test(header.withdrawalIndex) ||
      typeof header.recipient !== 'string' || !isCanonicalQorAddress(header.recipient) ||
      !(header.mode in BINDINGS) || header.binding !== BINDINGS[header.mode]) {
    throw new RecoveryError('This locked file is damaged or from an unsupported version.');
  }
  return { chainId: header.chainId, rollupId: header.rollupId, batchIndex: header.batchIndex,
    withdrawalIndex: header.withdrawalIndex, recipient: header.recipient, mode: header.mode, binding: header.binding };
}

/**
 * Seal a recovery file to one recipient. `recipient` comes from
 * resolveBoundRecipient (or recipientOf for offline demos): it carries an
 * X25519 key only when a recipient card verified, which selects hybrid mode.
 */
export function sealRecovery(recovery, recipient) {
  const file = parseRecovery(typeof recovery === 'string' ? recovery : JSON.stringify(recovery));
  if (!recipient?.mlkemPublicKey) throw new RecoveryError('The recipient has no ML-KEM-1024 key.');
  const mode = recipient.x25519PublicKey ? 'hybrid' : 'mlkem';
  const header = headerFor(file, mode);
  const envelope = seal({ chainId: CHAIN_ID, purpose: PURPOSE, mode, recipients: [recipient],
    plaintext: encoder.encode(JSON.stringify(file)), aad: packetAad(header) });
  return JSON.stringify({ format: SEALED_FORMAT, version: 1, header, envelope: envelopeToText(envelope) }, null, 2) + '\n';
}

export function isSealedPacket(text) {
  try { return JSON.parse(text)?.format === SEALED_FORMAT; }
  catch { return false; }
}

export function parseSealedPacket(text) {
  if (typeof text !== 'string' || encoder.encode(text).length > SEALED_LIMIT) {
    throw new RecoveryError('Choose a sealed packet smaller than 160 KB.');
  }
  let input;
  try { input = JSON.parse(text); }
  catch { throw new RecoveryError('This sealed packet is not valid JSON.'); }
  if (input?.format !== SEALED_FORMAT || input.version !== 1) {
    throw new RecoveryError('Exit Kit could not recognize this sealed packet version.');
  }
  const header = checkHeader(input.header);
  if (typeof input.envelope !== 'string' || !input.envelope.startsWith('qoreseal:')) {
    throw new RecoveryError('This sealed packet has no QoreSeal envelope.');
  }
  return { format: SEALED_FORMAT, version: 1, header, envelope: input.envelope };
}

function openFailure(error) {
  if (isQoreSealError(error, 'NOT_A_RECIPIENT')) return 'This key file doesn’t unlock this file. Check that it belongs to the address shown.';
  if (isQoreSealError(error, 'MALFORMED_ENVELOPE') || isQoreSealError(error, 'UNSUPPORTED_VERSION')) {
    return 'This locked file is damaged. Ask for a fresh copy.';
  }
  return 'This file won’t unlock: the key is wrong or the file was changed.';
}

/** Decrypt on this device, then re-validate the recovery file it holds. */
export function openSealedPacket(packet, keys) {
  let plaintext;
  try {
    plaintext = open({ chainId: CHAIN_ID, purpose: PURPOSE, envelope: envelopeFromText(packet.envelope),
      keys, aad: packetAad(packet.header) });
  } catch (error) {
    throw new RecoveryError(openFailure(error));
  }
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(plaintext); }
  catch { throw new RecoveryError('The decrypted packet is not a recovery file.'); }
  const file = parseRecovery(text);
  for (const field of ['rollupId', 'batchIndex', 'withdrawalIndex', 'recipient']) {
    if (file[field] !== packet.header[field]) {
      throw new RecoveryError('This file was changed: its label doesn’t match what’s inside.');
    }
  }
  return file;
}

/** Test and demo helper: flip one ciphertext byte of a packet. */
export function tamperedPacket(packet) {
  const bytes = envelopeFromText(packet.envelope);
  bytes[bytes.length - 1] ^= 0x01;
  return { ...packet, envelope: envelopeToText(bytes) };
}

export function sealKeyFile({ address, seed }) {
  if (!isCanonicalQorAddress(address) || !(seed instanceof Uint8Array) || seed.length !== 32) {
    throw new RecoveryError('A seal key needs a QoreChain address and a 32-byte seed.');
  }
  return JSON.stringify({ format: KEY_FORMAT, version: 1, chainId: CHAIN_ID, address, seed: hex(seed) }, null, 2) + '\n';
}

export function parseSealKeyFile(text) {
  let input;
  try { input = JSON.parse(text); }
  catch { throw new RecoveryError('This key file is not valid JSON.'); }
  if (input?.format !== KEY_FORMAT || input.version !== 1 || input.chainId !== CHAIN_ID ||
      typeof input.address !== 'string' || !isCanonicalQorAddress(input.address) ||
      typeof input.seed !== 'string' || !SEED.test(input.seed)) {
    throw new RecoveryError('Exit Kit could not recognize this seal key file.');
  }
  return { address: input.address, keys: sealKeysFromSeed(bytesFromHex(input.seed)) };
}

function networkError(error) {
  if (error instanceof RecoveryError) return error;
  if (isQoreSealError(error, 'KEM_KEY_NOT_REGISTERED')) {
    return new RecoveryError('This recipient has not registered an ML-KEM-1024 key on Diana.');
  }
  if (isQoreSealError(error, 'UNSUPPORTED_ALGORITHM') || isQoreSealError(error, 'INVALID_KEY')) {
    return new RecoveryError('This recipient’s registered KEM key is not a valid ML-KEM-1024 key.');
  }
  return error;
}

/**
 * Read the recipient's keys from Diana and check how the encryption key is
 * bound to the account's ML-DSA-87 identity:
 * - `recipient-card`: a QoreSign card signed with the account's ML-DSA-87 key
 *   names the registered ML-KEM-1024 key (hybrid ML-KEM-1024 + X25519).
 * - `kem-registry`: no card; the ML-KEM-1024 key was registered by a hybrid
 *   (secp256k1 + ML-DSA-87) signed transaction of an account with an ML-DSA-87
 *   key on chain (ML-KEM-1024 only).
 * Sealing is refused when either key is missing or the card does not verify.
 */
export async function resolveBoundRecipient({ rest, fetch, address, card }) {
  if (typeof address !== 'string' || !isCanonicalQorAddress(address)) {
    throw new RecoveryError('The recipient must be a valid QoreChain address.');
  }
  let mlkemPublicKey;
  let pq;
  try {
    mlkemPublicKey = await fetchMlkemPublicKey({ rest, fetch, address });
    pq = await fetchPqKeyStatus({ rest, fetch, address });
  } catch (error) { throw networkError(error); }
  if (!pq.registered || !pq.publicKey) {
    throw new RecoveryError('This recipient has no ML-DSA-87 key on Diana, so its encryption key is not bound to a post-quantum identity.');
  }
  const facts = { address, pqKeyType: pq.keyType ?? 'unknown', possessionProven: pq.possessionProven === true };
  if (!card) return { ...facts, binding: 'kem-registry', recipient: { mlkemPublicKey } };
  let recipient;
  try {
    recipient = verifyRecipientCard({ card, chainId: CHAIN_ID, address, pqPublicKey: pq.publicKey, mlkemPublicKey });
  } catch (error) {
    throw new RecoveryError('The recipient card does not verify against Diana: ' + (error?.message || 'invalid card') + '.');
  }
  return { ...facts, binding: 'recipient-card', recipient };
}

export function parseRecipientCard(text) {
  let card;
  try { card = JSON.parse(text); }
  catch { throw new RecoveryError('This recipient card is not valid JSON.'); }
  if (!card || typeof card !== 'object' || card.version !== 1) throw new RecoveryError('Exit Kit could not recognize this recipient card.');
  return card;
}

/** Whether a key file's ML-KEM-1024 key is the one Diana has registered for its address. */
export async function keyMatchesChain({ rest, fetch, address, keys }) {
  try {
    return sameBytes(await fetchMlkemPublicKey({ rest, fetch, address }), keys.mlkemPublicKey);
  } catch (error) {
    if (isQoreSealError(error, 'KEM_KEY_NOT_REGISTERED')) return false;
    throw error;
  }
}
