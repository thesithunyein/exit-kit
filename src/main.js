import './style.css';
import './hero-motion.js';
import { CHAIN_ID, FILE_LIMIT, RecoveryError, SEALED_LIMIT, formatAmount } from './recovery-common.js';

const rest = new URL('/api/diana', location.origin).href;
const $ = id => document.getElementById(id);
const explorer = 'https://explore.qore.network/tx/';
const knownRoutes = ['recover', 'withdrawals', 'operator', 'guide'];
const routeTargets = new Map([
  ['privacy', ['guide', 'privacy-heading']],
  ['find-withdrawal', ['withdrawals', 'payout-heading']],
  ['recovery-details', ['recover', 'result-heading']],
  ['open-recovery-file', ['recover', 'file-heading']],
  ['create-recovery-file', ['withdrawals', 'export-heading']],
  ['guide-save', ['guide', 'guide-save']],
  ['guide-verify', ['guide', 'guide-verify']],
  ['guide-claim', ['guide', 'guide-claim']],
  ['guide-troubleshoot', ['guide', 'guide-troubleshoot']],
  ['guide-sealed', ['guide', 'guide-sealed']],
  ['guide-words', ['guide', 'guide-words']],
  ['seal-packet', ['withdrawals', 'seal-heading']],
  ['lab', ['recover', 'lab-heading']],
]);
let currentFile = null;
let currentSealed = null;
let currentSource = null;
let currentStatus = null;
let requestId = 0;
let claimInProgress = false;
let recoveryModule;
let sealModule;

function loadRecovery() {
  recoveryModule ??= import('./recovery.js').then(module => ({
    ...module, client: module.chainClient(rest),
  })).catch(error => {
    recoveryModule = undefined;
    throw error;
  });
  return recoveryModule;
}

function loadSeal() {
  sealModule ??= Promise.all([loadRecovery(), import('./sealed-packet.js')]).then(([recovery, module]) => ({
    ...module, recovery, fetch: recovery.chainFetch,
  })).catch(error => {
    sealModule = undefined;
    throw error;
  });
  return sealModule;
}

