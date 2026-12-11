(() => {
  'use strict';

  const RELEASES = Object.freeze([
    Object.freeze({
      id: 'v2',
      label: 'v2',
      zipName: 'fern-hall-offline-practice-v2.zip',
      detachedName: 'fern-hall-offline-practice-v2.sha256',
      guideName: 'OFFLINE-GUIDE-v2.txt',
      size: 431973,
      digest: '0a959c3bb85fa286e5d40f3b91b587251041b35549301601854b22903251b359'
    }),
    Object.freeze({
      id: 'v3',
      label: 'v3',
      zipName: 'fern-hall-offline-practice-v3.zip',
      detachedName: 'fern-hall-offline-practice-v3.sha256',
      guideName: 'OFFLINE-GUIDE-v3.txt',
      size: 501076,
      digest: 'fcfd999351c2b83daf61bcde1bc09b4664aa6cd1335d83c4ce59b58db338c529'
    })
  ]);
  const PUBLISHED_DIGEST = RELEASES[0].digest;
  const ZIP_NAME = RELEASES[0].zipName;
  const GUIDE_NAME = RELEASES[0].guideName;
  const KNOWN_ZIP_LENGTH = RELEASES[0].size;

  function releaseById(id) {
    return RELEASES.find((release) => release.id === id) || null;
  }

  function recognizedRelease(computed, size) {
    const release = RELEASES.find((item) => item.digest === computed) || null;
    return release ? { id: release.id, sizeMatches: size === release.size } : null;
  }
  const MAX_ZIP_BYTES = 8 * 1024 * 1024;
  const MAX_CHECKSUM_BYTES = 4096;

  function parsePastedDigest(raw) {
    if (typeof raw !== 'string') return null;
    const text = raw.trim();
    return /^[0-9a-fA-F]{64}$/.test(text) ? text.toLowerCase() : null;
  }

  function parseChecksumText(text, targetId) {
    if (typeof text !== 'string') return null;
    if (targetId !== undefined && targetId !== null && targetId !== '' && !releaseById(targetId)) return null;
    if (typeof TextEncoder !== 'undefined' &&
        new TextEncoder().encode(text).byteLength > MAX_CHECKSUM_BYTES) {
      return null;
    }
    const lines = text.split(/\r\n|\r|\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length === 0) return null;

    const zipEntries = [];
    const guideEntries = [];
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
      const zipRelease = RELEASES.find((release) => release.zipName === filename) || null;
      const guideRelease = RELEASES.find((release) => release.guideName === filename) || null;
      if (zipRelease) {
        zipEntries.push({ releaseId: zipRelease.id, digest: match[1].toLowerCase() });
      } else if (guideRelease) {
        guideEntries.push({ releaseId: guideRelease.id, digest: match[1].toLowerCase() });
      } else {
        return null;
      }
    }

    if (bareCount > 0) {
      return lines.length === 1 ? { digest: bareDigest, releaseId: null } : null;
    }
    if (zipEntries.length !== 1 || guideEntries.length > 1) return null;
    if (guideEntries.length === 1 && guideEntries[0].releaseId !== zipEntries[0].releaseId) return null;
    return { digest: zipEntries[0].digest, releaseId: zipEntries[0].releaseId };
  }

  function describeComparison(computed, expectedDigest, targetId, size) {
    const target = releaseById(targetId);
    const recognized = recognizedRelease(computed, size);
    const expectedEqual = compareDigests(computed, expectedDigest);
    const recognizedId = recognized ? recognized.id : null;
    const sizeMatches = recognized ? recognized.sizeMatches : false;
    if (recognized && !recognized.sizeMatches) {
      return {
        state: 'metadata-inconsistent',
        stateLabel: 'Digest matches a pinned release but size is inconsistent',
        detail: 'This matches the pinned ' + recognizedId + ' digest but not its published length. Treat it as a metadata inconsistency, not a success.',
        recognizedId,
        sizeMatches
      };
    }
    if (expectedEqual && recognized && recognized.id === targetId) {
      return {
        state: 'match',
        stateLabel: 'Match to selected expected digest',
        detail: 'The whole selected ZIP bytes match the expected digest you chose and are recognized as the selected target release. This does not prove safety, publisher identity, signatures, or exercise claims.',
        recognizedId,
        sizeMatches
      };
    }
    if (expectedEqual && recognized) {
      return {
        state: 'recognized-other',
        stateLabel: 'Expected digest matches — recognized ' + recognizedId + '; selected target was ' + targetId,
        detail: 'Your expected-value check matches, but the bytes identify a different supported release than the selected target. Change the target explicitly or choose the intended ZIP; nothing was relabelled automatically.',
        recognizedId,
        sizeMatches
      };
    }
    if (expectedEqual) {
      return {
        state: 'expected-match-unknown',
        stateLabel: 'Match to selected expected digest — not a pinned v2/v3 release',
        detail: 'The whole selected ZIP bytes match the expected digest you chose, but they are not the pinned v2 or v3 release bytes. This does not prove safety, publisher identity, signatures, or exercise claims.',
        recognizedId,
        sizeMatches
      };
    }
    if (recognized && recognized.id === targetId) {
      return {
        state: 'target-match-expected-mismatch',
        stateLabel: 'Selected bytes match published target — supplied expected value differs',
        detail: 'The selected bytes are recognized as the published target release, but they do not match the expected digest you supplied. Keep both facts; neither was silently discarded.',
        recognizedId,
        sizeMatches
      };
    }
    if (recognized) {
      return {
        state: 'mismatch-recognized-other',
        stateLabel: 'Mismatch to selected expected digest — recognized ' + recognizedId,
        detail: 'The selected ZIP bytes are recognized as a different supported release from the selected target. Change the target explicitly or choose the intended ZIP.',
        recognizedId,
        sizeMatches
      };
    }
    const sizeClue = size === RELEASES[0].size
      ? ' Its length matches the published v2 length alone, which is not equality.'
      : size === RELEASES[1].size
        ? ' Its length matches the published v3 length alone, which is not equality.'
        : '';
    return {
      state: 'mismatch-unknown',
      stateLabel: 'Mismatch — not recognized as published v2 or v3 bytes',
      detail: 'It may be a different file or version, or a changed/incomplete download.' + sizeClue + ' Check the selected version and expected value; do not rely on this ZIP as a successful byte check.',
      recognizedId,
      sizeMatches
    };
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
      RELEASES,
      PUBLISHED_DIGEST,
      ZIP_NAME,
      GUIDE_NAME,
      KNOWN_ZIP_LENGTH,
      MAX_ZIP_BYTES,
      MAX_CHECKSUM_BYTES,
      parsePastedDigest,
      parseChecksumText,
      validateZipSize,
      compareDigests,
      recognizedRelease,
      describeComparison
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
  const targetRadios = Array.from(document.querySelectorAll('input[name="target-version"]'));
  const targetGuidance = document.getElementById('target-guidance');
  const extractedGuidance = document.getElementById('extracted-guidance');
  const publishedDigestLabel = document.getElementById('published-digest-label');
  const publishedDigestInput = document.getElementById('published-digest');
  const publishedHintText = document.getElementById('published-digest-hint-text');
  const publishedDetachedLink = document.getElementById('published-detached-link');
  const zipFileLabel = document.getElementById('zip-file-label');
  const knownLengthNote = document.getElementById('known-length-note');
  const cancelButton = document.getElementById('cancel-compare');
  const clearZipButton = document.getElementById('clear-zip-file');
  const recoveryContainer = document.getElementById('compare-recovery');
  const changeTargetButton = document.getElementById('result-change-target');
  const chooseZipButton = document.getElementById('result-choose-zip');
  const downloadIntendedLink = document.getElementById('result-download-intended');

  let targetVersion = '';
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

  function modeLabel(mode, version) {
    if (mode === 'published') return 'Published ' + (version || targetVersion || 'selected-target') + ' checksum';
    if (mode === 'pasted') return 'User-supplied pasted digest';
    if (mode === 'file') return 'User-supplied checksum file';
    return 'No expected source selected';
  }

  function updateEffectiveDisplay() {
    if (effectiveExpected) {
      effectiveExpectedEl.textContent =
        'Effective expected digest (' + modeLabel(effectiveExpected.mode, effectiveExpected.targetVersion) + '): ' + effectiveExpected.digest;
      return;
    }
    if (expectedMode === 'file' && checksumParsed && !targetVersion) {
      effectiveExpectedEl.textContent = 'Effective expected digest: checksum loaded for ' +
        (checksumParsed.releaseId || 'an unspecified release') + ' — select that target version to use it.';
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
    const printTarget = (currentResult && currentResult.targetVersion) || targetVersion;
    if (printTarget) {
      lines[2] = 'Open fern-hall-offline-practice-' + printTarget +
        '/expert-fee-exercise/pilot-handoff-walkthrough.html from the extracted folder.';
    }
    if (currentResult) {
      lines.push('Byte check: ' + currentResult.stateLabel);
      lines.push('Target version: ' + (currentResult.targetVersion || 'none selected'));
      lines.push('Recognized release: ' + (currentResult.recognizedId
        ? currentResult.recognizedId + (currentResult.sizeMatches ? ' (size consistent)' : ' (size inconsistent with pinned length)')
        : 'Not recognized as published v2 or v3 bytes'));
      if (currentResult.expected) lines.push('Expected (' + modeLabel(currentResult.mode, currentResult.targetVersion) + '): ' + currentResult.expected);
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

  function showResult(info) {
    resultGeneration += 1;
    currentResult = {
      state: info.state,
      stateLabel: info.stateLabel,
      computed: info.computed || '',
      expected: effectiveExpected ? effectiveExpected.digest : null,
      mode: effectiveExpected ? effectiveExpected.mode : expectedMode,
      targetVersion,
      recognizedId: info.recognizedId || null,
      sizeMatches: Boolean(info.sizeMatches),
      size: zipSize
    };
    resultSection.hidden = false;
    resultState.textContent = info.stateLabel;
    resultComputed.textContent = info.computed ? 'Computed SHA-256: ' + info.computed : '';
    resultExpected.textContent = effectiveExpected
      ? 'Expected (' + modeLabel(effectiveExpected.mode, effectiveExpected.targetVersion) + '): ' + effectiveExpected.digest
      : '';
    resultDetail.textContent = info.detail;
    const recognizedOther = Boolean(info.recognizedId && targetVersion && info.recognizedId !== targetVersion);
    changeTargetButton.hidden = !recognizedOther;
    if (recognizedOther) {
      changeTargetButton.textContent = 'Change target to ' + info.recognizedId;
      changeTargetButton.dataset.targetVersion = info.recognizedId;
    }
    const showChoose = ['mismatch-unknown', 'mismatch-recognized-other', 'recognized-other',
      'target-match-expected-mismatch', 'metadata-inconsistent', 'unavailable', 'read-failed'].includes(info.state);
    chooseZipButton.hidden = !showChoose;
    const targetRelease = releaseById(targetVersion);
    downloadIntendedLink.hidden = !(targetRelease && info.state !== 'match');
    if (targetRelease) downloadIntendedLink.href = targetRelease.zipName;
    recoveryContainer.hidden = changeTargetButton.hidden && chooseZipButton.hidden && downloadIntendedLink.hidden;
    cancelButton.disabled = info.state !== 'pending';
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
    cancelButton.disabled = true;
    printView.textContent = '';
    if (document.body.dataset.printTarget === 'start') delete document.body.dataset.printTarget;
  }

  function applyTarget(version) {
    targetVersion = version && releaseById(version) ? version : '';
    expectedToken += 1;
    const release = releaseById(targetVersion);

    if (release) {
      targetGuidance.textContent = 'You chose ' + release.id + '. Select the expected checksum and then the ZIP to compare.';
      extractedGuidance.textContent = 'After choosing the download, extract the whole ZIP before opening any page. Keep the extracted layout together, then open ' +
        'fern-hall-offline-practice-' + release.id + '/expert-fee-exercise/pilot-handoff-walkthrough.html from the extracted folder. Do not open HTML directly inside a ZIP preview. This browser page cannot automatically open a newly extracted local path.';
      publishedDigestLabel.textContent = 'Published ' + release.id + ' ZIP SHA-256 (read-only)';
      publishedDigestInput.value = release.digest;
      publishedHintText.textContent = 'This page includes the published checksum for ' + release.id + '.';
      publishedDetachedLink.href = release.detachedName;
      publishedDetachedLink.hidden = false;
      zipFileLabel.textContent = 'Fern Hall offline practice ' + release.id + ' ZIP file';
      knownLengthNote.textContent = 'Known published ' + release.id + ' length for reference only: ' + release.size +
        ' bytes. Length alone is not equality.';
    } else {
      targetGuidance.textContent = 'No target version selected. Both downloads remain available above without JavaScript.';
      extractedGuidance.textContent = 'After choosing a download, extract the whole ZIP before opening any page. Keep the extracted layout together, then open ' +
        'fern-hall-offline-practice-v2/expert-fee-exercise/pilot-handoff-walkthrough.html for v2 or ' +
        'fern-hall-offline-practice-v3/expert-fee-exercise/pilot-handoff-walkthrough.html for v3 from the extracted folder. Do not open HTML directly inside a ZIP preview. This browser page cannot automatically open a newly extracted local path.';
      publishedDigestLabel.textContent = 'Published ZIP SHA-256 (read-only)';
      publishedDigestInput.value = '';
      publishedHintText.textContent = 'Select a target version to pin its published digest.';
      publishedDetachedLink.removeAttribute('href');
      publishedDetachedLink.hidden = true;
      zipFileLabel.textContent = 'Fern Hall offline practice ZIP file';
      knownLengthNote.textContent = 'Known published lengths for reference only: v2 431973 bytes; v3 501076 bytes. Length alone is not equality.';
    }

    if (expectedMode === 'published') {
      effectiveExpected = release
        ? { digest: release.digest, mode: 'published', targetVersion: release.id, identity: 'published:' + release.id + ':' + release.digest }
        : null;
    } else if (expectedMode === 'file') {
      if (checksumParsed && checksumParsed.releaseId && release && checksumParsed.releaseId !== release.id) {
        effectiveExpected = null;
        setChecksumError('This checksum file is for ' + checksumParsed.releaseId +
          '. Choose target ' + checksumParsed.releaseId + ' or select the ' + release.id + ' checksum file.');
      } else if (checksumParsed) {
        effectiveExpected = {
          digest: checksumParsed.digest,
          mode: 'file',
          targetVersion: release ? release.id : (checksumParsed.releaseId || ''),
          identity: 'file:' + checksumParsed.token + ':' + (release ? release.id : '') + ':' + checksumParsed.digest
        };
        setChecksumError('');
      } else {
        effectiveExpected = null;
      }
    } else if (expectedMode === 'pasted' && effectiveExpected) {
      effectiveExpected = {
        digest: effectiveExpected.digest,
        mode: 'pasted',
        targetVersion: release ? release.id : '',
        identity: 'pasted:' + (release ? release.id : '') + ':' + effectiveExpected.digest
      };
    }

    updateEffectiveDisplay();
    invalidateResult();
  }

  targetRadios.forEach((radio) => {
    radio.addEventListener('change', () => {
      if (radio.checked) applyTarget(radio.value);
    });
  });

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
      const release = releaseById(targetVersion);
      effectiveExpected = release
        ? { digest: release.digest, mode, targetVersion: release.id, identity: 'published:' + release.id + ':' + release.digest }
        : null;
      setPastedError('');
    } else if (mode === 'pasted') {
      const parsed = parsePastedDigest(pastedInput.value);
      effectiveExpected = parsed ? { digest: parsed, mode, targetVersion, identity: 'pasted:' + targetVersion + ':' + parsed } : null;
      if (pastedInput.value.trim() && !parsed) {
        setPastedError('Enter exactly 64 hexadecimal characters, with no prefix or extra text.');
      } else {
        setPastedError('');
      }
    } else if (mode === 'file') {
      if (checksumParsed && checksumParsed.releaseId && targetVersion && checksumParsed.releaseId !== targetVersion) {
        effectiveExpected = null;
        setChecksumError('This checksum file is for ' + checksumParsed.releaseId +
          '. Choose target ' + checksumParsed.releaseId + ' or select the ' + targetVersion + ' checksum file.');
      } else {
        effectiveExpected = checksumParsed
          ? { digest: checksumParsed.digest, mode, targetVersion: targetVersion || checksumParsed.releaseId || '', identity: 'file:' + checksumParsed.token + ':' + targetVersion + ':' + checksumParsed.digest }
          : null;
      }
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
    effectiveExpected = parsed ? { digest: parsed, mode: 'pasted', targetVersion, identity: 'pasted:' + targetVersion + ':' + parsed } : null;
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
    const parsed = parseChecksumText(text, targetVersion || undefined);
    if (!parsed) {
      setChecksumError('Choose a checksum file with one bare digest, or sha256sum lines for the selected target ZIP (its guide companion line is allowed).');
      updateEffectiveDisplay();
      status.textContent = 'Checksum file is malformed or has no ZIP digest line.';
      return;
    }
    checksumParsed = { token, digest: parsed.digest, releaseId: parsed.releaseId, fileRef: file };
    if (parsed.releaseId && targetVersion && parsed.releaseId !== targetVersion) {
      effectiveExpected = null;
      setChecksumError('This checksum file is for ' + parsed.releaseId +
        '. Choose target ' + parsed.releaseId + ' or select the ' + targetVersion + ' checksum file.');
      updateEffectiveDisplay();
      status.textContent = 'Checksum file is for a different supported release.';
      return;
    }
    if (!targetVersion) {
      effectiveExpected = null;
      setChecksumError('');
      updateEffectiveDisplay();
      status.textContent = 'Checksum loaded. Select its target version to use it.';
      return;
    }
    effectiveExpected = { digest: parsed.digest, mode: 'file', targetVersion, identity: 'file:' + token + ':' + targetVersion + ':' + parsed.digest };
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
    clearZipButton.disabled = !zipFile;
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

  function isCurrentOperation(operation, token, expectedIdentity, fileRef, targetAtStart) {
    return operation === compareOperation && token === zipToken &&
      targetVersion === targetAtStart &&
      effectiveExpected && effectiveExpected.identity === expectedIdentity &&
      zipFile === fileRef;
  }

  compareButton.addEventListener('click', async () => {
    if (!targetVersion) {
      status.textContent = 'Choose a target kit version first.';
      (targetRadios[0] || zipInput).focus();
      return;
    }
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
    const targetAtStart = targetVersion;
    const expectedIdentity = effectiveExpected.identity;
    const expectedDigest = effectiveExpected.digest;
    const fileRef = zipFile;
    const size = zipFile.size;

    if (computedDigest && computedDigest.zipToken === token &&
        computedDigest.fileRef === fileRef && computedDigest.bufferRef && zipBytes === computedDigest.bufferRef) {
      const info = describeComparison(computedDigest.digest, expectedDigest, targetAtStart, size);
      showResult({ state: info.state, stateLabel: info.stateLabel, computed: computedDigest.digest, detail: info.detail, recognizedId: info.recognizedId, sizeMatches: info.sizeMatches });
      status.textContent = info.stateLabel + '.';
      resultHeading.focus();
      return;
    }

    if (!cryptoAvailable()) {
      showResult({ state: 'unavailable', stateLabel: 'Unavailable — comparison unavailable in this browser context', computed: '', detail: 'Use an existing trusted local SHA-256 tool on the complete downloaded ZIP and compare its full result with the expected value from the chosen source.' });
      status.textContent = 'Comparison unavailable in this browser context.';
      resultHeading.focus();
      return;
    }

    showResult({ state: 'pending', stateLabel: 'Reading/hashing…', computed: '', detail: 'Hashing the whole selected ZIP locally; no percentages are shown. Cancel check remains available.' });
    status.textContent = 'Hashing selected ZIP bytes…';

    let buffer;
    try {
      buffer = zipBytes || await fileRef.arrayBuffer();
      if (!isCurrentOperation(operation, token, expectedIdentity, fileRef, targetAtStart)) return;
      zipBytes = buffer;
    } catch {
      if (!isCurrentOperation(operation, token, expectedIdentity, fileRef, targetAtStart)) return;
      showResult({ state: 'read-failed', stateLabel: 'Read failed — selected ZIP could not be read', computed: '', detail: 'Choose the ZIP again and compare. No digest was calculated from a partial read.' });
      status.textContent = 'Selected ZIP could not be read.';
      resultHeading.focus();
      return;
    }

    try {
      const digestBuffer = await window.crypto.subtle.digest('SHA-256', buffer);
      if (!isCurrentOperation(operation, token, expectedIdentity, fileRef, targetAtStart)) return;
      const hex = Array.from(new Uint8Array(digestBuffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
      computedDigest = { zipToken: token, fileRef, bufferRef: buffer, digest: hex };
      const info = describeComparison(hex, expectedDigest, targetAtStart, size);
      showResult({ state: info.state, stateLabel: info.stateLabel, computed: hex, detail: info.detail, recognizedId: info.recognizedId, sizeMatches: info.sizeMatches });
      status.textContent = info.stateLabel + '.';
      resultHeading.focus();
    } catch {
      if (!isCurrentOperation(operation, token, expectedIdentity, fileRef, targetAtStart)) return;
      showResult({ state: 'unavailable', stateLabel: 'Unavailable — comparison unavailable in this browser context', computed: '', detail: 'Use an existing trusted local SHA-256 tool on the complete downloaded ZIP and compare its full result with the expected value from the chosen source.' });
      status.textContent = 'Comparison unavailable in this browser context.';
      resultHeading.focus();
    }
  });

  cancelButton.addEventListener('click', () => {
    invalidateResult();
    status.textContent = 'Comparison cancelled. Any already-started browser read or hash cannot be undone; its late result will be ignored.';
    compareButton.focus();
  });

  clearZipButton.addEventListener('click', () => {
    zipToken += 1;
    zipFile = null;
    zipBytes = null;
    zipSize = 0;
    computedDigest = null;
    zipInput.value = '';
    clearZipButton.disabled = true;
    setZipError('');
    zipStatus.textContent = 'No ZIP selected.';
    invalidateResult();
    status.textContent = 'Selected ZIP cleared.';
    zipInput.focus();
  });

  changeTargetButton.addEventListener('click', () => {
    const id = changeTargetButton.dataset.targetVersion;
    const radio = targetRadios.find((item) => item.value === id);
    if (!radio) return;
    radio.checked = true;
    applyTarget(id);
    status.textContent = 'Target changed to ' + id + '. Compare again with the intended ZIP and expected digest.';
    compareButton.focus();
  });

  chooseZipButton.addEventListener('click', () => {
    zipInput.focus();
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
    targetRadios.forEach((radio) => { radio.checked = false; });
    clearZipButton.disabled = true;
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
    applyTarget('');
    updateEffectiveDisplay();
    invalidateResult();
    status.textContent = 'Form cleared.';
    (targetRadios[0] || modeRadios[0]).focus();
  });

  applyMode('');
  applyTarget('');
})();
