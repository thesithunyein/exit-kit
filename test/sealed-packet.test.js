import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { generateSealKeys, recipientOf, sealSeedFromMnemonic, signRecipientCard } from '@qorechain/qoreseal';
import { addressFromPublicKey, deriveCanonicalPqKey, deriveClassicalKey } from '@qorechain/qoresign';
import { CHAIN_ID, RecoveryError, parseRecovery, proofRoot } from '../src/recovery.js';
import {
  keyMatchesChain, openSealedPacket, packetAad, parseSealKeyFile, parseSealedPacket, resolveBoundRecipient,
  sealKeyFile, sealRecovery, tamperedPacket,
} from '../src/sealed-packet.js';
import { allowedChainPath } from '../server/chain.js';

const sample = parseRecovery(await readFile(new URL('../evidence/exit-kit-payout.json', import.meta.url), 'utf8'));
const owner = generateSealKeys();
const attacker = generateSealKeys();
const mlkemOnly = keys => ({ mlkemPublicKey: keys.mlkemPublicKey });
const rejects = (fn, pattern) => assert.throws(fn, error => error instanceof RecoveryError && pattern.test(error.message));

test('a sealed packet opens only with the recipient key and returns the same verified file', () => {
  const packet = parseSealedPacket(sealRecovery(sample, mlkemOnly(owner)));
  assert.equal(packet.header.mode, 'mlkem');
  assert.equal(packet.header.binding, 'kem-registry');
  assert.equal(packet.header.recipient, sample.recipient);
  assert.ok(!JSON.stringify(packet).includes(sample.amount + '"'), 'the amount must not appear outside the envelope');
  assert.deepEqual(openSealedPacket(packet, owner), sample);
  rejects(() => openSealedPacket(packet, attacker), /not a recipient|did not decrypt/);
});

test('hybrid packets need the X25519 key and still open with the full seal key', () => {
  const packet = parseSealedPacket(sealRecovery(sample, recipientOf(owner)));
  assert.equal(packet.header.mode, 'hybrid');
  assert.equal(packet.header.binding, 'recipient-card');
  assert.deepEqual(openSealedPacket(packet, owner), sample);
});

test('tampered ciphertext and relabeled headers fail closed', () => {
  const packet = parseSealedPacket(sealRecovery(sample, mlkemOnly(owner)));
  rejects(() => openSealedPacket(tamperedPacket(packet), owner), /did not decrypt|damaged/);
  for (const change of [
    { withdrawalIndex: '1' }, { batchIndex: '2' }, { rollupId: 'another-rollup' },
    { recipient: 'qor1k44vs60vpjqn6rlgy62d8e6v79lsln9a9eyucy' },
  ]) {
    const header = { ...packet.header, ...change };
    assert.notDeepEqual(packetAad(header), packetAad(packet.header));
    rejects(() => openSealedPacket({ ...packet, header }, owner), /did not decrypt/);
  }
  rejects(() => parseSealedPacket(JSON.stringify({ ...packet, header: { ...packet.header, binding: 'recipient-card' } })), /header/);
  rejects(() => parseSealedPacket(JSON.stringify({ ...packet, header: { ...packet.header, chainId: 'qorechain-vladi' } })), /header/);
});

test('a forged recipient or amount no longer reaches the withdrawal root', () => {
  const root = proofRoot(sample);
  assert.notEqual(proofRoot({ ...sample, recipient: 'qor1k44vs60vpjqn6rlgy62d8e6v79lsln9a9eyucy' }), root);
  assert.notEqual(proofRoot({ ...sample, amount: '1000000000' }), root);
});

test('seal key files round-trip and reject malformed input', () => {
  const seed = Uint8Array.from({ length: 32 }, (_, i) => i);
  const { address, keys } = parseSealKeyFile(sealKeyFile({ address: sample.recipient, seed }));
  assert.equal(address, sample.recipient);
  const packet = parseSealedPacket(sealRecovery(sample, mlkemOnly(keys)));
  assert.deepEqual(openSealedPacket(packet, keys), sample);
  rejects(() => parseSealKeyFile('{"format":"exit-kit-seal-key","version":1,"chainId":"qorechain-diana","address":"x","seed":"00"}'), /recognize/);
});