function route({ moveFocus = false } = {}) {
  const requested = location.hash.slice(1);
  const target = routeTargets.get(requested);
  const [active, heading] = target ??
    (knownRoutes.includes(requested) ? [requested, requested + '-heading'] : ['recover', 'recover-heading']);
  for (const id of knownRoutes) $(id).hidden = id !== active;
  for (const link of document.querySelectorAll('[data-nav]')) {
    if (link.hash === '#' + active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  for (const link of document.querySelectorAll('[data-guide-link]')) {
    if (link.hash === location.hash) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
  if (requested === 'create-recovery-file') $('proof-tools').open = true;
  if (requested === 'seal-packet') $('seal-tools').open = true;
  if (target) {
    $(heading).focus();
  } else if (moveFocus) {
    window.scrollTo(0, 0);
    $(heading).focus({ preventScroll: true });
  }
}

function node(tag, content, className) {
  const element = document.createElement(tag);
  if (content) element.textContent = content;
  if (className) element.className = className;
  return element;
}

function feedback(id, message, tone = 'neutral') {
  const element = $(id);
  element.textContent = message;
  element.dataset.tone = tone;
  element.hidden = !message;
}

function messageFor(error) {
  return error instanceof RecoveryError ? error.message : 'We couldn’t reach QoreChain. Check your internet and try again.';
}

function detailList(rows) {
  const list = node('dl', '', 'details');
  for (const [label, value] of rows) {
    const entry = node('div');
    const description = node('dd');
    if (value instanceof HTMLElement) description.append(value);
    else description.textContent = value;
    entry.append(node('dt', label), description);
    list.append(entry);
  }
  return list;
}

function controls(title, callback, primary = false) {
  const button = node('button', title, 'button ' + (primary ? 'primary' : 'secondary'));
  button.type = 'button';
  button.addEventListener('click', callback);
  return button;
}

function txLink(txHash) {
  const link = node('a', 'View payout on Diana', 'payout-link');
  link.href = explorer + txHash;
  link.target = '_blank';
  link.rel = 'noreferrer';
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const icon = document.createElementNS(svgNamespace, 'svg');
  icon.setAttribute('class', 'icon');
  icon.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS(svgNamespace, 'use');
  shape.setAttribute('href', '/icons/octicons.svg#link-external');
  icon.append(shape);
  link.append(icon);
  return link;
}

const states = {
  checking: 'Checking Diana',
  ready: 'Ready to claim',
  pending: 'Not ready yet',
  paid: 'Already claimed',
  unavailable: 'Unable to verify',
  rejected: 'This file doesn’t check out',
};

const stateDescriptions = {
  checking: 'Checking your withdrawal on QoreChain…',
  ready: 'You can claim this now. Check the address below, then approve in QoreX.',
  pending: 'QoreChain is still confirming this withdrawal. Check again later.',
  paid: 'This money has already been paid out to the address below.',
  unavailable: 'We couldn’t confirm this right now. Try again in a minute.',
  rejected: 'Something in this file is wrong or was changed. Try another copy.',
};

function selectFile(name, state, status) {
  $('dropzone').hidden = true;
  $('file-loaded').hidden = false;
  $('file-loaded').dataset.state = state;
  $('file-name').textContent = name;
  $('file-name').title = name;
  $('file-state').textContent = status;
}

function renderEmpty(title = 'Open a recovery file to begin',
  copy = 'You’ll see the amount, recipient, and whether the withdrawal is ready to claim.') {
  $('result').hidden = true;
  $('result').replaceChildren();
  $('result').removeAttribute('aria-busy');
  $('result-empty').hidden = false;
  $('empty-title').textContent = title;
  $('empty-copy').textContent = copy;
}

function clearFile() {
  if (claimInProgress) return;
  ++requestId;
  currentFile = null;
  currentSealed = null;
  currentSource = null;
  currentStatus = null;
  $('file-loaded').hidden = true;
  $('file-name').textContent = '';
  $('file-state').textContent = '';
  $('file-input').value = '';
  $('dropzone').hidden = false;
  renderEmpty();
  $('result-announcement').textContent = 'Recovery file cleared.';
  feedback('file-feedback', '');
  feedback('recover-feedback', '');
  $('choose-file').focus();
}

function renderFile(status = { state: 'checking' }) {
  if (!currentFile) return;
  currentStatus = status;
  const file = currentFile;
  const view = node('div', '', 'result-body');
  const badge = node('span', states[status.state], 'status');
  badge.dataset.state = status.state;
  let disclosure;
  if (status.receiptVerified) {
    const amountCard = node('div', '', 'amount-card');
    const summary = node('div', '', 'amount-header');
    summary.append(node('span', 'Amount', 'amount-label'), badge);
    amountCard.append(summary, node('p', formatAmount(file.amount), 'amount'),
      node('p', stateDescriptions[status.state], 'state-copy'));
    const recipient = node('div', '', 'recipient-value');
    const copy = controls('Copy address', () => copyRecipient(file.recipient));
    copy.className = 'button text-button';
    copy.setAttribute('aria-label', 'Copy recipient address');
    recipient.append(node('span', file.recipient), copy);
    view.append(amountCard, detailList([['Goes to', recipient]]));
    if (status.txHash) view.append(txLink(status.txHash));
  } else {
    const state = node('div', '', 'result-state');
    state.append(badge, node('p', stateDescriptions[status.state], 'state-copy'));
    if (status.state === 'checking') {
      const skeleton = node('div', '', 'verification-skeleton');
      skeleton.setAttribute('aria-hidden', 'true');
      skeleton.append(node('span'), node('span'), node('span'));
      state.append(skeleton);
    }
    view.append(state);
  }
  if (status.receiptVerified) {
    disclosure = node('details', '', 'verification');
    disclosure.append(node('summary', 'Technical details'));
    const checks = node('ul', '', 'checks');
    const sealedChecks = currentSource?.sealed ? [
      'Packet decrypted on this device with ' + (currentSource.mode === 'hybrid'
        ? 'hybrid ML-KEM-1024 + X25519.' : 'ML-KEM-1024.'),
      'Packet header authenticated; it matches the file inside.',
      currentSource.keyOnChain === true ? 'Your seal key is the ML-KEM-1024 key Diana has registered for the recipient.'
        : currentSource.keyOnChain === false ? 'Warning: your seal key is not the key Diana currently has registered.'
          : 'Registered key check unavailable.',
      currentSource.binding === 'recipient-card' ? 'Sealed to a key bound by an ML-DSA-87 recipient card.'
        : 'Sealed to a key registered by a hybrid ML-DSA-87 signed transaction.',
    ] : [];
    for (const check of [
      ...sealedChecks,
      'Receipt matches the rollup and batch on Diana.',
      'ML-DSA settlement signature verified.',
      'Merkle proof binds the displayed recipient and amount.',
      status.state === 'pending' ? 'Batch is awaiting finality.' : 'Batch is finalized on QoreChain.',
    ]) checks.append(node('li', check));
    const references = [['Rollup', file.rollupId], ['Batch', '#' + file.batchIndex]];
    if (status.txHash) references.push(['L1 transaction', status.txHash]);
    disclosure.append(checks, detailList(references));
  }
  if (status.state !== 'checking') {
    const actions = node('div', '', 'actions');
    if (status.state === 'ready') {
      const claim = controls(claimInProgress ? 'Claim in progress…' : 'Claim with QoreX', claimWithWallet, true);
      claim.id = 'claim-button';
      claim.disabled = claimInProgress;
      actions.append(claim);
      actions.append(controls('Copy command', copyCommand));
    }
    if (status.state === 'paid') actions.append(controls('Download unlocked copy', () => download(file)));
    if (status.receiptVerified && !currentSource?.sealed) {
      actions.append(controls('Make a locked copy', () => sealCurrent()));
    }
    const refresh = controls('Check again', () => refreshClaim({ moveFocus: true }));
    refresh.id = 'refresh-claim';
    refresh.disabled = claimInProgress;
    actions.append(refresh);
    view.append(actions);
  }
  if (disclosure) view.append(disclosure);
  $('result').replaceChildren(view);
  $('result').hidden = false;
  $('result-empty').hidden = true;
  $('result').setAttribute('aria-busy', String(status.state === 'checking'));
  $('result-announcement').textContent = status.receiptVerified
    ? states[status.state] + '. ' + formatAmount(file.amount) + '.'
    : states[status.state] + '.';
}

async function refreshClaim({ moveFocus = false } = {}) {
  if (!currentFile) return;
  const id = ++requestId;
  if (moveFocus) $('result-heading').focus({ preventScroll: true });
  feedback('recover-feedback', '');
  renderFile();
  try {
    const { client, verifyRecovery } = await loadRecovery();
    if (id !== requestId) return;
    const verified = await verifyRecovery(client, rest, currentFile);
    if (id !== requestId) return;
    renderFile(verified);
    if (verified.state === 'unavailable') feedback('recover-feedback', 'This rollup or batch cannot currently pay a withdrawal.', 'error');
  } catch (error) {
    if (id !== requestId) return;
    renderFile({ state: error instanceof RecoveryError ? 'rejected' : 'unavailable' });
    feedback('recover-feedback', messageFor(error), 'error');
  }
}

async function readFile(file) {
  if (!file || claimInProgress) return;
  const id = ++requestId;
  currentFile = null;
  currentSealed = null;
  currentSource = null;
  currentStatus = null;
  renderEmpty('Reading your file', 'Exit Kit is checking it on this device.');
  $('result-announcement').textContent = '';
  const choosing = document.activeElement === $('choose-file');
  selectFile(file.name, 'reading', 'Reading on this device…');
  if (choosing) $('replace-file').focus({ preventScroll: true });
  feedback('recover-feedback', '');
  feedback('file-feedback', '');
  try {
    if (file.size > SEALED_LIMIT) throw new RecoveryError('Choose a file that is 160 KB or smaller.');
    const text = await file.text();
    let sealed = false;
    try { sealed = JSON.parse(text)?.format === 'exit-kit-sealed'; } catch { /* reported by the parser */ }
    if (sealed) {
      const { parseSealedPacket } = await loadSeal();
      const packet = parseSealedPacket(text);
      if (id !== requestId) return;
      currentSealed = packet;
      selectFile(file.name, 'loaded', 'Locked file · unlock it with your key file');
      renderSealedPrompt(packet);
      return;
    }
    if (file.size > FILE_LIMIT) throw new RecoveryError('Choose a recovery file that is 64 KB or smaller.');
    const { parseRecovery } = await loadRecovery();
    const decoded = parseRecovery(text);
    if (id !== requestId) return;
    currentFile = decoded;
    currentSource = { sealed: false };
    selectFile(file.name, 'loaded', 'Opened on this device');
    if ($('replace-file') === document.activeElement) $('result-heading').focus();
    await refreshClaim();
  } catch (error) {
    if (id === requestId) {
      selectFile(file.name, 'error', 'Could not open this file');
      renderEmpty('Withdrawal details unavailable', 'Choose another file to continue.');
      feedback('file-feedback', error instanceof RecoveryError
        ? error.message : 'Exit Kit couldn’t read the file. Try opening it again.', 'error');
    }
  }
}

const modeLabels = { hybrid: 'Quantum-safe (ML-KEM-1024 + X25519)', mlkem: 'Quantum-safe (ML-KEM-1024)' };
const bindingLabels = { 'recipient-card': 'Signed by the owner (ML-DSA-87 card)', 'kem-registry': 'Owner’s registered key (ML-DSA-87 account)' };

function renderSealedPrompt(packet) {
  const view = node('div', '', 'result-body');
  const state = node('div', '', 'result-state');
  const badge = node('span', 'Locked', 'status');
  badge.dataset.state = 'pending';
  state.append(badge, node('p', 'This file is locked. Unlock it with your key file to see the amount and claim it.', 'state-copy'));
  const h = packet.header;
  view.append(state, detailList([
    ['For', h.recipient], ['Protection', modeLabels[h.mode]], ['Lock owner', bindingLabels[h.binding]],
    ['Withdrawal', h.rollupId + ' · batch ' + h.batchIndex + ' · #' + h.withdrawalIndex],
  ]));
  const actions = node('div', '', 'actions');
  const open = controls('Unlock with my key file', () => $('key-input').click(), true);
  open.id = 'open-sealed';
  actions.append(open, controls('No key? Watch a demo', () => {
    location.hash = 'lab';
    $('run-lab').click();
  }));
  view.append(actions);
  $('result').replaceChildren(view);
  $('result').hidden = false;
  $('result-empty').hidden = true;
  $('result').setAttribute('aria-busy', 'false');
  $('result-announcement').textContent = 'Sealed packet loaded. Choose your seal key file to open it.';
}

async function openWithKey(keyFile) {
  if (!keyFile || !currentSealed || claimInProgress) return;
  const id = requestId;
  feedback('recover-feedback', 'Unlocking on this device…');
  try {
    if (keyFile.size > 4096) throw new RecoveryError('This is not an Exit Kit seal key file.');
    const { parseSealKeyFile, openSealedPacket, keyMatchesChain, fetch } = await loadSeal();
    const { address, keys } = parseSealKeyFile(await keyFile.text());
    if (address !== currentSealed.header.recipient) {
      throw new RecoveryError('This key file belongs to a different account (' + address + '). Choose the key for the address shown.');
    }
    const file = openSealedPacket(currentSealed, keys);
    if (id !== requestId) return;
    let keyOnChain = null;
    try { keyOnChain = await keyMatchesChain({ rest, fetch, address, keys }); } catch { /* shown as unavailable */ }
    if (id !== requestId) return;
    currentFile = file;
    currentSource = { sealed: true, mode: currentSealed.header.mode, binding: currentSealed.header.binding, keyOnChain };
    selectFile($('file-name').textContent, 'loaded', 'Unlocked on this device');
    feedback('recover-feedback', '');
    await refreshClaim();
  } catch (error) {
    if (id !== requestId) return;
    feedback('recover-feedback', error instanceof RecoveryError ? error.message : 'Exit Kit could not open the packet.', 'error');
  }
}

async function sealWith(recovery, cardText) {
  const { recovery: tools, resolveBoundRecipient, parseRecipientCard, sealRecovery, fetch } = await loadSeal();
  const file = tools.parseRecovery(typeof recovery === 'string' ? recovery : JSON.stringify(recovery));
  const status = await tools.verifyRecovery(tools.client, rest, file);
  if (!['ready', 'pending', 'paid'].includes(status.state)) {
    throw new RecoveryError('Exit Kit seals only files whose proof and receipt verify on Diana.');
  }
  const card = cardText ? parseRecipientCard(cardText) : undefined;
  const bound = await resolveBoundRecipient({ rest, fetch, address: file.recipient, card });
  const packet = sealRecovery(file, bound.recipient);
  const name = [file.rollupId, file.batchIndex, file.withdrawalIndex].join('-') + '.sealed';
  saveText(packet, name, 'application/json');
  return { bound, name };
}

function bindingRows({ bound, name }) {
  return detailList([
    ['Saved as', name], ['For', bound.address],
    ['Protection', bound.binding === 'recipient-card' ? modeLabels.hybrid : modeLabels.mlkem],
    ['Lock owner', bindingLabels[bound.binding]],
    ['Owner’s signing key', 'ML-DSA-87 ' + bound.pqKeyType + (bound.possessionProven ? ', ownership proven' : '')],
  ]);
}

async function sealCurrent() {
  if (!currentFile) return;
  feedback('recover-feedback', 'Checking the owner’s lock on QoreChain…');
  try {
    const result = await sealWith(currentFile);
    feedback('recover-feedback', 'Locked copy saved as ' + result.name + '. Only the owner’s key file opens it.', 'good');
  } catch (error) { feedback('recover-feedback', messageFor(error), 'error'); }
}

async function copyRecipient(address) {
  try {
    await navigator.clipboard.writeText(address);
    feedback('recover-feedback', 'Recipient address copied.', 'good');
  } catch {
    feedback('recover-feedback', 'Clipboard access is unavailable. You can select and copy the address above.', 'error');
  }
}

async function copyCommand() {
  const f = currentFile;
  const parts = ['qorechaind tx rdk execute-withdrawal', f.rollupId, f.batchIndex,
    f.withdrawalIndex, f.recipient, f.denom, f.amount];
  if (f.proof.length) parts.push('--proof', f.proof.join(','));
  parts.push('--node https://rpc-testnet.qore.host', '--chain-id qorechain-diana', '--from YOUR_TESTNET_KEY',
    '--generate-only');
  try {
    await navigator.clipboard.writeText(parts.join(' '));
    feedback('recover-feedback', 'Unsigned transaction command copied. See the guide for hybrid signing.', 'good');
  } catch {
    feedback('recover-feedback', 'Clipboard access is unavailable. Use the withdrawal command in the guide.', 'error');
  }
}

async function claimWithWallet(event) {
  if (claimInProgress) return;
  const wallet = window.qorex?.native;
  if (!wallet?.enable || !wallet?.signAndBroadcast) {
    feedback('recover-feedback', 'Open Exit Kit in QoreX or use Copy command to submit with your own signer.', 'error');
    return;
  }
  const file = currentFile;
  if (!file || currentStatus?.state !== 'ready') return;
  const id = requestId;
  const button = event.currentTarget;
  claimInProgress = true;
  button.disabled = true;
  button.textContent = 'Claim in progress…';
  $('replace-file').disabled = true;
  $('clear-file').disabled = true;
  $('refresh-claim').disabled = true;
  feedback('recover-feedback', 'Checking the claim before asking QoreX to sign.');
  try {
    const { client, verifyRecovery, walletWithdrawalMessage } = await loadRecovery();
    const status = await verifyRecovery(client, rest, file);
    if (id !== requestId) return;
    if (status.state !== 'ready') { renderFile(status); feedback('recover-feedback', ''); return; }
    await wallet.enable(CHAIN_ID);
    const account = await wallet.getKey(CHAIN_ID);
    if (id !== requestId) return;
    const message = walletWithdrawalMessage(file, account.bech32Address);
    feedback('recover-feedback', 'Review the withdrawal and fee in QoreX.');
    const result = await wallet.signAndBroadcast({ chainId: CHAIN_ID,
      messages: [message], gasLimit: 400000 });
    if (id !== requestId) return;
    if (Number(result.code) !== 0) throw new Error('Chain rejected the transaction.');
    await refreshClaim();
    if (currentStatus?.state !== 'paid') {
      feedback('recover-feedback', 'QoreX returned a transaction. Check again after Diana indexes the payout.');
    }
  } catch (error) {
    if (id !== requestId) return;
    const reason = String(error?.message || '');
    if (error?.code === 4001) feedback('recover-feedback', 'Signing was canceled. You can try again.', 'error');
    else if (/cannot show|unknown message|unsupported|not supported/i.test(reason)) {
      feedback('recover-feedback', 'This QoreX version cannot display the withdrawal. Use Copy command to submit independently.', 'error');
    } else {
      feedback('recover-feedback', 'QoreX could not confirm the claim. Check your testnet connection and fee balance, then check the withdrawal again.', 'error');
    }
  } finally {
    claimInProgress = false;
    $('replace-file').disabled = false;
    $('clear-file').disabled = false;
    if ($('claim-button')) {
      $('claim-button').disabled = false;
      $('claim-button').textContent = 'Claim with QoreX';
    }
    if ($('refresh-claim')) $('refresh-claim').disabled = false;
  }
}

function saveText(text, name, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = node('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function download(file) {
  saveText(JSON.stringify(file, null, 2) + '\n',
    [file.rollupId, file.batchIndex, file.withdrawalIndex].join('-') + '.recovery.json', 'application/json');
}

function formValues(form) {
  return Object.fromEntries(new FormData(form));
}

$('batch-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const fields = formValues(form);
  const button = form.querySelector('button');
  button.disabled = true;
  $('batch-result').hidden = true;
  feedback('batch-feedback', 'Reading the rollup and batch from Diana.');
  try {
    const { client, readBatch } = await loadRecovery();
    const { rollup, batch } = await readBatch(client, fields.rollupId.trim(), fields.batchIndex.trim());
    $('batch-result').replaceChildren(detailList([
      ['Rollup', rollup.rollupId], ['Settlement', batch.status], ['Batch', '#' + batch.batchIndex],
      ['Execution', rollup.executionVm || 'Not reported'], ['Withdrawal root', batch.withdrawalsRoot || 'None'],
    ]));
    $('batch-result').hidden = false;
    const exportForm = $('export-form');
    exportForm.elements.rollupId.value = rollup.rollupId;
    exportForm.elements.batchIndex.value = batch.batchIndex;
    $('batch-result').append(controls('Use this batch to create a file', () => {
      $('proof-tools').open = true;
      exportForm.elements.withdrawalIndex.focus();
    }));
    feedback('batch-feedback', '');
  } catch (error) { feedback('batch-feedback', messageFor(error), 'error'); }
  finally { button.disabled = false; }
});

$('export-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button');
  const fields = Object.fromEntries(Object.entries(formValues(form)).map(([key, value]) => [key, value.trim()]));
  fields.proof = fields.proof.split(/[\s,]+/).filter(Boolean);
  button.disabled = true;
  feedback('export-feedback', 'Checking the signed receipt and withdrawal proof.');
  try {
    const { client, exportRecovery } = await loadRecovery();
    download(await exportRecovery(client, rest, fields));
    feedback('export-feedback', 'Recovery file saved. Keep a copy somewhere you can access later.', 'good');
  } catch (error) { feedback('export-feedback', messageFor(error), 'error'); }
  finally { button.disabled = false; }
});

$('payout-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (claimInProgress) {
    feedback('payout-feedback', 'Finish or cancel the open QoreX request before changing withdrawals.');
    return;
  }
  const form = event.currentTarget;
  const button = form.querySelector('button');
  const id = requestId;
  button.disabled = true;
  feedback('payout-feedback', 'Checking the payout and signed settlement receipt.');
  try {
    const { client, recoveryFromPayout } = await loadRecovery();
    const { file, status } = await recoveryFromPayout(client, rest, formValues(form).hash.trim());
    if (id !== requestId || claimInProgress) return;
    ++requestId;
    currentFile = file;
    currentSealed = null;
    currentSource = { sealed: false };
    selectFile('Recovered from Diana transaction', 'loaded', 'Rebuilt from the confirmed payout');
    renderFile(status);
    feedback('file-feedback', '');
    feedback('recover-feedback', '');
    feedback('payout-feedback', '');
    location.hash = 'recovery-details';
  } catch (error) {
    if (id === requestId) feedback('payout-feedback', messageFor(error), 'error');
  } finally {
    button.disabled = false;
  }
});

