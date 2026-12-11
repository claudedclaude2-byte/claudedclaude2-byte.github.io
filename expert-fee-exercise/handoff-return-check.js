(() => {
  'use strict';

  const tool = document.getElementById('return-tool');
  const format = window.ReviewHandoffFormat;
  const responseFormat = window.ReviewHandoffResponseFormat;
  const returnFormat = window.ReviewHandoffReturnFormat;
  if (!tool || !format || !responseFormat || !returnFormat ||
      !format.parseRecord || !responseFormat.parseResponse || !returnFormat.assessReturnCheck) return;

  tool.hidden = false;

  const status = document.getElementById('return-status');
  const basisStatus = document.getElementById('return-basis-status');
  const assessmentContainer = document.getElementById('return-assessment');
  const generateButton = document.getElementById('generate-return-receipt');
  const receiptSection = document.getElementById('receipt-section');
  const receiptHeading = document.getElementById('receipt-heading');
  const receiptText = document.getElementById('return-receipt-text');
  const receiptPrintView = document.getElementById('return-print-view');
  const downloadButton = document.getElementById('download-return-receipt');
  const copyButton = document.getElementById('copy-return-receipt');
  const printButton = document.getElementById('print-return-receipt');
  const editButton = document.getElementById('edit-return-inputs');
  const resetButton = document.getElementById('reset-return-check');

  function cryptoSubtleAvailable() {
    return typeof window.crypto !== 'undefined' && window.crypto !== null &&
      typeof window.crypto.subtle !== 'undefined' && window.crypto.subtle !== null &&
      typeof window.crypto.subtle.digest === 'function';
  }

  function initialDigestState() {
    return cryptoSubtleAvailable()
      ? { state: 'not-calculated', digest: null }
      : { state: 'unavailable', digest: null };
  }

  function getEl(id) {
    return document.getElementById(id);
  }

  function makeSlot(prefix, kind, cap, label, clearId) {
    return {
      kind,
      cap,
      label,
      input: getEl(prefix + '-file'),
      statusEl: getEl(prefix + '-status'),
      summaryEl: getEl(prefix + '-summary'),
      clearButton: getEl(clearId),
      fingerprintEl: kind === 'handoff' ? getEl(prefix + '-fingerprint-label') : null,
      fingerprintButton: kind === 'handoff' ? getEl('calculate-' + prefix + '-fingerprint') : null,
      token: 0,
      record: null,
      state: 'empty',
      bytes: null,
      newDigest: initialDigestState(),
      fingerprintOperation: 0
    };
  }

  const responseSlot = makeSlot('saved-response', 'response', responseFormat.MAX_BYTES, 'Saved response', 'clear-response-slot');
  const primarySlot = {
    kind: 'handoff',
    cap: format.MAX_BYTES,
    label: 'Original primary handoff',
    input: getEl('primary-original-file'),
    statusEl: getEl('primary-original-status'),
    summaryEl: getEl('primary-original-summary'),
    clearButton: getEl('clear-primary-slot'),
    fingerprintEl: getEl('primary-fingerprint-label'),
    fingerprintButton: getEl('calculate-primary-fingerprint'),
    token: 0,
    record: null,
    state: 'empty',
    bytes: null,
    newDigest: initialDigestState(),
    fingerprintOperation: 0
  };
  const comparisonSlot = {
    kind: 'handoff',
    cap: format.MAX_BYTES,
    label: 'Original comparison handoff',
    input: getEl('comparison-original-file'),
    statusEl: getEl('comparison-original-status'),
    summaryEl: getEl('comparison-original-summary'),
    clearButton: getEl('clear-comparison-slot'),
    fingerprintEl: getEl('comparison-fingerprint-label'),
    fingerprintButton: getEl('calculate-comparison-fingerprint'),
    token: 0,
    record: null,
    state: 'empty',
    bytes: null,
    newDigest: initialDigestState(),
    fingerprintOperation: 0
  };

  let assessmentVersion = 0;
  let receiptGeneration = 0;
  let copyOperation = 0;
  let currentReceiptText = '';
  let currentReceiptGeneration = -1;
  let currentReceiptAssessmentVersion = -1;
  let lastAssessment = null;
  const pendingDownloadUrls = new Set();

  function revokePendingDownloads() {
    pendingDownloadUrls.forEach((url) => {
      URL.revokeObjectURL(url);
    });
    pendingDownloadUrls.clear();
  }

  window.addEventListener('pagehide', revokePendingDownloads);
  window.addEventListener('afterprint', () => {
    delete document.body.dataset.printTarget;
  });

  function setSlotStatus(slot, text) {
    slot.statusEl.textContent = text;
  }

  function updateSummaries() {
    responseSlot.summaryEl.textContent = responseSlot.state === 'valid'
      ? 'Saved practice response — schema version 1, ' + responseSlot.record.entries.length +
        (responseSlot.record.entries.length === 1 ? ' entry.' : ' entries.')
      : responseSlot.state === 'pending'
        ? 'Saved practice response — reading…'
        : 'No saved response loaded.';
    primarySlot.summaryEl.textContent = primarySlot.state === 'valid'
      ? 'Original primary handoff — schema version 1, 10 validated fields.'
      : primarySlot.state === 'pending'
        ? 'Original primary handoff — reading…'
        : 'No original primary handoff loaded.';
    comparisonSlot.summaryEl.textContent = comparisonSlot.state === 'valid'
      ? 'Original comparison handoff — schema version 1, 10 validated fields.'
      : comparisonSlot.state === 'pending'
        ? 'Original comparison handoff — reading…'
        : 'No original comparison handoff loaded.';
  }

  function updateFingerprintLabel(slot) {
    if (!slot.fingerprintEl) return;
    slot.fingerprintButton.disabled = slot.state !== 'valid';
    if (slot.newDigest.state === 'calculated') {
      slot.fingerprintEl.textContent = 'Fingerprint: SHA-256 ' + slot.newDigest.digest + ' (exact selected file bytes)';
    } else if (slot.newDigest.state === 'unavailable') {
      slot.fingerprintEl.textContent = 'Fingerprint: unavailable in this browser context.';
    } else if (slot.newDigest.state === 'failed') {
      slot.fingerprintEl.textContent = 'Fingerprint: calculation failed. The record remains usable.';
    } else if (slot.newDigest.state === 'pending') {
      slot.fingerprintEl.textContent = 'Fingerprint: pending…';
    } else {
      slot.fingerprintEl.textContent = 'Fingerprint: Not calculated.';
    }
  }

  function updateClearButtons() {
    [responseSlot, primarySlot, comparisonSlot].forEach((slot) => {
      const hasSelection = slot.state !== 'empty' ||
        (slot.input.files && slot.input.files.length > 0);
      slot.clearButton.disabled = !hasSelection;
    });
  }

  function invalidateReceipt() {
    receiptGeneration += 1;
    copyOperation += 1;
    currentReceiptText = '';
    currentReceiptGeneration = -1;
    currentReceiptAssessmentVersion = -1;
    receiptText.value = '';
    receiptPrintView.textContent = '';
    receiptSection.hidden = true;
    downloadButton.disabled = true;
    copyButton.disabled = true;
    printButton.disabled = true;
    editButton.disabled = true;
    if (document.body.dataset.printTarget === 'return') delete document.body.dataset.printTarget;
  }

  function makeTextBlock(label, value) {
    const block = document.createElement('div');
    const valueLabel = document.createElement('p');
    valueLabel.className = 'value-label';
    valueLabel.textContent = label;
    const valueText = document.createElement('p');
    valueText.className = 'value';
    valueText.textContent = value;
    block.appendChild(valueLabel);
    block.appendChild(valueText);
    return block;
  }

  function appendAssessmentBlock(title, text) {
    const block = document.createElement('div');
    block.className = 'assessment-block';
    const heading = document.createElement('h3');
    heading.textContent = title;
    const body = document.createElement('p');
    body.className = 'value';
    body.textContent = text;
    block.appendChild(heading);
    block.appendChild(body);
    assessmentContainer.appendChild(block);
    return block;
  }

  function appendDiffering(block, differing) {
    differing.forEach((item) => {
      const heading = document.createElement('h3');
      heading.textContent = item.label;
      block.appendChild(heading);
      const grid = document.createElement('div');
      grid.className = 'compare-grid';
      grid.appendChild(makeTextBlock('Recorded', item.recordedValue));
      grid.appendChild(makeTextBlock('Selected original', item.selectedValue));
      block.appendChild(grid);
    });
  }

  function slotStateForAssessment(slot) {
    if (slot.state === 'valid') return 'valid';
    if (slot.state === 'pending') return 'pending';
    if (slot.state === 'empty') return 'missing';
    return 'invalid';
  }

  function fingerprintAssessmentText(assessmentValue) {
    if (assessmentValue.state === 'calculated') return 'calculated — sha256:' + assessmentValue.digest;
    if (assessmentValue.state === 'unavailable') return 'unavailable in this browser context';
    if (assessmentValue.state === 'failed') return 'calculation failed';
    if (assessmentValue.state === 'pending') return 'pending';
    return 'not calculated';
  }

  function fieldLabelList(keys) {
    if (keys === null) return 'not applicable';
    if (keys.length === 0) return 'none';
    return keys.map((key) => {
      const def = format.FIELD_DEFS.find((item) => item.key === key);
      return def.label + ' (' + key + ')';
    }).join('; ');
  }

  function refreshAssessment() {
    assessmentVersion += 1;
    lastAssessment = null;
    while (assessmentContainer.firstChild) assessmentContainer.removeChild(assessmentContainer.firstChild);
    updateSummaries();
    updateClearButtons();
    updateFingerprintLabel(primarySlot);
    updateFingerprintLabel(comparisonSlot);

    if (responseSlot.state !== 'valid') {
      generateButton.disabled = true;
      if (responseSlot.state === 'pending') {
        basisStatus.textContent = 'Reading saved response…';
      } else if (responseSlot.state === 'empty') {
        basisStatus.textContent = 'Choose a saved response to begin.';
      } else {
        basisStatus.textContent = 'Choose a valid saved response or a replacement to assess.';
      }
      return null;
    }

    const assessment = returnFormat.assessReturnCheck({
      response: responseSlot.record,
      primary: primarySlot.state === 'valid' ? primarySlot.record : null,
      comparison: comparisonSlot.state === 'valid' ? comparisonSlot.record : null,
      primaryFingerprint: primarySlot.state === 'valid'
        ? { state: primarySlot.newDigest.state, digest: primarySlot.newDigest.digest }
        : { state: 'not-calculated', digest: null },
      comparisonFingerprint: comparisonSlot.state === 'valid'
        ? { state: comparisonSlot.newDigest.state, digest: comparisonSlot.newDigest.digest }
        : { state: 'not-calculated', digest: null },
      slotStates: {
        primary: slotStateForAssessment(primarySlot),
        comparison: slotStateForAssessment(comparisonSlot)
      }
    });

    if (!assessment || assessment.status !== 'assessed') {
      generateButton.disabled = true;
      basisStatus.textContent = 'The saved response could not be assessed as a valid response basis.';
      return null;
    }

    lastAssessment = assessment;
    generateButton.disabled = false;
    basisStatus.textContent = assessment.hasRecordedComparison
      ? 'Response basis includes recorded primary and comparison snapshots.'
      : 'Response basis is primary-only; no recorded comparison is expected.';

    appendAssessmentBlock('Response schema',
      'Valid practice response (schema version 1). Assessment below compares recorded field values with separately chosen originals; it does not verify assertions.');

    const primaryBlock = appendAssessmentBlock('Primary field consistency',
      assessment.primary
        ? assessment.primary.matchingCount + ' of 10 fields match the recorded primary snapshot.'
        : 'No validated selected primary original is available for comparison.');
    if (assessment.primary) appendDiffering(primaryBlock, assessment.primary.differing);

    if (!assessment.hasRecordedComparison) {
      appendAssessmentBlock('Comparison field consistency',
        'No recorded comparison in this response.' +
        (assessment.extraComparisonUnused ? ' A selected comparison original is unused for this response.' : ''));
    } else if (assessment.comparison) {
      const comparisonBlock = appendAssessmentBlock('Comparison field consistency',
        assessment.comparison.matchingCount + ' of 10 fields match the recorded comparison snapshot.');
      appendDiffering(comparisonBlock, assessment.comparison.differing);
    } else {
      appendAssessmentBlock('Comparison field consistency',
        'Recorded comparison exists, but no validated selected comparison original is available yet.');
    }

    if (assessment.reversed.possible) {
      appendAssessmentBlock('Possible reversed selection',
        'Selected primary values match the recorded comparison and selected comparison values match the recorded primary. Reselect the originals; nothing was swapped automatically.');
    } else if (assessment.reversed.identicalAmbiguous) {
      appendAssessmentBlock('Order',
        'The recorded primary and comparison values are identical, so the values alone do not establish order.');
    }

    appendAssessmentBlock('Changed fields',
      'Recorded basis: ' + fieldListText(assessment.recordedChangedKeys) + '\n' +
      'Selected originals: ' + fieldListText(assessment.selectedChangedKeys) + '\n' +
      'Agreement: ' + (assessment.changedSetsAgree === null
        ? 'not applicable or not available from the current originals'
        : assessment.changedSetsAgree ? 'the changed-field sets agree' : 'the changed-field sets disagree') + '.');

    const coverageLines = [];
    if (assessment.coverage.covered.length === 0) {
      coverageLines.push('Covered changed fields: none');
    } else {
      assessment.coverage.covered.forEach((item) => {
        coverageLines.push('Covered: ' + item.label + ' — ' + item.disposition + '; reference: ' + item.reference);
      });
    }
    if (assessment.recordedChangedKeys !== null) {
      coverageLines.push(assessment.coverage.uncovered.length === 0
        ? 'Uncovered changed fields: none'
        : 'Uncovered changed fields: ' + assessment.coverage.uncovered.map((item) => item.label).join('; '));
    }
    appendAssessmentBlock('Response coverage (recorded basis)', coverageLines.join('\n'));

    const taskLines = assessment.coverage.tasks.length === 0
      ? 'Unresolved tasks: none'
      : assessment.coverage.tasks.map((item) =>
          item.taskId + ': ' + item.task + ' (reference: ' + item.reference + ')').join('\n');
    appendAssessmentBlock('Unresolved tasks', taskLines);

    appendAssessmentBlock('Fingerprints',
      'Primary recorded: ' + fingerprintAssessmentText(assessment.fingerprints.primary.recorded) + '\n' +
      'Primary selected original: ' + fingerprintAssessmentText(assessment.fingerprints.primary.selected) + '\n' +
      'Primary relationship: ' + assessment.fingerprints.primary.relationship + '\n' +
      'Comparison recorded: ' + fingerprintAssessmentText(assessment.fingerprints.comparison.recorded) + '\n' +
      'Comparison selected original: ' + fingerprintAssessmentText(assessment.fingerprints.comparison.selected) + '\n' +
      'Comparison relationship: ' + assessment.fingerprints.comparison.relationship);

    appendAssessmentBlock('Evidence request, owner and action',
      'Next evidence request: ' + assessment.evidenceRequest + '\n' +
      'Proposed handoff owner: ' + assessment.handoffOwner + '\n' +
      'Proposed handoff action: ' + assessment.handoffAction);

    appendAssessmentBlock('Limitations',
      'Coverage refers to the recorded basis even when selected originals differ. Uncovered fields are not failures. Entered dates were not parsed into chronology, and no fee, allocation, approval, authorship, or truth conclusion is made.');

    return assessment;
  }

  function detectedRecordType(text) {
    try {
      const parsed = JSON.parse(text);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
        typeof parsed.recordType === 'string' ? parsed.recordType : null;
    } catch {
      return null;
    }
  }

  async function handleSlotChange(slot) {
    slot.token += 1;
    const token = slot.token;
    slot.record = null;
    slot.bytes = null;
    slot.fingerprintOperation += 1;
    slot.newDigest = initialDigestState();
    if (slot.kind === 'handoff') updateFingerprintLabel(slot);
    invalidateReceipt();

    const file = slot.input.files && slot.input.files[0] ? slot.input.files[0] : null;
    if (!file) {
      slot.state = 'empty';
      setSlotStatus(slot, 'No file chosen.');
      refreshAssessment();
      status.textContent = slot.label + ' cleared.';
      return;
    }

    if (file.size > slot.cap) {
      slot.state = 'too-large';
      setSlotStatus(slot, 'This file is too large to be a practice record.');
      refreshAssessment();
      status.textContent = slot.label + ' file is too large.';
      return;
    }

    slot.state = 'pending';
    setSlotStatus(slot, 'Reading…');
    refreshAssessment();
    status.textContent = 'Reading ' + slot.label.toLowerCase() + '…';

    let text;
    let buffer = null;
    try {
      if (slot.kind === 'handoff') {
        buffer = await file.arrayBuffer();
        if (token !== slot.token) return;
        text = new TextDecoder().decode(buffer);
      } else {
        text = await file.text();
      }
    } catch {
      if (token !== slot.token) return;
      slot.state = 'unreadable';
      slot.record = null;
      slot.bytes = null;
      setSlotStatus(slot, 'This file could not be read.');
      refreshAssessment();
      status.textContent = slot.label + ' could not be read.';
      return;
    }

    if (token !== slot.token) return;

    let record = null;
    let wrongFormat = false;
    if (slot.kind === 'response') {
      record = responseFormat.parseResponse(text);
      wrongFormat = !record && detectedRecordType(text) === format.RECORD_TYPE;
    } else {
      record = format.parseRecord(text);
      wrongFormat = !record && detectedRecordType(text) === responseFormat.RECORD_TYPE;
    }

    if (!record) {
      slot.record = null;
      slot.bytes = null;
      if (wrongFormat) {
        slot.state = 'wrong-format';
        setSlotStatus(slot, slot.kind === 'response'
          ? 'This is a practice handoff. Choose it in an original handoff slot below.'
          : 'This is a saved response. Choose it in the Saved response slot above.');
      } else {
        slot.state = 'invalid';
        setSlotStatus(slot, 'This file is not a valid practice record.');
      }
      invalidateReceipt();
      refreshAssessment();
      status.textContent = slot.label + ' is not valid.';
      return;
    }

    slot.state = 'valid';
    slot.record = record;
    slot.bytes = slot.kind === 'handoff' ? buffer : null;
    slot.newDigest = initialDigestState();
    if (slot.kind === 'handoff') updateFingerprintLabel(slot);
    setSlotStatus(slot, 'Ready.');
    invalidateReceipt();
    refreshAssessment();
    status.textContent = slot.label + ' ready.';
  }

  function clearSlot(slot) {
    slot.token += 1;
    slot.fingerprintOperation += 1;
    slot.record = null;
    slot.bytes = null;
    slot.newDigest = initialDigestState();
    slot.state = 'empty';
    slot.input.value = '';
    setSlotStatus(slot, 'No file chosen.');
    if (slot.kind === 'handoff') updateFingerprintLabel(slot);
    invalidateReceipt();
    refreshAssessment();
  }

  async function calculateFingerprint(slot) {
    if (slot.state !== 'valid') return;
    slot.fingerprintOperation += 1;
    const operation = slot.fingerprintOperation;
    const token = slot.token;
    const record = slot.record;
    const file = slot.input.files && slot.input.files[0] ? slot.input.files[0] : null;
    if (!file) return;

    function stillCurrent() {
      return operation === slot.fingerprintOperation && token === slot.token &&
        slot.state === 'valid' && slot.record === record &&
        slot.input.files && slot.input.files[0] === file;
    }

    if (!cryptoSubtleAvailable()) {
      if (stillCurrent()) {
        slot.newDigest = { state: 'unavailable', digest: null };
        updateFingerprintLabel(slot);
        invalidateReceipt();
        refreshAssessment();
        status.textContent = slot.label + ' fingerprint unavailable in this browser context.';
      }
      return;
    }

    slot.newDigest = { state: 'pending', digest: null };
    updateFingerprintLabel(slot);

    try {
      const buffer = slot.bytes || await file.arrayBuffer();
      if (!stillCurrent()) return;
      const digestBuffer = await window.crypto.subtle.digest('SHA-256', buffer);
      if (!stillCurrent()) return;
      const hex = Array.from(new Uint8Array(digestBuffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
      slot.newDigest = { state: 'calculated', digest: hex };
      updateFingerprintLabel(slot);
      invalidateReceipt();
      refreshAssessment();
      status.textContent = slot.label + ' fingerprint calculated. Generate the receipt again to include it.';
    } catch {
      if (!stillCurrent()) return;
      slot.newDigest = { state: 'failed', digest: null };
      updateFingerprintLabel(slot);
      invalidateReceipt();
      refreshAssessment();
      status.textContent = slot.label + ' fingerprint calculation failed. The record remains usable.';
    }
  }

  function isCurrentReceipt(operation, generation, version, text) {
    return operation === copyOperation &&
      generation === receiptGeneration &&
      version === assessmentVersion &&
      currentReceiptText === text &&
      receiptText.value === text &&
      receiptPrintView.textContent === text &&
      !receiptSection.hidden;
  }

  function generateReceipt() {
    if (responseSlot.state !== 'valid') {
      status.textContent = 'Choose a valid saved response first.';
      responseSlot.input.focus();
      return;
    }
    const assessment = refreshAssessment();
    if (!assessment) {
      status.textContent = 'The saved response could not be assessed.';
      responseSlot.input.focus();
      return;
    }
    const text = returnFormat.formatReceiptText(assessment);
    if (text === null) {
      status.textContent = 'A receipt could not be generated from the current assessment.';
      return;
    }
    receiptGeneration += 1;
    copyOperation += 1;
    currentReceiptText = text;
    currentReceiptGeneration = receiptGeneration;
    currentReceiptAssessmentVersion = assessmentVersion;
    receiptText.value = text;
    receiptPrintView.textContent = text;
    receiptSection.hidden = false;
    downloadButton.disabled = false;
    copyButton.disabled = false;
    printButton.disabled = false;
    editButton.disabled = false;
    status.textContent = 'Return-check receipt generated.';
    receiptHeading.focus();
  }

  async function copyReceipt() {
    if (!currentReceiptText || receiptSection.hidden ||
        receiptText.value !== currentReceiptText ||
        receiptPrintView.textContent !== currentReceiptText ||
        currentReceiptAssessmentVersion !== assessmentVersion) {
      status.textContent = 'Generate a return-check receipt before copying.';
      generateButton.focus();
      return;
    }
    copyOperation += 1;
    const operation = copyOperation;
    const generation = receiptGeneration;
    const version = assessmentVersion;
    const text = currentReceiptText;

    function stillCurrent() {
      return isCurrentReceipt(operation, generation, version, text);
    }

    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      if (stillCurrent()) {
        receiptText.focus();
        receiptText.select();
        status.textContent = 'Clipboard copy is unavailable. The receipt is selected — copy it manually.';
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      if (stillCurrent()) status.textContent = 'Receipt copied.';
    } catch {
      if (stillCurrent()) {
        receiptText.focus();
        receiptText.select();
        status.textContent = 'Clipboard copy was not completed. The receipt is selected — copy it manually.';
      }
    }
  }

  function downloadReceipt() {
    if (!currentReceiptText || receiptSection.hidden ||
        receiptText.value !== currentReceiptText ||
        receiptPrintView.textContent !== currentReceiptText ||
        currentReceiptAssessmentVersion !== assessmentVersion) {
      status.textContent = 'Generate a return-check receipt before downloading.';
      generateButton.focus();
      return;
    }
    if (typeof Blob === 'undefined' || typeof URL === 'undefined' ||
        typeof URL.createObjectURL !== 'function' || typeof URL.revokeObjectURL !== 'function') {
      status.textContent = 'Download is unavailable in this browser. You can copy the receipt manually.';
      return;
    }
    const blob = new Blob([currentReceiptText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    pendingDownloadUrls.add(url);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'fern-hall-return-check-receipt.txt';
    try {
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      status.textContent = 'Receipt download prepared.';
      setTimeout(() => {
        if (pendingDownloadUrls.delete(url)) URL.revokeObjectURL(url);
      }, 1000);
    } catch {
      anchor.remove();
      if (pendingDownloadUrls.delete(url)) URL.revokeObjectURL(url);
      status.textContent = 'Download could not be started in this browser. You can copy the receipt manually.';
    }
  }

  responseSlot.input.addEventListener('change', () => handleSlotChange(responseSlot));
  primarySlot.input.addEventListener('change', () => handleSlotChange(primarySlot));
  comparisonSlot.input.addEventListener('change', () => handleSlotChange(comparisonSlot));

  responseSlot.clearButton.addEventListener('click', () => {
    clearSlot(responseSlot);
    status.textContent = 'Saved response cleared.';
  });
  primarySlot.clearButton.addEventListener('click', () => {
    clearSlot(primarySlot);
    status.textContent = 'Original primary handoff cleared.';
  });
  comparisonSlot.clearButton.addEventListener('click', () => {
    clearSlot(comparisonSlot);
    status.textContent = 'Original comparison handoff cleared.';
  });

  primarySlot.fingerprintButton.addEventListener('click', () => calculateFingerprint(primarySlot));
  comparisonSlot.fingerprintButton.addEventListener('click', () => calculateFingerprint(comparisonSlot));

  generateButton.addEventListener('click', generateReceipt);
  copyButton.addEventListener('click', () => copyReceipt());
  downloadButton.addEventListener('click', downloadReceipt);

  printButton.addEventListener('click', () => {
    if (!currentReceiptText || receiptSection.hidden ||
        receiptText.value !== currentReceiptText ||
        receiptPrintView.textContent !== currentReceiptText ||
        currentReceiptAssessmentVersion !== assessmentVersion) {
      status.textContent = 'Generate a return-check receipt before printing.';
      generateButton.focus();
      return;
    }
    document.body.dataset.printTarget = 'return';
    window.print();
    setTimeout(() => {
      if (document.body.dataset.printTarget === 'return') delete document.body.dataset.printTarget;
    }, 1000);
  });

  editButton.addEventListener('click', () => {
    copyOperation += 1;
    responseSlot.input.focus();
    status.textContent = 'Edit the inputs, then generate the receipt again.';
  });

  resetButton.addEventListener('click', () => {
    [responseSlot, primarySlot, comparisonSlot].forEach((slot) => {
      slot.token += 1;
      slot.fingerprintOperation += 1;
      slot.record = null;
      slot.bytes = null;
      slot.newDigest = initialDigestState();
      slot.state = 'empty';
      slot.input.value = '';
      setSlotStatus(slot, 'No file chosen.');
      if (slot.kind === 'handoff') updateFingerprintLabel(slot);
    });
    revokePendingDownloads();
    invalidateReceipt();
    refreshAssessment();
    status.textContent = 'Page reset. Choose a saved response.';
    responseSlot.input.focus();
  });

  refreshAssessment();
})();