const mnemonic = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const classicalKey = deriveClassicalKey({ mnemonic });
const address = addressFromPublicKey(classicalKey.publicKey, 'secp256k1').bech32;
const pqKey = deriveCanonicalPqKey({ mnemonic, address });
const sealKeys = parseSealKeyFile(sealKeyFile({ address, seed: sealSeedFromMnemonic({ mnemonic }) })).keys;

function dianaStub({ kem = sealKeys.mlkemPublicKey, pq = pqKey.publicKey } = {}) {
  const b64 = bytes => Buffer.from(bytes).toString('base64');
  return async url => {
    const path = new URL(url).pathname;
    if (path === '/qorechain/pqc/v1/kem/' + address) {
      return Response.json(kem ? { found: true, key: { address, algorithm_id: 2, public_key: b64(kem), registered_height: '1' } }
        : { found: false });
    }
    if (path === '/qorechain/pqc/v1/account/' + address) {
      return pq ? Response.json({ found: true, account: { public_key: b64(pq), algorithm_id: 1, key_type: 'hybrid', possession_proven: true } })
        : Response.json({ found: false }, { status: 404 });
    }
    return Response.json({}, { status: 404 });
  };
}

test('ML-DSA-87 binding: a valid recipient card selects hybrid mode; a card for another key is refused', async () => {
  const card = signRecipientCard({ chainId: CHAIN_ID, address, keys: sealKeys, classicalKey, pqKey });
  const bound = await resolveBoundRecipient({ rest: 'https://diana.test', fetch: dianaStub(), address, card });
  assert.equal(bound.binding, 'recipient-card');
  assert.ok(bound.recipient.x25519PublicKey);
  const otherCard = signRecipientCard({ chainId: CHAIN_ID, address, keys: attacker, classicalKey, pqKey });
  await assert.rejects(resolveBoundRecipient({ rest: 'https://diana.test', fetch: dianaStub(), address, card: otherCard }),
    error => error instanceof RecoveryError && /card does not verify/.test(error.message));
  const forgedPq = deriveCanonicalPqKey({ mnemonic, address: 'qor1k44vs60vpjqn6rlgy62d8e6v79lsln9a9eyucy' });
  await assert.rejects(resolveBoundRecipient({ rest: 'https://diana.test', fetch: dianaStub({ pq: forgedPq.publicKey }), address, card }),
    error => error instanceof RecoveryError && /card does not verify/.test(error.message));
});

test('sealing is refused without a registered ML-KEM key or ML-DSA-87 identity', async () => {
  const bound = await resolveBoundRecipient({ rest: 'https://diana.test', fetch: dianaStub(), address });
  assert.equal(bound.binding, 'kem-registry');
  assert.equal(bound.recipient.x25519PublicKey, undefined);
  await assert.rejects(resolveBoundRecipient({ rest: 'https://diana.test', fetch: dianaStub({ kem: null }), address }),
    error => error instanceof RecoveryError && /ML-KEM-1024 key/.test(error.message));
  await assert.rejects(resolveBoundRecipient({ rest: 'https://diana.test', fetch: dianaStub({ pq: null }), address }),
    error => error instanceof RecoveryError && /ML-DSA-87/.test(error.message));
  assert.equal(await keyMatchesChain({ rest: 'https://diana.test', fetch: dianaStub(), address, keys: sealKeys }), true);
  assert.equal(await keyMatchesChain({ rest: 'https://diana.test', fetch: dianaStub(), address, keys: attacker }), false);
});

test('Diana proxy serves the KEM registry for canonical addresses only', () => {
  assert.ok(allowedChainPath('/qorechain/pqc/v1/kem/' + sample.recipient));
  assert.equal(allowedChainPath('/qorechain/pqc/v1/kem/0xabc'), null);
  assert.equal(allowedChainPath('/qorechain/pqc/v1/kem/' + sample.recipient + '?x=1'), null);
});