$('operator-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button');
  button.disabled = true;
  $('operator-result').hidden = true;
  $('operator-empty').hidden = true;
  feedback('operator-feedback', 'Reading the rollup’s latest state from Diana.');
  try {
    const { client, readOperator } = await loadRecovery();
    const status = await readOperator(client, formValues(form).operatorRollupId.trim());
    const facts = [
      ['Rollup', status.rollup.rollupId], ['Status', status.rollup.status],
      ['Execution', status.rollup.executionVm || 'Not reported'],
      ['Latest batch', status.batch ? '#' + status.batch.batchIndex : 'No batch yet'],
    ];
    if (status.inbox) facts.push(['Inbox sequence', String(status.inbox.headSequence)],
      ['Consumed through', String(status.inbox.consumedSequence)]);
    if (status.batch) facts.push(['Settlement', status.batch.status],
      ['Signed receipt', status.receiptVerified ? 'Verified' : 'Could not verify']);
    $('operator-result').replaceChildren(detailList(facts));
    $('operator-result').hidden = false;
    feedback('operator-feedback', '');
  } catch (error) { feedback('operator-feedback', messageFor(error), 'error'); }
  finally { button.disabled = false; }
});

$('seal-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button');
  const [recovery] = form.elements.recovery.files;
  const [card] = form.elements.card.files;
  button.disabled = true;
  $('seal-result').hidden = true;
  feedback('seal-feedback', 'Checking the withdrawal and the owner’s lock on QoreChain…');
  try {
    if (!recovery || recovery.size > FILE_LIMIT) throw new RecoveryError('Choose a recovery file that is 64 KB or smaller.');
    if (card && card.size > 16 * 1024) throw new RecoveryError('Choose a recipient card smaller than 16 KB.');
    const result = await sealWith(await recovery.text(), card ? await card.text() : undefined);
    $('seal-result').replaceChildren(bindingRows(result));
    $('seal-result').hidden = false;
    feedback('seal-feedback', 'Locked on this device. Send the file to its owner or keep it anywhere; only their key file opens it.', 'good');
  } catch (error) { feedback('seal-feedback', messageFor(error), 'error'); }
  finally { button.disabled = false; }
});

