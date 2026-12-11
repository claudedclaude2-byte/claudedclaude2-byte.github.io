(() => {
  'use strict';

  const PUBLISHED_DIGEST = '0a959c3bb85fa286e5d40f3b91b587251041b35549301601854b22903251b359';
  const ZIP_NAME = 'fern-hall-offline-practice-v2.zip';
  const GUIDE_NAME = 'OFFLINE-GUIDE-v2.txt';
  const KNOWN_ZIP_LENGTH = 431973;
  const MAX_ZIP_BYTES = 8 * 1024 * 1024;
  const MAX_CHECKSUM_BYTES = 4096;

  function parsePastedDigest(raw) {
    if (typeof raw !== 'string') return null;
    const text = raw.trim();
    return /^[0-9a-fA-F]{64}$/.test(text) ? text.toLowerCase() : null;
  }

  function parseChecksumText(text) {
    if (typeof text !== 'string') return null;
    if (typeof TextEncoder !== 'undefined' &&
        new TextEncoder().encode(text).byteLength > MAX_CHECKSUM_BYTES) {
      return null;
    }
    const lines = text.split(/\r\n|\r|\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length === 0) return null;

    const zipDigests = [];
    let guideCount = 0;
    let bareDigest = null;
    let bareCount = 0;

    for (const line of lines) {
      if (/^[0-9a-fA-F]{64}$/.test(line)) {
        bareCount += 1;
        bareDigest = line.toLowerCase();
        continue;
      }
      const match = line.match(/^([0-9a-fA-F]{64})(?:[ \t]{2,}|[ \t]+\*)(.+)$/);
      if (!match) return null;
      const filename = match[2].trim();
      if (!filename || /\s/.test(filename) || filename.includes('/') || filename.includes('\\')) return null;
      if (filename === ZIP_NAME) {
        zipDigests.push(match[1].toLowerCase());
      } else if (filename === GUIDE_NAME) {
        guideCount += 1;
      } else {
        return null;
      }
    }

    if (bareCount > 0) {
      return lines.length === 1 ? bareDigest : null;
    }
    if (zipDigests.length !== 1 || guideCount > 1) return null;
    return zipDigests[0];
  }

  function validateZipSize(size) {
    if (typeof size !== 'number' || !Number.isFinite(size) || size < 0) return 'invalid';
    if (size === 0) return 'empty';
    if (size > MAX_ZIP_BYTES) return 'too-large';
    return 'ok';
  }

  function compareDigests(computed, expected) {
    if (typeof computed !== 'string' || typeof expected !== 'string') return null;
    if (!/^[0-9a-f]{64}$/.test(computed) || !/^[0-9a-f]{64}$/.test(expected)) return null;
    return computed === expected;
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = {
      PUBLISHED_DIGEST,
      ZIP_NAME,
      GUIDE_NAME,
      KNOWN_ZIP_LENGTH,
      MAX_ZIP_BYTES,
      MAX_CHECKSUM_BYTES,
      parsePastedDigest,
      parseChecksumText,
      validateZipSize,
      compareDigests
    };
  }
  if (typeof document === 'undefined') return;

  const tool = document.getElementById('kit-tool');
  if (!tool) return;
  tool.hidden = false;

  const status = document.getElementById('kit-status');
  const effectiveExpectedEl = document.getElementById('effective-expected');
  const publishedPanel = document.getElementById('published-panel');
  const pastedPanel = document.getElementById('pasted-panel');
  const filePanel = document.getElementById('file-panel');
  const pastedInput = document.getElementById('pasted-digest');
  const pastedError = document.getElementById('pasted-digest-error');
  const checksumInput = document.getElementById('checksum-file');
  const checksumError = document.getElementById('checksum-file-error');
  const zipInput = document.getElementById('zip-file');
  const zipStatus = document.getElementById('zip-file-status');
  const zipError = document.getElementById('zip-file-error');
  const compareButton = document.getElementById('compare-zip');
  const resetButton = document.getElementById('reset-kit-start');
  const printButton = document.getElementById('print-startup');
  const resultSection = document.getElementById('compare-result-section');
  const resultHeading = document.getElementById('compare-result-heading');
  const resultState = document.getElementById('compare-state');
  const resultComputed = document.getElementById('compare-computed');
  const resultExpected = document.getElementById('compare-expected');
  const resultDetail = document.getElementById('compare-detail');
  const printView = document.getElementById('start-print-view');
  const modeRadios = Array.from(document.querySelectorAll('input[name="expected-source"]'));

  let expectedMode = '';
  let expectedToken = 0;
  let effectiveExpected = null;
  let checksumPending = false;
  let checksumParsed = null;
  let zipToken = 0;
  let zipFile = null;
  let zipBytes = null;
  let zipSize = 0;
  let computedDigest = null;
  let compareOperation = 0;
  let resultGeneration = 0;
  let currentResult = null;

  function cryptoAvailable() {
    return typeof window.crypto !== 'undefined' && window.crypto !== null &&
      typeof window.crypto.subtle !== 'undefined' && window.crypto.subtle !== null &&
      typeof window.crypto.subtle.digest === 'function';
  }

  function modeLabel(mode) {
    if (mode === 'published') return 'Published v2 checksum';
    if (mode === 'pasted') return 'User-supplied pasted digest';
    if (mode === 'file') return 'User-supplied checksum file';
    return 'No expected source selected';
  }

  function updateEffectiveDisplay() {
    if (effectiveExpected) {
      effectiveExpectedEl.textContent =
        'Effective expected digest (' + modeLabel(effectiveExpected.mode) + '): ' + effectiveExpected.digest;
      return;
    }
    if (expectedMode === 'file' && checksumPending) {
      effectiveExpectedEl.textContent = 'Effective expected digest: pending checksum read…';
    } else if (expectedMode === 'pasted' && pastedInput.value.trim()) {
      effectiveExpectedEl.textContent = 'Effective expected digest: invalid pasted value.';
    } else {
      effectiveExpectedEl.textContent = 'Effective expected digest: none selected.';
    }
  }

  function setPastedError(message) {
    if (message) {
      pastedError.textContent = message;
      pastedError.hidden = false;
      pastedInput.setAttribute('aria-invalid', 'true');
    } else {
      pastedError.textContent = '';
      pastedError.hidden = true;
      pastedInput.removeAttribute('aria-invalid');
    }
  }

  function setChecksumError(message) {
    if (message) {
      checksumError.textContent = message;
      checksumError.hidden = false;
      checksumInput.setAttribute('aria-invalid', 'true');
    } else {
      checksumError.textContent = '';
      checksumError.hidden = true;
      checksumInput.removeAttribute('aria-invalid');
    }
  }

  function setZipError(message) {
    if (message) {
      zipError.textContent = message;
      zipError.hidden = false;
      zipInput.setAttribute('aria-invalid', 'true');
    } else {
      zipError.textContent = '';
      zipError.hidden = true;
      zipInput.removeAttribute('aria-invalid');
    }
  }

  function buildPrintSummary() {
    const lines = [
      'Fern Hall practice kit startup steps',
      'Extract the whole ZIP first; do not open HTML inside a ZIP preview.',
      'Open fern-hall-offline-practice-v2/expert-fee-exercise/pilot-handoff-walkthrough.html from the extracted folder.',
      'Roles: author and save handoffs; recipient compare/review and save a response; sender return-check against originals; record an observation.',
      'Paper option: blank review worksheet.'
    ];
    if (currentResult) {
      lines.push('Byte check: ' + currentResult.stateLabel);
      if (currentResult.expected) lines.push('Expected (' + modeLabel(currentResult.mode) + '): ' + currentResult.expected);
      if (currentResult.computed) lines.push('Computed SHA-256: ' + currentResult.computed);
      if (currentResult.size) lines.push('Compared bytes: ' + currentResult.size);
    } else if (effectiveExpected) {
      lines.push('Byte check: Not checked yet.');
      lines.push('Expected (' + modeLabel(expectedMode) + '): ' + effectiveExpected.digest);
      if (zipSize) lines.push('Selected ZIP bytes: ' + zipSize + ' (not yet hashed)');
    } else if (!cryptoAvailable()) {
      lines.push('Byte check: Unavailable in this browser context.');
    } else {
      lines.push('Byte check: Not checked.');
    }
    lines.push('A byte match checks consistency with the chosen expected digest only; it does not prove safety, publisher identity, signatures, or exercise claims.');
    return lines.join('\n');
  }

  function showResult(state, stateLabel, computed, detail) {
    resultGeneration += 1;
    currentResult = {
      state,
      stateLabel,
      computed,
      expected: effectiveExpected ? effectiveExpected.digest : null,
      mode: effectiveExpected ? effectiveExpected.mode : expectedMode,
      size: zipSize
    };
    resultSection.hidden = false;
    resultState.textContent = stateLabel;
    resultComputed.textContent = computed ? 'Computed SHA-256: ' + computed : '';
    resultExpected.textContent = effectiveExpected
      ? 'Expected (' + modeLabel(effectiveExpected.mode) + '): ' + effectiveExpected.digest
      : '';
    resultDetail.textContent = detail;
    printView.textContent = buildPrintSummary();
  }

  function invalidateResult() {
    compareOperation += 1;
    resultGeneration += 1;
    currentResult = null;
    resultSection.hidden = true;
    resultState.textContent = 'No comparison yet.';
    resultComputed.textContent = '';
    resultExpected.textContent = '';
    resultDetail.textContent = '';
    printView.textContent = '';
    if (document.body.dataset.printTarget === 'start') delete document.body.dataset.printTarget;
  }

  function applyMode(mode) {
    expectedMode = mode;
    expectedToken += 1;
    checksumPending = false;
    publishedPanel.hidden = mode !== 'published';
    pastedPanel.hidden = mode !== 'pasted';
    filePanel.hidden = mode !== 'file';
    pastedInput.disabled = mode !== 'pasted';
    checksumInput.disabled = mode !== 'file';

    if (mode === 'published') {
      effectiveExpected = { digest: PUBLISHED_DIGEST, mode, identity: 'published:' + PUBLISHED_DIGEST };
      setPastedError('');
    } else if (mode === 'pasted') {
      const parsed = parsePastedDigest(pastedInput.value);
      effectiveExpected = parsed ? { digest: parsed, mode, identity: 'pasted:' + parsed } : null;
      if (pastedInput.value.trim() && !parsed) {
        setPastedError('Enter exactly 64 hexadecimal characters, with no prefix or extra text.');
      } else {
        setPastedError('');
      }
    } else if (mode === 'file') {
      effectiveExpected = checksumParsed
        ? { digest: checksumParsed.digest, mode, identity: 'file:' + checksumParsed.token + ':' + checksumParsed.digest }
        : null;
    } else {
      effectiveExpected = null;
    }
    updateEffectiveDisplay();
    invalidateResult();
  }

  modeRadios.forEach((radio) => {
    radio.addEventListener('change', () => {
      if (radio.checked) applyMode(radio.value);
    });
  });

  pastedInput.addEventListener('input', () => {
    expectedToken += 1;
    checksumParsed = null;
    const parsed = parsePastedDigest(pastedInput.value);
    effectiveExpected = parsed ? { digest: parsed, mode: 'pasted', identity: 'pasted:' + parsed } : null;
    if (pastedInput.value.trim() && !parsed) {
      setPastedError('Enter exactly 64 hexadecimal characters, with no prefix or extra text.');
    } else {
      setPastedError('');
    }
    updateEffectiveDisplay();
    invalidateResult();
  });

  checksumInput.addEventListener('change', async () => {
    expectedToken += 1;
    const token = expectedToken;
    checksumParsed = null;
    effectiveExpected = null;
    checksumPending = false;
    setChecksumError('');
    invalidateResult();

    const file = checksumInput.files && checksumInput.files[0] ? checksumInput.files[0] : null;
    if (!file) {
      updateEffectiveDisplay();
      status.textContent = 'No checksum file chosen.';
      return;
    }
    if (file.size > MAX_CHECKSUM_BYTES) {
      setChecksumError('This checksum file is too large (limit 4096 bytes). Choose a smaller checksum file.');
      updateEffectiveDisplay();
      status.textContent = 'Checksum file is too large.';
      return;
    }

    checksumPending = true;
    updateEffectiveDisplay();
    status.textContent = 'Reading checksum file…';
    let text;
    try {
      text = await file.text();
    } catch {
      if (token !== expectedToken || expectedMode !== 'file') return;
      checksumPending = false;
      setChecksumError('This checksum file could not be read. Choose another checksum file.');
      updateEffectiveDisplay();
      status.textContent = 'Checksum file could not be read.';
      return;
    }
    if (token !== expectedToken || expectedMode !== 'file') return;
    checksumPending = false;
    const parsed = parseChecksumText(text);
    if (!parsed) {
      setChecksumError('Choose a checksum file with one bare digest, or sha256sum lines for fern-hall-offline-practice-v2.zip (an OFFLINE-GUIDE-v2.txt companion line is allowed).');
      updateEffectiveDisplay();
      status.textContent = 'Checksum file is malformed or has no ZIP digest line.';
      return;
    }
    checksumParsed = { token, digest: parsed, fileRef: file };
    effectiveExpected = { digest: parsed, mode: 'file', identity: 'file:' + token + ':' + parsed };
    setChecksumError('');
    updateEffectiveDisplay();
    status.textContent = 'Expected digest loaded from checksum file.';
  });

  zipInput.addEventListener('change', () => {
    zipToken += 1;
    zipFile = zipInput.files && zipInput.files[0] ? zipInput.files[0] : null;
    zipBytes = null;
    computedDigest = null;
    setZipError('');
    invalidateResult();
    if (!zipFile) {
      zipSize = 0;
      zipStatus.textContent = 'No ZIP selected.';
      status.textContent = 'ZIP selection cleared.';
      return;
    }
    const sizeState = validateZipSize(zipFile.size);
    zipSize = zipFile.size;
    if (sizeState === 'empty') {
      setZipError('Choose a nonempty ZIP file.');
      zipStatus.textContent = 'Selected ZIP is empty.';
      status.textContent = 'Selected ZIP is empty.';
    } else if (sizeState === 'too-large') {
      setZipError('This ZIP exceeds the 8 MiB helper limit. Choose a smaller file.');
      zipStatus.textContent = 'Selected ZIP is ' + zipFile.size + ' bytes (too large for this helper).';
      status.textContent = 'Selected ZIP is too large for this helper.';
    } else {
      zipStatus.textContent = zipFile.size + ' bytes selected. Not checked yet.';
      status.textContent = 'ZIP selected. Choose an expected digest and compare bytes.';
    }
  });

  function isCurrentOperation(operation, token, expectedIdentity, fileRef) {
    return operation === compareOperation && token === zipToken &&
      effectiveExpected && effectiveExpected.identity === expectedIdentity &&
      zipFile === fileRef;
  }

  compareButton.addEventListener('click', async () => {
    if (!effectiveExpected) {
      if (expectedMode === 'pasted') {
        if (!pastedInput.value.trim()) setPastedError('Enter exactly 64 hexadecimal characters.');
        pastedInput.focus();
      } else if (expectedMode === 'file') {
        checksumInput.focus();
      } else {
        (modeRadios[0] || zipInput).focus();
      }
      status.textContent = 'Choose a valid expected digest first.';
      return;
    }
    if (!zipFile || validateZipSize(zipFile.size) !== 'ok') {
      if (zipFile && validateZipSize(zipFile.size) === 'empty') setZipError('Choose a nonempty ZIP file.');
      if (zipFile && validateZipSize(zipFile.size) === 'too-large') setZipError('This ZIP exceeds the 8 MiB helper limit. Choose a smaller file.');
      zipInput.focus();
      status.textContent = 'Choose a valid ZIP file first.';
      return;
    }

    compareOperation += 1;
    const operation = compareOperation;
    const token = zipToken;
    const expectedIdentity = effectiveExpected.identity;
    const expectedDigest = effectiveExpected.digest;
    const fileRef = zipFile;
    const size = zipFile.size;

    if (computedDigest && computedDigest.zipToken === token &&
        computedDigest.fileRef === fileRef && computedDigest.bufferRef && zipBytes === computedDigest.bufferRef) {
      const equal = compareDigests(computedDigest.digest, expectedDigest);
      showResult(
        equal ? 'match' : 'mismatch',
        equal ? 'Match to selected expected digest' : 'Mismatch',
        computedDigest.digest,
        equal
          ? 'The whole selected ZIP bytes match the expected digest you chose. This does not prove safety, publisher identity, signatures, or exercise claims.'
          : 'Check the selected version and expected value. Do not rely on this ZIP as a successful byte check.'
      );
      status.textContent = equal ? 'ZIP bytes match the selected expected digest.' : 'ZIP bytes do not match the selected expected digest.';
      resultHeading.focus();
      return;
    }

    if (!cryptoAvailable()) {
      showResult('unavailable', 'Unavailable — comparison unavailable in this browser context', '',
        'Use an existing trusted local SHA-256 tool on the complete downloaded ZIP and compare its full result with the expected value from the chosen source.');
      status.textContent = 'Comparison unavailable in this browser context.';
      resultHeading.focus();
      return;
    }

    showResult('pending', 'Reading/hashing…', '', 'Hashing the whole selected ZIP locally; no percentages are shown.');
    status.textContent = 'Hashing selected ZIP bytes…';

    let buffer;
    try {
      buffer = zipBytes || await fileRef.arrayBuffer();
      if (!isCurrentOperation(operation, token, expectedIdentity, fileRef)) return;
      zipBytes = buffer;
    } catch {
      if (!isCurrentOperation(operation, token, expectedIdentity, fileRef)) return;
      showResult('read-failed', 'Read failed — selected ZIP could not be read', '',
        'Choose the ZIP again and compare. No digest was calculated from a partial read.');
      status.textContent = 'Selected ZIP could not be read.';
      resultHeading.focus();
      return;
    }

    try {
      const digestBuffer = await window.crypto.subtle.digest('SHA-256', buffer);
      if (!isCurrentOperation(operation, token, expectedIdentity, fileRef)) return;
      const hex = Array.from(new Uint8Array(digestBuffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
      computedDigest = { zipToken: token, fileRef, bufferRef: buffer, digest: hex };
      const equal = compareDigests(hex, expectedDigest);
      showResult(
        equal ? 'match' : 'mismatch',
        equal ? 'Match to selected expected digest' : 'Mismatch',
        hex,
        equal
          ? 'The whole selected ZIP bytes match the expected digest you chose. This does not prove safety, publisher identity, signatures, or exercise claims.'
          : 'Check the selected version and expected value. Do not rely on this ZIP as a successful byte check.'
      );
      status.textContent = equal ? 'ZIP bytes match the selected expected digest.' : 'ZIP bytes do not match the selected expected digest.';
      resultHeading.focus();
    } catch {
      if (!isCurrentOperation(operation, token, expectedIdentity, fileRef)) return;
      showResult('unavailable', 'Unavailable — comparison unavailable in this browser context', '',
        'Use an existing trusted local SHA-256 tool on the complete downloaded ZIP and compare its full result with the expected value from the chosen source.');
      status.textContent = 'Comparison unavailable in this browser context.';
      resultHeading.focus();
    }
  });

  printButton.addEventListener('click', () => {
    printView.textContent = buildPrintSummary();
    document.body.dataset.printTarget = 'start';
    window.print();
    setTimeout(() => {
      if (document.body.dataset.printTarget === 'start') delete document.body.dataset.printTarget;
    }, 1000);
  });

  resetButton.addEventListener('click', () => {
    zipToken += 1;
    expectedToken += 1;
    zipFile = null;
    zipBytes = null;
    zipSize = 0;
    computedDigest = null;
    checksumParsed = null;
    checksumPending = false;
    effectiveExpected = null;
    expectedMode = '';
    modeRadios.forEach((radio) => { radio.checked = false; });
    publishedPanel.hidden = true;
    pastedPanel.hidden = true;
    filePanel.hidden = true;
    pastedInput.value = '';
    pastedInput.disabled = true;
    checksumInput.disabled = true;
    checksumInput.value = '';
    zipInput.value = '';
    zipStatus.textContent = 'No ZIP selected.';
    setPastedError('');
    setChecksumError('');
    setZipError('');
    updateEffectiveDisplay();
    invalidateResult();
    status.textContent = 'Form cleared.';
    modeRadios[0].focus();
  });

  applyMode('');
})();