function labRow(title, outcome, detail) {
  const item = node('li', '', 'lab-row');
  item.dataset.outcome = outcome;
  const badge = node('span', outcome === 'pass' ? 'Unlocked' : outcome === 'blocked' ? 'Blocked' : 'Error', 'status');
  badge.dataset.state = outcome === 'pass' ? 'paid' : outcome === 'blocked' ? 'ready' : 'unavailable';
  const copy = node('div', '', 'lab-copy');
  copy.append(node('strong', title), node('span', detail));
  item.append(badge, copy);
  return item;
}

async function expectRejected(attempt) {
  try { await attempt(); return ['error', 'The attack was not detected.']; }
  catch (error) { return error instanceof RecoveryError ? ['blocked', error.message] : ['error', messageFor(error)]; }
}

$('run-lab').addEventListener('click', async event => {
  const button = event.currentTarget;
  const list = $('lab-results');
  button.disabled = true;
  list.replaceChildren();
  list.hidden = false;
  $('lab-score').hidden = true;
  feedback('lab-feedback', 'Sealing the sample and running attacks on this device.');
  try {
    const [{ generateSealKeys }, seal] = await Promise.all([import('@qorechain/qoreseal'), loadSeal()]);
    const { recovery: tools, sealRecovery, parseSealedPacket, openSealedPacket, tamperedPacket } = seal;
    const response = await fetch('/samples/exit-kit-diana-batch1.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('Sample unavailable');
    const sample = tools.parseRecovery(await response.text());
    const owner = generateSealKeys();
    const attacker = generateSealKeys();
    // A throwaway key stands in for the recipient's registered key, so this demo uses ML-KEM-1024 only.
    const packet = parseSealedPacket(sealRecovery(sample, { mlkemPublicKey: owner.mlkemPublicKey }));
    const opened = openSealedPacket(packet, owner);
    list.append(labRow('The owner unlocks it', 'pass',
      'Unlocked ' + formatAmount(opened.amount) + ' for ' + opened.recipient.slice(0, 12) +
      '… on this device (ML-KEM-1024).'));
    const attacks = [
      ['A thief tries their own key', () => openSealedPacket(packet, attacker)],
      ['Someone corrupts the file', () => openSealedPacket(tamperedPacket(packet), owner)],
      ['Someone relabels it as another withdrawal', () => openSealedPacket(
        { ...packet, header: { ...packet.header, withdrawalIndex: String(BigInt(packet.header.withdrawalIndex) + 1n) } }, owner)],
      ['A thief changes who gets paid', () => {
        const forged = { ...opened, recipient: 'qor1k44vs60vpjqn6rlgy62d8e6v79lsln9a9eyucy' };
        if (tools.proofRoot(forged) !== tools.proofRoot(opened)) {
          throw new RecoveryError('Blocked: the proof no longer matches what QoreChain recorded.');
        }
      }],
      ['Someone inflates the amount', () => {
        const forged = { ...opened, amount: String(BigInt(opened.amount) * 1000n) };
        if (tools.proofRoot(forged) !== tools.proofRoot(opened)) {
          throw new RecoveryError('Blocked: the proof no longer matches what QoreChain recorded.');
        }
      }],
    ];
    for (const [title, attempt] of attacks) {
      const [outcome, detail] = await expectRejected(attempt);
      list.append(labRow(title, outcome, detail));
    }
    try {
      const status = await tools.verifyRecovery(tools.client, rest, opened);
      list.append(status.state === 'paid'
        ? labRow('Someone tries to claim it twice', 'blocked', 'Already paid on QoreChain, so it can’t be paid again.')
        : labRow('Someone tries to claim it twice', 'error', 'Diana reported “' + status.state + '” for the sample.'));
    } catch (error) {
      list.append(labRow('Someone tries to claim it twice', 'error', messageFor(error)));
    }
    const rows = [...list.querySelectorAll('.lab-row')];
    const attackRows = rows.slice(1);
    const blocked = attackRows.filter(row => row.dataset.outcome === 'blocked').length;
    $('lab-score').textContent = blocked + ' of ' + attackRows.length + ' attacks blocked' +
      (rows[0]?.dataset.outcome === 'pass' ? ' · owner unlocked it ✓' : '');
    $('lab-score').dataset.tone = blocked === attackRows.length ? 'good' : 'error';
    $('lab-score').hidden = false;
    feedback('lab-feedback', 'The throwaway keys existed only in this tab.', 'good');
  } catch (error) {
    feedback('lab-feedback', messageFor(error), 'error');
  } finally { button.disabled = false; }
});

function walletState(label, tone, detail) {
  const button = $('connect-wallet');
  $('wallet-label').textContent = label;
  button.dataset.tone = tone;
  button.title = detail;
  $('wallet-status').textContent = detail;
}

function shortAddress(address) {
  return address.slice(0, 7) + '…' + address.slice(-4);
}

$('connect-wallet').addEventListener('click', async event => {
  const button = event.currentTarget;
  const wallet = window.qorex?.native;
  if (!wallet?.enable || !wallet?.getKey) {
    walletState('QoreX', 'error', 'QoreX was not found in this browser. Install the QoreX extension, then reload.');
    return;
  }
  button.disabled = true;
  walletState('Connecting…', 'neutral', 'Approve the connection in QoreX.');
  let address;
  try {
    await wallet.enable(CHAIN_ID);
    ({ bech32Address: address } = await wallet.getKey(CHAIN_ID));
  } catch (error) {
    console.warn('QoreX connection failed', error);
    const rejected = error?.code === 4001 || /reject|denied|cancel/i.test(String(error?.message));
    walletState('Retry QoreX', 'error', rejected ? 'The connection was rejected in QoreX.'
      : 'QoreX could not connect to Diana (' + (error?.message || 'unknown error') + '). Unlock QoreX, select Diana testnet, then retry.');
    button.disabled = false;
    return;
  }
  walletState(shortAddress(address), 'neutral', 'Checking the ML-KEM-1024 and ML-DSA-87 keys Diana has registered for ' + address + '.');
  try {
    const { resolveBoundRecipient, fetch } = await loadSeal();
    await resolveBoundRecipient({ rest, fetch, address });
    walletState('✓ ' + shortAddress(address), 'good', address + ': ML-KEM-1024 key registered and bound to an ML-DSA-87 key on Diana.');
  } catch (error) {
    walletState(shortAddress(address), 'error', error instanceof RecoveryError
      ? address + ': ' + error.message : 'Diana could not be reached to check your keys.');
  } finally { button.disabled = false; }
});

$('hero-open').addEventListener('click', () => $('file-input').click());
$('hero-demo').addEventListener('click', () => {
  location.hash = 'lab';
  $('run-lab').click();
});
$('hero-sample').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const response = await fetch('/samples/exit-kit-diana-1-0.sealed', { cache: 'no-store' });
    if (!response.ok) throw new Error('Sample unavailable');
    await readFile(new File([await response.text()], 'exit-kit-diana-1-0.sealed', { type: 'application/json' }));
    $('file-heading').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch {
    feedback('file-feedback', 'The sample packet could not be loaded. Try again.', 'error');
  } finally { button.disabled = false; }
});
$('key-input').addEventListener('change', event => {
  void openWithKey(event.target.files[0]);
  event.target.value = '';
});
$('skip-link').addEventListener('click', event => {
  event.preventDefault();
  ($('recover').hidden ? $('content') : $('file-heading')).focus();
});
$('clear-file').addEventListener('click', clearFile);
for (const id of ['choose-file', 'replace-file']) $(id).addEventListener('click', () => $('file-input').click());
$('file-input').addEventListener('change', event => {
  void readFile(event.target.files[0]);
  event.target.value = '';
});
for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
  $('file-panel').addEventListener(type, event => {
    if (type !== 'dragleave' && !Array.from(event.dataTransfer?.types ?? []).includes('Files')) return;
    event.preventDefault();
    if (type === 'dragleave' && $('file-panel').contains(event.relatedTarget)) return;
    $('file-panel').classList.toggle('over', !claimInProgress && (type === 'dragenter' || type === 'dragover'));
    if (type === 'drop') void readFile(event.dataTransfer.files[0]);
  });
}
window.addEventListener('hashchange', () => route({ moveFocus: true }));
route();
const params = new URLSearchParams({ path: '/qorechain/rdk/v1/params' });
fetch('/api/chain?' + params, { signal: AbortSignal.timeout(12_000), cache: 'no-store' }).then(response => {
  if (!response.ok) throw new Error('Network unavailable');
  $('network-dot').classList.add('live');
  $('network-dot').parentElement.dataset.connection = 'online';
  $('network-dot').parentElement.title = 'Diana is reachable';
  $('network-status').textContent = 'Network reachable';
}).catch(() => {
  $('network-dot').parentElement.dataset.connection = 'offline';
  $('network-dot').parentElement.title = 'Diana could not be reached';
  $('network-status').textContent = 'Network unavailable';
});
