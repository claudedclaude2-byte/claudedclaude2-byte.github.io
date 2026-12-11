(() => {
  'use strict';

  const tool = document.getElementById('handoff-tool');
  const format = window.ReviewHandoffFormat;
  const responseFormat = window.ReviewHandoffResponseFormat;
  if (!tool || !format || !responseFormat || !format.parseRecord || !format.formatNote ||
      !format.validateRecord || !responseFormat.parseResponse ||
      !responseFormat.createResponse || !responseFormat.formatResponseText) return;

  tool.hidden = false;

  const status = document.getElementById('review-status');
  const viewStatus = document.getElementById('view-status');
  const zeroDifferences = document.getElementById('zero-differences');
  const recordView = document.getElementById('record-view');
  const changedOnly = document.getElementById('changed-only');
  const viewActions = document.getElementById('view-actions');
  const currentViewText = document.getElementById('current-view-text');
  const printView = document.getElementById('print-view');
  const copyButton = document.getElementById('copy-current-view');
  const printButton = document.getElementById('print-current-view');
  const clearComparisonButton = document.getElementById('clear-comparison');
  const resetButton = document.getElementById('reset-handoff');
  const modeFreshButton = document.getElementById('mode-fresh');
  const modeResponseButton = document.getElementById('mode-response');
  const responseModeSection = document.getElementById('response-mode');
  const freshSections = tool.querySelectorAll('.fresh-mode');
  const responseBasisStatus = document.getElementById('response-basis-status');
  const changedFieldRows = document.getElementById('changed-field-rows');
  const taskRows = document.getElementById('task-rows');
  const addTaskButton = document.getElementById('add-task');
  const responseEvidenceInput = document.getElementById('response-evidence-request');
  const responseOwnerInput = document.getElementById('response-handoff-owner');
  const responseActionInput = document.getElementById('response-handoff-action');
  const responseFormError = document.getElementById('response-form-error');
  const generateResponseButton = document.getElementById('generate-response');
  const clearResponseButton = document.getElementById('clear-response');
  const responseStaleMessage = document.getElementById('response-stale-message');
  const responseOutputSection = document.getElementById('response-output');
  const responseOutputHeading = document.getElementById('response-output-heading');
  const generatedResponse = document.getElementById('generated-response');
  const responsePrintView = document.getElementById('response-print-view');
  const copyResponseButton = document.getElementById('copy-response');
  const printResponseButton = document.getElementById('print-response');
  const downloadResponseJsonButton = document.getElementById('download-response-json');
  const downloadResponseTextButton = document.getElementById('download-response-text');
  const editResponseButton = document.getElementById('edit-response');
  const responseFileInput = document.getElementById('response-file');
  const responseFileStatus = document.getElementById('response-file-status');
  const responseSummary = document.getElementById('response-summary');
  const clearLoadedButton = document.getElementById('clear-loaded-response');
  const startFreshButton = document.getElementById('start-fresh-review');
  const loadedResponseView = document.getElementById('loaded-response-view');
  const loadedActions = document.getElementById('loaded-actions');
  const loadedResponseText = document.getElementById('loaded-response-text');
  const loadedPrintView = document.getElementById('loaded-print-view');
  const copyLoadedButton = document.getElementById('copy-loaded-response');
  const printLoadedButton = document.getElementById('print-loaded-response');

  function makeSlot(prefix, label) {
    return {
      label,
      input: document.getElementById(prefix + '-file'),
      statusEl: document.getElementById(prefix + '-status'),
      summaryEl: document.getElementById(prefix + '-summary'),
      token: 0,
      record: null,
      state: 'empty',
      fingerprint: { state: 'not-calculated', digest: null },
      fingerprintOperation: 0,
      fingerprintEl: document.getElementById(prefix + '-fingerprint'),
      fingerprintButton: document.getElementById(prefix + '-fingerprint-button')
    };
  }

  const primarySlot = makeSlot('primary', 'Primary practice record');
  const comparisonSlot = makeSlot('comparison', 'Comparison practice record');

  let viewVersion = 0;
  let copyOperation = 0;
  let currentExportText = '';
  let currentMode = 'fresh';
  let responseBasisVersion = 0;
  let responseGeneration = 0;
  let responseCopyOperation = 0;
  let currentResponseSnapshot = null;
  let currentResponseText = '';
  let currentResponseBasisVersion = -1;
  let taskCounter = 0;
  const pendingResponseDownloadUrls = new Set();
  const loadedState = { token: 0, record: null, state: 'empty' };
  let loadedCopyOperation = 0;

  function setSlotStatus(slot, text) {
    slot.statusEl.textContent = text;
  }

  function updateSummaries() {
    primarySlot.summaryEl.textContent = primarySlot.state === 'valid'
      ? 'Primary practice record — schema version 1, 10 validated fields.'
      : primarySlot.state === 'pending'
        ? 'Primary practice record — reading…'
        : 'No primary practice record loaded.';
    comparisonSlot.summaryEl.textContent = comparisonSlot.state === 'valid'
      ? 'Comparison practice record — schema version 1, 10 validated fields.'
      : comparisonSlot.state === 'pending'
        ? 'Comparison practice record — reading…'
        : 'No comparison practice record loaded.';
  }

  function updateClearComparisonButton() {
    const hasComparisonSelection = comparisonSlot.state !== 'empty' ||
      (comparisonSlot.input.files && comparisonSlot.input.files.length > 0);
    clearComparisonButton.disabled = !hasComparisonSelection;
  }

  function makeValueBlock(label, value) {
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

  function makeRow(def, primaryValue, comparisonValue, hasComparison) {
    const row = document.createElement('div');
    row.className = hasComparison ? 'compare-row' : 'compare-row single';
    const heading = document.createElement('h3');
    heading.textContent = def.label;
    row.appendChild(heading);
    row.appendChild(makeValueBlock('Primary', primaryValue));
    if (hasComparison) row.appendChild(makeValueBlock('Comparison', comparisonValue));
    return row;
  }

  function comparisonAbsenceText() {
    if (comparisonSlot.state === 'pending') return 'Comparison is still reading — no valid comparison is included.';
    if (comparisonSlot.state === 'too-large') return 'No valid comparison is included: the comparison file was too large.';
    if (comparisonSlot.state === 'unreadable') return 'No valid comparison is included: the comparison file could not be read.';
    if (comparisonSlot.state === 'wrong-format') return 'No valid comparison is included: that file is a saved response, not a practice handoff.';
    if (comparisonSlot.state === 'invalid') return 'No valid comparison is included: the comparison file is not valid.';
    return 'No valid comparison is included: no comparison practice record was chosen.';
  }

  function buildExportText(primaryRecord, comparisonRecord, changedDefs) {
    const lines = [];
    if (comparisonRecord) {
      lines.push('Practice handoff comparison — reader-entered practice notes only');
      lines.push('This text reproduces entered values for exact comparison. It is not proof that any entry is true, approved, allocated, or verified.');
      lines.push('Changed fields: ' + changedDefs.length + ' of 10');
      if (changedOnly.checked) {
        if (changedDefs.length === 0) {
          lines.push('');
          lines.push('No field differences.');
        } else {
          changedDefs.forEach((def) => {
            lines.push('');
            lines.push(def.label + ':');
            lines.push('Primary: ' + primaryRecord.fields[def.key]);
            lines.push('Comparison: ' + comparisonRecord.fields[def.key]);
          });
        }
      } else {
        lines.push('');
        lines.push('Primary practice record');
        lines.push(format.formatNote(primaryRecord));
        lines.push('');
        lines.push('Comparison practice record');
        lines.push(format.formatNote(comparisonRecord));
      }
    } else {
      lines.push('Practice handoff review — reader-entered practice notes only');
      lines.push(format.formatNote(primaryRecord));
      lines.push('');
      lines.push(comparisonAbsenceText());
    }
    return lines.join('\n');
  }

  function rebuildView() {
    viewVersion += 1;
    copyOperation += 1;
    currentExportText = '';
    currentViewText.value = '';
    printView.textContent = '';
    viewActions.hidden = true;
    copyButton.disabled = true;
    printButton.disabled = true;

    while (recordView.firstChild) recordView.removeChild(recordView.firstChild);
    zeroDifferences.hidden = true;
    updateSummaries();
    updateClearComparisonButton();

    const primaryRecord = primarySlot.state === 'valid' ? primarySlot.record : null;
    const comparisonRecord = comparisonSlot.state === 'valid' ? comparisonSlot.record : null;

    if (!primaryRecord) {
      if (primarySlot.state === 'pending') {
        viewStatus.textContent = 'Reading primary practice record…';
      } else if (primarySlot.state === 'too-large' || primarySlot.state === 'unreadable' || primarySlot.state === 'invalid' || primarySlot.state === 'wrong-format') {
        viewStatus.textContent = 'Choose a replacement primary practice record.';
      } else if (comparisonRecord) {
        viewStatus.textContent = 'A comparison practice record is loaded, but choose a valid primary practice record to view it.';
      } else {
        viewStatus.textContent = 'Choose a primary practice record to begin.';
      }
      return;
    }

    const changedDefs = comparisonRecord
      ? format.FIELD_DEFS.filter((def) => primaryRecord.fields[def.key] !== comparisonRecord.fields[def.key])
      : [];

    if (comparisonRecord) {
      const defsToShow = changedOnly.checked ? changedDefs : format.FIELD_DEFS;
      defsToShow.forEach((def) => {
        recordView.appendChild(makeRow(def, primaryRecord.fields[def.key], comparisonRecord.fields[def.key], true));
      });
      if (changedDefs.length === 0) {
        zeroDifferences.hidden = false;
        viewStatus.textContent = 'No field differences — both valid records have exactly the same values in all 10 fields.';
      } else if (changedOnly.checked) {
        viewStatus.textContent = changedDefs.length + ' changed field' + (changedDefs.length === 1 ? '' : 's') + ' shown.';
      } else {
        viewStatus.textContent = changedDefs.length + ' of 10 fields differ.';
      }
    } else {
      format.FIELD_DEFS.forEach((def) => {
        recordView.appendChild(makeRow(def, primaryRecord.fields[def.key], null, false));
      });
      viewStatus.textContent = 'Primary practice record shown. ' + comparisonAbsenceText();
    }

    currentExportText = buildExportText(primaryRecord, comparisonRecord, changedDefs);
    currentViewText.value = currentExportText;
    printView.textContent = currentExportText;
    viewActions.hidden = currentMode !== 'fresh';
    copyButton.disabled = currentMode !== 'fresh';
    printButton.disabled = currentMode !== 'fresh';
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
    slot.fingerprintOperation += 1;
    slot.fingerprint = initialFingerprintState();
    updateFingerprintLabel(slot);
    invalidateResponseBasis();

    const file = slot.input.files && slot.input.files[0] ? slot.input.files[0] : null;
    if (!file) {
      slot.state = 'empty';
      setSlotStatus(slot, 'No file chosen.');
      rebuildView();
      refreshResponseBasis();
      status.textContent = slot.label + ' cleared.';
      return;
    }

    if (file.size > format.MAX_BYTES) {
      slot.state = 'too-large';
      setSlotStatus(slot, 'This file is too large to be a practice handoff record.');
      rebuildView();
      refreshResponseBasis();
      status.textContent = slot.label + ' file is too large.';
      return;
    }

    slot.state = 'pending';
    setSlotStatus(slot, 'Reading…');
    rebuildView();
    refreshResponseBasis();
    status.textContent = 'Reading ' + slot.label.toLowerCase() + '…';

    let text;
    try {
      text = await file.text();
    } catch {
      if (token !== slot.token) return;
      slot.state = 'unreadable';
      slot.record = null;
      setSlotStatus(slot, 'This file could not be read.');
      rebuildView();
      refreshResponseBasis();
      status.textContent = slot.label + ' could not be read.';
      return;
    }

    if (token !== slot.token) return;

    const record = format.parseRecord(text);
    if (!record) {
      if (detectedRecordType(text) === responseFormat.RECORD_TYPE) {
        slot.state = 'wrong-format';
        setSlotStatus(slot, 'This is a saved response. Choose it in the saved response file chooser below.');
      } else {
        slot.state = 'invalid';
        setSlotStatus(slot, 'This file is not a valid practice handoff record.');
      }
      slot.record = null;
      invalidateResponseBasis();
      rebuildView();
      refreshResponseBasis();
      status.textContent = slot.label + ' is not valid.';
      return;
    }

    slot.state = 'valid';
    slot.record = record;
    slot.fingerprint = initialFingerprintState();
    updateFingerprintLabel(slot);
    setSlotStatus(slot, 'Ready.');
    invalidateResponseBasis();
    rebuildView();
    refreshResponseBasis();
    status.textContent = slot.label + ' ready.';
  }

  function isCurrentView(operation, version, text, primaryRecord, comparisonRecord) {
    return operation === copyOperation &&
      version === viewVersion &&
      slotsPrimaryCurrent(primaryRecord) &&
      slotsComparisonCurrent(comparisonRecord) &&
      !viewActions.hidden &&
      currentViewText.value === text &&
      printView.textContent === text;
  }

  function slotsPrimaryCurrent(record) {
    return primarySlot.state === 'valid' && primarySlot.record === record;
  }

  function slotsComparisonCurrent(record) {
    return comparisonSlot.record === record;
  }

  function manualCopyFallback(message) {
    currentViewText.focus();
    currentViewText.select();
    status.textContent = message + ' The current view text is selected — copy it manually.';
  }

  async function copyCurrentView() {
    if (primarySlot.state !== 'valid' || !currentExportText || viewActions.hidden ||
        currentViewText.value !== currentExportText ||
        printView.textContent !== currentExportText) {
      status.textContent = 'Choose a valid primary practice record first.';
      primarySlot.input.focus();
      return;
    }

    copyOperation += 1;
    const operation = copyOperation;
    const version = viewVersion;
    const text = currentExportText;
    const primaryRecord = primarySlot.record;
    const comparisonRecord = comparisonSlot.record;

    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      if (isCurrentView(operation, version, text, primaryRecord, comparisonRecord)) {
        manualCopyFallback('Clipboard copy is unavailable.');
      }
      return;
    }

    try {
      await navigator.clipboard.writeText(text);
      if (isCurrentView(operation, version, text, primaryRecord, comparisonRecord)) {
        status.textContent = 'Current view copied.';
      }
    } catch {
      if (isCurrentView(operation, version, text, primaryRecord, comparisonRecord)) {
        manualCopyFallback('Clipboard copy was not completed.');
      }
    }
  }

  primarySlot.input.addEventListener('change', () => {
    handleSlotChange(primarySlot);
  });

  comparisonSlot.input.addEventListener('change', () => {
    handleSlotChange(comparisonSlot);
  });

  clearComparisonButton.addEventListener('click', () => {
    comparisonSlot.token += 1;
    comparisonSlot.fingerprintOperation += 1;
    comparisonSlot.fingerprint = initialFingerprintState();
    updateFingerprintLabel(comparisonSlot);
    comparisonSlot.record = null;
    comparisonSlot.state = 'empty';
    comparisonSlot.input.value = '';
    setSlotStatus(comparisonSlot, 'No file chosen.');
    invalidateResponseBasis();
    rebuildView();
    refreshResponseBasis();
    status.textContent = primarySlot.state === 'valid'
      ? 'Comparison cleared. Showing primary only.'
      : 'Comparison cleared.';
  });

  changedOnly.addEventListener('change', () => {
    rebuildView();
    status.textContent = changedOnly.checked
      ? 'Changed fields only selected.'
      : 'Showing all fields.';
  });

  copyButton.addEventListener('click', () => {
    copyCurrentView();
  });

  printButton.addEventListener('click', () => {
    if (primarySlot.state !== 'valid' || !currentExportText || viewActions.hidden ||
        currentViewText.value !== currentExportText ||
        printView.textContent !== currentExportText) {
      status.textContent = 'Choose a valid primary practice record first.';
      primarySlot.input.focus();
      return;
    }
    window.print();
  });

  resetButton.addEventListener('click', () => {
    primarySlot.token += 1;
    comparisonSlot.token += 1;
    [primarySlot, comparisonSlot].forEach((slot) => {
      slot.fingerprintOperation += 1;
      slot.fingerprint = initialFingerprintState();
      updateFingerprintLabel(slot);
      slot.record = null;
      slot.state = 'empty';
      slot.input.value = '';
      setSlotStatus(slot, 'No file chosen.');
    });
    changedOnly.checked = false;
    invalidateResponseBasis();
    clearLoadedResponseView(false);
    rebuildView();
    refreshResponseBasis();
    setMode('fresh', false);
    status.textContent = 'Page reset. Choose a primary practice record.';
  });

  function cryptoSubtleAvailable() {
    return typeof window.crypto !== 'undefined' && window.crypto !== null &&
      typeof window.crypto.subtle !== 'undefined' && window.crypto.subtle !== null &&
      typeof window.crypto.subtle.digest === 'function';
  }

  function initialFingerprintState() {
    return cryptoSubtleAvailable()
      ? { state: 'not-calculated', digest: null }
      : { state: 'unavailable', digest: null };
  }

  function updateFingerprintLabel(slot) {
    if (!slot.fingerprintEl) return;
    slot.fingerprintButton.disabled = slot.state !== 'valid';
    if (slot.fingerprint.state === 'calculated') {
      slot.fingerprintEl.textContent = 'Fingerprint: SHA-256 ' + slot.fingerprint.digest + ' (exact selected file bytes)';
    } else if (slot.fingerprint.state === 'unavailable') {
      slot.fingerprintEl.textContent = 'Fingerprint: unavailable in this browser context.';
    } else if (slot.fingerprint.state === 'failed') {
      slot.fingerprintEl.textContent = 'Fingerprint: calculation failed. The record remains usable.';
    } else {
      slot.fingerprintEl.textContent = 'Fingerprint: Not calculated.';
    }
  }

  function setControlError(input, errorEl, hintId, message) {
    errorEl.textContent = message;
    errorEl.hidden = false;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', hintId + ' ' + errorEl.id);
  }

  function clearControlError(input, errorEl, hintId) {
    errorEl.textContent = '';
    errorEl.hidden = true;
    input.removeAttribute('aria-invalid');
    input.setAttribute('aria-describedby', hintId);
  }

  function revokePendingResponseDownloads() {
    pendingResponseDownloadUrls.forEach((url) => {
      URL.revokeObjectURL(url);
    });
    pendingResponseDownloadUrls.clear();
  }

  window.addEventListener('pagehide', revokePendingResponseDownloads);
  window.addEventListener('afterprint', () => {
    delete document.body.dataset.printTarget;
  });

  function invalidateResponseOutput() {
    const hadSnapshot = Boolean(currentResponseSnapshot);
    responseGeneration += 1;
    responseCopyOperation += 1;
    currentResponseSnapshot = null;
    currentResponseText = '';
    currentResponseBasisVersion = -1;
    generatedResponse.value = '';
    responsePrintView.textContent = '';
    responseOutputSection.hidden = true;
    copyResponseButton.disabled = true;
    printResponseButton.disabled = true;
    downloadResponseJsonButton.disabled = true;
    downloadResponseTextButton.disabled = true;
    editResponseButton.disabled = true;
    if (hadSnapshot) responseStaleMessage.hidden = false;
  }

  function clearChangedRows() {
    while (changedFieldRows.firstChild) changedFieldRows.removeChild(changedFieldRows.firstChild);
  }

  function clearResponseDraftOnly() {
    invalidateResponseOutput();
    format.FIELD_DEFS.forEach((def) => {
      const checkbox = document.getElementById('response-select-' + def.key);
      const disposition = document.getElementById('response-disposition-' + def.key);
      const reference = document.getElementById('response-reference-' + def.key);
      if (checkbox) checkbox.checked = false;
      if (disposition) {
        disposition.value = '';
        disposition.disabled = true;
        clearControlError(disposition, document.getElementById('response-disposition-' + def.key + '-error'), 'response-disposition-' + def.key + '-hint');
      }
      if (reference) {
        reference.value = '';
        reference.disabled = true;
        clearControlError(reference, document.getElementById('response-reference-' + def.key + '-error'), 'response-reference-' + def.key + '-hint');
      }
    });
    while (taskRows.firstChild) taskRows.removeChild(taskRows.firstChild);
    responseEvidenceInput.value = '';
    responseOwnerInput.value = '';
    responseActionInput.value = '';
    clearControlError(responseEvidenceInput, document.getElementById('response-evidence-request-error'), 'response-evidence-request-hint');
    clearControlError(responseOwnerInput, document.getElementById('response-handoff-owner-error'), 'response-handoff-owner-hint');
    clearControlError(responseActionInput, document.getElementById('response-handoff-action-error'), 'response-handoff-action-hint');
    responseFormError.textContent = '';
    responseFormError.hidden = true;
    responseStaleMessage.hidden = true;
  }

  function invalidateResponseBasis() {
    responseBasisVersion += 1;
    clearResponseDraftOnly();
    clearChangedRows();
  }

  function buildChangedRows() {
    clearChangedRows();
    if (primarySlot.state !== 'valid' || comparisonSlot.state !== 'valid') return;
    const primaryRecord = primarySlot.record;
    const comparisonRecord = comparisonSlot.record;
    const changedDefs = format.FIELD_DEFS.filter((def) =>
      primaryRecord.fields[def.key] !== comparisonRecord.fields[def.key]);

    if (changedDefs.length === 0) {
      const note = document.createElement('p');
      note.className = 'note';
      note.textContent = 'No changed fields between the current valid records. You can still add an unresolved task.';
      changedFieldRows.appendChild(note);
      return;
    }

    changedDefs.forEach((def) => {
      const row = document.createElement('div');
      row.className = 'response-row';
      row.dataset.fieldKey = def.key;

      const selectLabel = document.createElement('label');
      selectLabel.textContent = def.label;
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.id = 'response-select-' + def.key;
      checkbox.checked = false;
      selectLabel.appendChild(checkbox);
      row.appendChild(selectLabel);
      row.appendChild(makeValueBlock('Primary', primaryRecord.fields[def.key]));
      row.appendChild(makeValueBlock('Comparison', comparisonRecord.fields[def.key]));

      const dispositionHint = document.createElement('p');
      dispositionHint.className = 'hint';
      dispositionHint.id = 'response-disposition-' + def.key + '-hint';
      dispositionHint.textContent = 'Choose a disposition only for fields you select.';
      row.appendChild(dispositionHint);
      const dispositionLabel = document.createElement('label');
      dispositionLabel.htmlFor = 'response-disposition-' + def.key;
      dispositionLabel.textContent = 'Disposition';
      row.appendChild(dispositionLabel);
      const disposition = document.createElement('select');
      disposition.id = 'response-disposition-' + def.key;
      disposition.disabled = true;
      disposition.setAttribute('aria-describedby', dispositionHint.id);
      const blankOption = document.createElement('option');
      blankOption.value = '';
      blankOption.textContent = 'Select a disposition';
      disposition.appendChild(blankOption);
      responseFormat.DISPOSITIONS.forEach((value) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value;
        disposition.appendChild(option);
      });
      row.appendChild(disposition);
      const dispositionError = document.createElement('p');
      dispositionError.className = 'error';
      dispositionError.id = 'response-disposition-' + def.key + '-error';
      dispositionError.hidden = true;
      row.appendChild(dispositionError);

      const referenceHint = document.createElement('p');
      referenceHint.className = 'hint';
      referenceHint.id = 'response-reference-' + def.key + '-hint';
      referenceHint.textContent = 'Write a precise source/page reference. Up to 240 characters.';
      row.appendChild(referenceHint);
      const referenceLabel = document.createElement('label');
      referenceLabel.htmlFor = 'response-reference-' + def.key;
      referenceLabel.textContent = 'Reference';
      row.appendChild(referenceLabel);
      const reference = document.createElement('input');
      reference.type = 'text';
      reference.id = 'response-reference-' + def.key;
      reference.maxLength = responseFormat.MAX_REFERENCE_LENGTH;
      reference.disabled = true;
      reference.setAttribute('aria-describedby', referenceHint.id);
      row.appendChild(reference);
      const referenceError = document.createElement('p');
      referenceError.className = 'error';
      referenceError.id = 'response-reference-' + def.key + '-error';
      referenceError.hidden = true;
      row.appendChild(referenceError);

      checkbox.addEventListener('change', () => {
        disposition.disabled = !checkbox.checked;
        reference.disabled = !checkbox.checked;
        if (!checkbox.checked) {
          clearControlError(disposition, dispositionError, dispositionHint.id);
          clearControlError(reference, referenceError, referenceHint.id);
        }
        invalidateResponseOutput();
      });
      disposition.addEventListener('change', () => {
        if (disposition.value) clearControlError(disposition, dispositionError, dispositionHint.id);
        invalidateResponseOutput();
      });
      reference.addEventListener('input', () => {
        if (reference.value.trim()) clearControlError(reference, referenceError, referenceHint.id);
        invalidateResponseOutput();
      });

      changedFieldRows.appendChild(row);
    });
  }

  function updateAddTaskButton() {
    addTaskButton.disabled = primarySlot.state !== 'valid' ||
      taskRows.children.length >= responseFormat.MAX_TASK_ENTRIES;
  }

  function refreshResponseBasis() {
    buildChangedRows();
    const primaryValid = primarySlot.state === 'valid';
    const comparisonValid = comparisonSlot.state === 'valid';
    [responseEvidenceInput, responseOwnerInput, responseActionInput].forEach((input) => {
      input.disabled = !primaryValid;
    });
    generateResponseButton.disabled = !primaryValid;
    clearResponseButton.disabled = !primaryValid;
    updateAddTaskButton();
    updateFingerprintLabel(primarySlot);
    updateFingerprintLabel(comparisonSlot);

    if (!primaryValid) {
      responseBasisStatus.textContent = primarySlot.state === 'pending'
        ? 'Reading primary practice record — response authoring is unavailable until it validates.'
        : 'Choose a valid primary practice record to begin a response.';
    } else if (!comparisonValid) {
      responseBasisStatus.textContent = 'Primary-only basis: you can record unresolved tasks. ' + comparisonAbsenceText();
    } else {
      const changedCount = format.FIELD_DEFS.filter((def) =>
        primarySlot.record.fields[def.key] !== comparisonSlot.record.fields[def.key]).length;
      responseBasisStatus.textContent = changedCount + ' changed field' +
        (changedCount === 1 ? '' : 's') + ' available for manual response.';
    }
  }

  function addTaskRow() {
    if (primarySlot.state !== 'valid') return;
    if (taskRows.children.length >= responseFormat.MAX_TASK_ENTRIES) {
      status.textContent = 'You can add up to five unresolved tasks.';
      return;
    }
    taskCounter += 1;
    const number = taskCounter;
    const row = document.createElement('div');
    row.className = 'task-row';
    row.dataset.taskNumber = String(number);

    const textLabel = document.createElement('label');
    textLabel.htmlFor = 'response-task-text-' + number;
    textLabel.textContent = 'Unresolved task';
    row.appendChild(textLabel);
    const textHint = document.createElement('p');
    textHint.className = 'hint';
    textHint.id = 'response-task-text-' + number + '-hint';
    textHint.textContent = 'Describe the unresolved question or task. Up to 1,500 characters.';
    row.appendChild(textHint);
    const textInput = document.createElement('textarea');
    textInput.id = 'response-task-text-' + number;
    textInput.maxLength = responseFormat.MAX_TASK_LENGTH;
    textInput.setAttribute('aria-describedby', textHint.id);
    row.appendChild(textInput);
    const textError = document.createElement('p');
    textError.className = 'error';
    textError.id = 'response-task-text-' + number + '-error';
    textError.hidden = true;
    row.appendChild(textError);

    const referenceLabel = document.createElement('label');
    referenceLabel.htmlFor = 'response-task-reference-' + number;
    referenceLabel.textContent = 'Task reference';
    row.appendChild(referenceLabel);
    const referenceHint = document.createElement('p');
    referenceHint.className = 'hint';
    referenceHint.id = 'response-task-reference-' + number + '-hint';
    referenceHint.textContent = 'Write a precise reference, or state that the source has not yet been supplied. Up to 240 characters.';
    row.appendChild(referenceHint);
    const referenceInput = document.createElement('input');
    referenceInput.type = 'text';
    referenceInput.id = 'response-task-reference-' + number;
    referenceInput.maxLength = responseFormat.MAX_REFERENCE_LENGTH;
    referenceInput.setAttribute('aria-describedby', referenceHint.id);
    row.appendChild(referenceInput);
    const referenceError = document.createElement('p');
    referenceError.className = 'error';
    referenceError.id = 'response-task-reference-' + number + '-error';
    referenceError.hidden = true;
    row.appendChild(referenceError);

    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'secondary';
    removeButton.textContent = 'Remove task';
    removeButton.setAttribute('aria-label', 'Remove unresolved task ' + number);
    removeButton.addEventListener('click', () => {
      const rows = Array.from(taskRows.children);
      const index = rows.indexOf(row);
      row.remove();
      invalidateResponseOutput();
      updateAddTaskButton();
      const remaining = Array.from(taskRows.children);
      const targetRow = remaining[Math.min(index, remaining.length - 1)];
      if (targetRow) {
        document.getElementById('response-task-text-' + targetRow.dataset.taskNumber).focus();
      } else {
        addTaskButton.focus();
      }
    });
    row.appendChild(removeButton);

    textInput.addEventListener('input', () => {
      if (textInput.value.trim()) clearControlError(textInput, textError, textHint.id);
      invalidateResponseOutput();
    });
    referenceInput.addEventListener('input', () => {
      if (referenceInput.value.trim()) clearControlError(referenceInput, referenceError, referenceHint.id);
      invalidateResponseOutput();
    });

    taskRows.appendChild(row);
    invalidateResponseOutput();
    updateAddTaskButton();
    textInput.focus();
  }

  function isCurrentResponse(operation, generation, basisVersion, snapshot, text) {
    return operation === responseCopyOperation &&
      generation === responseGeneration &&
      basisVersion === responseBasisVersion &&
      snapshot === currentResponseSnapshot &&
      generatedResponse.value === text &&
      responsePrintView.textContent === text &&
      !responseOutputSection.hidden;
  }

  function responseManualFallback(message) {
    generatedResponse.focus();
    generatedResponse.select();
    status.textContent = message + ' The generated response is selected — copy it manually.';
  }

  async function copyResponse() {
    if (!currentResponseSnapshot || !currentResponseText || responseOutputSection.hidden ||
        generatedResponse.value !== currentResponseText ||
        responsePrintView.textContent !== currentResponseText) {
      status.textContent = 'Generate a response before copying.';
      generateResponseButton.focus();
      return;
    }
    responseCopyOperation += 1;
    const operation = responseCopyOperation;
    const generation = responseGeneration;
    const basisVersion = responseBasisVersion;
    const snapshot = currentResponseSnapshot;
    const text = currentResponseText;

    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      if (isCurrentResponse(operation, generation, basisVersion, snapshot, text)) {
        responseManualFallback('Clipboard copy is unavailable.');
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      if (isCurrentResponse(operation, generation, basisVersion, snapshot, text)) {
        status.textContent = 'Response copied.';
      }
    } catch {
      if (isCurrentResponse(operation, generation, basisVersion, snapshot, text)) {
        responseManualFallback('Clipboard copy was not completed.');
      }
    }
  }

  function downloadCurrentResponse(kind) {
    if (!currentResponseSnapshot || !currentResponseText || responseOutputSection.hidden ||
        generatedResponse.value !== currentResponseText ||
        responsePrintView.textContent !== currentResponseText ||
        currentResponseBasisVersion !== responseBasisVersion ||
        !responseFormat.validateRecord(currentResponseSnapshot) ||
        responseFormat.formatResponseText(currentResponseSnapshot) !== currentResponseText) {
      status.textContent = 'Generate a response before downloading.';
      generateResponseButton.focus();
      return;
    }
    if (typeof Blob === 'undefined' || typeof URL === 'undefined' ||
        typeof URL.createObjectURL !== 'function' || typeof URL.revokeObjectURL !== 'function') {
      status.textContent = 'Download is unavailable in this browser. You can copy the response manually.';
      return;
    }
    const isJson = kind === 'json';
    const text = isJson ? responseFormat.serializeResponse(currentResponseSnapshot) : currentResponseText;
    if (text === null) {
      status.textContent = 'Generate a response before downloading.';
      generateResponseButton.focus();
      return;
    }
    const blob = new Blob([text], { type: isJson ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    pendingResponseDownloadUrls.add(url);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = isJson ? 'fern-hall-review-response.json' : 'fern-hall-review-response.txt';
    try {
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      status.textContent = isJson ? 'Response JSON download prepared.' : 'Response text download prepared.';
      setTimeout(() => {
        if (pendingResponseDownloadUrls.delete(url)) URL.revokeObjectURL(url);
      }, 1000);
    } catch {
      anchor.remove();
      if (pendingResponseDownloadUrls.delete(url)) URL.revokeObjectURL(url);
      status.textContent = 'Download could not be started in this browser. You can copy the response manually.';
    }
  }

  function snapshotFingerprint(slot) {
    if (slot.state !== 'valid') return { state: 'not-calculated', digest: null };
    return { state: slot.fingerprint.state, digest: slot.fingerprint.digest };
  }

  function generateResponse() {
    if (primarySlot.state !== 'valid') {
      status.textContent = 'Choose a valid primary practice record first.';
      primarySlot.input.focus();
      return;
    }

    const invalid = [];
    const entries = [];

    format.FIELD_DEFS.forEach((def) => {
      const checkbox = document.getElementById('response-select-' + def.key);
      if (!checkbox || !checkbox.checked) return;
      const disposition = document.getElementById('response-disposition-' + def.key);
      const reference = document.getElementById('response-reference-' + def.key);
      const dispositionError = document.getElementById('response-disposition-' + def.key + '-error');
      const referenceError = document.getElementById('response-reference-' + def.key + '-error');
      const dispositionHint = 'response-disposition-' + def.key + '-hint';
      const referenceHint = 'response-reference-' + def.key + '-hint';
      let valid = true;
      if (!responseFormat.DISPOSITIONS.includes(disposition.value)) {
        setControlError(disposition, dispositionError, dispositionHint, 'Choose a disposition for this selected field.');
        invalid.push(disposition);
        valid = false;
      } else {
        clearControlError(disposition, dispositionError, dispositionHint);
      }
      const referenceValue = reference.value.trim();
      if (!referenceValue || referenceValue.length > responseFormat.MAX_REFERENCE_LENGTH) {
        setControlError(reference, referenceError, referenceHint, 'Write a reference for this selected field.');
        invalid.push(reference);
        valid = false;
      } else {
        clearControlError(reference, referenceError, referenceHint);
      }
      if (valid) {
        entries.push({
          kind: 'changed-field',
          fieldKey: def.key,
          disposition: disposition.value,
          reference: referenceValue
        });
      }
    });

    Array.from(taskRows.children).forEach((row, index) => {
      const number = row.dataset.taskNumber;
      const textInput = document.getElementById('response-task-text-' + number);
      const referenceInput = document.getElementById('response-task-reference-' + number);
      const textError = document.getElementById('response-task-text-' + number + '-error');
      const referenceError = document.getElementById('response-task-reference-' + number + '-error');
      const textHint = 'response-task-text-' + number + '-hint';
      const referenceHint = 'response-task-reference-' + number + '-hint';
      const taskValue = textInput.value.trim();
      const referenceValue = referenceInput.value.trim();
      let valid = true;
      if (!taskValue || taskValue.length > responseFormat.MAX_TASK_LENGTH) {
        setControlError(textInput, textError, textHint, 'Write the unresolved task.');
        invalid.push(textInput);
        valid = false;
      } else {
        clearControlError(textInput, textError, textHint);
      }
      if (!referenceValue || referenceValue.length > responseFormat.MAX_REFERENCE_LENGTH) {
        setControlError(referenceInput, referenceError, referenceHint, 'Write a reference, or state that the source has not yet been supplied.');
        invalid.push(referenceInput);
        valid = false;
      } else {
        clearControlError(referenceInput, referenceError, referenceHint);
      }
      if (valid) {
        entries.push({
          kind: 'unresolved-task',
          taskId: 'task-' + (index + 1),
          task: taskValue,
          reference: referenceValue
        });
      }
    });

    const shared = [
      { input: responseEvidenceInput, error: document.getElementById('response-evidence-request-error'), hint: 'response-evidence-request-hint', label: 'Next evidence request', max: responseFormat.MAX_EVIDENCE_REQUEST_LENGTH },
      { input: responseOwnerInput, error: document.getElementById('response-handoff-owner-error'), hint: 'response-handoff-owner-hint', label: 'Proposed handoff owner', max: responseFormat.MAX_OWNER_LENGTH },
      { input: responseActionInput, error: document.getElementById('response-handoff-action-error'), hint: 'response-handoff-action-hint', label: 'Proposed handoff action', max: responseFormat.MAX_ACTION_LENGTH }
    ];
    shared.forEach((item) => {
      const value = item.input.value.trim();
      if (!value || value.length > item.max) {
        setControlError(item.input, item.error, item.hint, 'Write the ' + item.label.toLowerCase() + '.');
        invalid.push(item.input);
      } else {
        clearControlError(item.input, item.error, item.hint);
      }
    });

    if (invalid.length > 0) {
      invalidateResponseOutput();
      responseFormError.textContent = '';
      responseFormError.hidden = true;
      status.textContent = 'Please complete the response fields marked below.';
      invalid[0].focus();
      return;
    }

    if (entries.length === 0) {
      invalidateResponseOutput();
      responseFormError.textContent = 'Select at least one changed field or add an unresolved task.';
      responseFormError.hidden = false;
      status.textContent = 'Select at least one changed field or add an unresolved task.';
      const firstCheckbox = changedFieldRows.querySelector('input[type="checkbox"]');
      (firstCheckbox || addTaskButton).focus();
      return;
    }

    const record = responseFormat.createResponse({
      basis: {
        primary: format.createRecord(primarySlot.record.fields),
        comparison: comparisonSlot.state === 'valid' ? format.createRecord(comparisonSlot.record.fields) : null,
        primaryFingerprint: snapshotFingerprint(primarySlot),
        comparisonFingerprint: comparisonSlot.state === 'valid'
          ? snapshotFingerprint(comparisonSlot)
          : { state: 'not-calculated', digest: null }
      },
      entries,
      evidenceRequest: responseEvidenceInput.value.trim(),
      handoffOwner: responseOwnerInput.value.trim(),
      handoffAction: responseActionInput.value.trim()
    });

    if (!record) {
      invalidateResponseOutput();
      responseFormError.textContent = 'This response could not be generated from the current entries. Check the selected fields and references.';
      responseFormError.hidden = false;
      status.textContent = 'Response could not be generated from the current entries.';
      responseHeadingFocus();
      return;
    }

    responseGeneration += 1;
    responseCopyOperation += 1;
    currentResponseSnapshot = record;
    currentResponseText = responseFormat.formatResponseText(record);
    currentResponseBasisVersion = responseBasisVersion;
    generatedResponse.value = currentResponseText;
    responsePrintView.textContent = currentResponseText;
    responseOutputSection.hidden = currentMode !== 'fresh';
    copyResponseButton.disabled = false;
    printResponseButton.disabled = false;
    downloadResponseJsonButton.disabled = false;
    downloadResponseTextButton.disabled = false;
    editResponseButton.disabled = false;
    responseFormError.textContent = '';
    responseFormError.hidden = true;
    responseStaleMessage.hidden = true;
    status.textContent = 'Response generated from your entries.';
    responseOutputHeading.focus();
  }

  function responseHeadingFocus() {
    document.getElementById('response-heading').focus();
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
        slot.state === 'valid' && slot.record === record;
    }

    if (!cryptoSubtleAvailable()) {
      if (stillCurrent()) {
        slot.fingerprint = { state: 'unavailable', digest: null };
        updateFingerprintLabel(slot);
        status.textContent = slot.label + ' fingerprint unavailable in this browser context.';
      }
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      if (!stillCurrent()) return;
      const digestBuffer = await window.crypto.subtle.digest('SHA-256', buffer);
      if (!stillCurrent()) return;
      const hex = Array.from(new Uint8Array(digestBuffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
      slot.fingerprint = { state: 'calculated', digest: hex };
      updateFingerprintLabel(slot);
      status.textContent = slot.label + ' fingerprint calculated. Regenerate a response to include it.';
    } catch {
      if (!stillCurrent()) return;
      slot.fingerprint = { state: 'failed', digest: null };
      updateFingerprintLabel(slot);
      status.textContent = slot.label + ' fingerprint calculation failed. The record remains usable.';
    }
  }

  function loadedFingerprintText(label, fingerprint) {
    if (fingerprint.state === 'calculated') return label + ': calculated — sha256:' + fingerprint.digest;
    if (fingerprint.state === 'unavailable') return label + ': unavailable in this browser context';
    if (fingerprint.state === 'failed') return label + ': calculation failed';
    return label + ': not calculated';
  }

  function clearLoadedViewOnly() {
    while (loadedResponseView.firstChild) loadedResponseView.removeChild(loadedResponseView.firstChild);
    loadedResponseText.value = '';
    loadedPrintView.textContent = '';
    loadedActions.hidden = true;
    copyLoadedButton.disabled = true;
    printLoadedButton.disabled = true;
  }

  function clearLoadedResponseView() {
    loadedState.token += 1;
    loadedCopyOperation += 1;
    loadedState.record = null;
    loadedState.state = 'empty';
    responseFileInput.value = '';
    responseFileStatus.textContent = 'No file chosen.';
    responseSummary.textContent = 'No saved response loaded.';
    clearLoadedButton.disabled = true;
    clearLoadedViewOnly();
  }

  function appendLoadedBlock(title, value) {
    const block = document.createElement('div');
    block.className = 'loaded-block';
    const heading = document.createElement('h3');
    heading.textContent = title;
    const text = document.createElement('p');
    text.className = 'value';
    text.textContent = value;
    block.appendChild(heading);
    block.appendChild(text);
    loadedResponseView.appendChild(block);
  }

  function displayLoadedResponse(record) {
    appendLoadedBlock('Primary practice record (recorded snapshot)', format.formatNote(record.basis.primary));
    if (record.basis.comparison) {
      appendLoadedBlock('Comparison practice record (recorded snapshot)', format.formatNote(record.basis.comparison));
    } else {
      appendLoadedBlock('Comparison practice record (recorded snapshot)', 'No comparison practice record is included in the recorded basis.');
    }
    appendLoadedBlock('Fingerprint state',
      loadedFingerprintText('Primary fingerprint', record.basis.primaryFingerprint) + '\n' +
      loadedFingerprintText('Comparison fingerprint', record.basis.comparisonFingerprint));
    record.entries.forEach((entry) => {
      if (entry.kind === 'changed-field') {
        const def = format.FIELD_DEFS.find((item) => item.key === entry.fieldKey);
        appendLoadedBlock('Changed field: ' + def.label,
          'Disposition: ' + entry.disposition + '\nReference: ' + entry.reference);
      } else {
        appendLoadedBlock('Unresolved task ' + entry.taskId.slice(5),
          entry.task + '\nReference: ' + entry.reference);
      }
    });
    appendLoadedBlock('Next evidence request', record.evidenceRequest);
    appendLoadedBlock('Proposed handoff owner', record.handoffOwner);
    appendLoadedBlock('Proposed handoff action', record.handoffAction);

    const text = responseFormat.formatResponseText(record);
    loadedResponseText.value = text;
    loadedPrintView.textContent = text;
    loadedActions.hidden = false;
    copyLoadedButton.disabled = false;
    printLoadedButton.disabled = false;
  }

  async function handleResponseFileChange() {
    loadedState.token += 1;
    const token = loadedState.token;
    loadedCopyOperation += 1;
    loadedState.record = null;
    clearLoadedViewOnly();
    clearLoadedButton.disabled = true;

    const file = responseFileInput.files && responseFileInput.files[0] ? responseFileInput.files[0] : null;
    if (!file) {
      loadedState.state = 'empty';
      responseFileStatus.textContent = 'No file chosen.';
      responseSummary.textContent = 'No saved response loaded.';
      status.textContent = 'Saved response cleared.';
      return;
    }

    if (file.size > responseFormat.MAX_BYTES) {
      loadedState.state = 'too-large';
      responseFileStatus.textContent = 'This file is too large to be a practice response record.';
      responseSummary.textContent = 'No saved response loaded.';
      status.textContent = 'Saved response file is too large.';
      return;
    }

    loadedState.state = 'pending';
    responseFileStatus.textContent = 'Reading…';
    responseSummary.textContent = 'Saved practice response — reading…';
    clearLoadedButton.disabled = false;
    status.textContent = 'Reading saved response…';

    let text;
    try {
      text = await file.text();
    } catch {
      if (token !== loadedState.token) return;
      loadedState.state = 'unreadable';
      responseFileStatus.textContent = 'This file could not be read.';
      responseSummary.textContent = 'No saved response loaded.';
      status.textContent = 'Saved response could not be read.';
      return;
    }

    if (token !== loadedState.token) return;
    const record = responseFormat.parseResponse(text);
    if (!record) {
      if (detectedRecordType(text) === format.RECORD_TYPE) {
        loadedState.state = 'wrong-format';
        responseFileStatus.textContent = 'This is a practice handoff. Choose it in Primary or Comparison above.';
      } else {
        loadedState.state = 'invalid';
        responseFileStatus.textContent = 'This file is not a valid practice response record.';
      }
      responseSummary.textContent = 'No saved response loaded.';
      status.textContent = 'Saved response is not valid.';
      return;
    }

    loadedState.state = 'valid';
    loadedState.record = record;
    responseFileStatus.textContent = 'Ready.';
    responseSummary.textContent = 'Saved practice response — schema version 1, ' +
      record.entries.length + (record.entries.length === 1 ? ' entry.' : ' entries.');
    displayLoadedResponse(record);
    clearLoadedButton.disabled = false;
    status.textContent = 'Saved response ready.';
  }

  function isCurrentLoadedView(operation, token, record, text) {
    return operation === loadedCopyOperation && token === loadedState.token &&
      loadedState.state === 'valid' && loadedState.record === record &&
      !loadedActions.hidden && loadedResponseText.value === text &&
      loadedPrintView.textContent === text;
  }

  async function copyLoadedResponse() {
    if (loadedState.state !== 'valid' || !loadedState.record || loadedActions.hidden) {
      status.textContent = 'Choose a valid saved response first.';
      responseFileInput.focus();
      return;
    }
    loadedCopyOperation += 1;
    const operation = loadedCopyOperation;
    const token = loadedState.token;
    const record = loadedState.record;
    const text = loadedResponseText.value;
    if (!text || loadedPrintView.textContent !== text) {
      status.textContent = 'Choose a valid saved response first.';
      responseFileInput.focus();
      return;
    }
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      if (isCurrentLoadedView(operation, token, record, text)) {
        loadedResponseText.focus();
        loadedResponseText.select();
        status.textContent = 'Clipboard copy is unavailable. The loaded response is selected — copy it manually.';
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      if (isCurrentLoadedView(operation, token, record, text)) {
        status.textContent = 'Loaded response copied.';
      }
    } catch {
      if (isCurrentLoadedView(operation, token, record, text)) {
        loadedResponseText.focus();
        loadedResponseText.select();
        status.textContent = 'Clipboard copy was not completed. The loaded response is selected — copy it manually.';
      }
    }
  }

  function applyPrintTarget(target) {
    document.body.dataset.printTarget = target;
    window.print();
    setTimeout(() => {
      if (document.body.dataset.printTarget === target) delete document.body.dataset.printTarget;
    }, 1000);
  }

  function setMode(mode, announce) {
    const leavingFresh = currentMode === 'fresh' && mode !== 'fresh';
    const leavingResponse = currentMode === 'response' && mode !== 'response';
    currentMode = mode;
    copyOperation += 1;
    responseCopyOperation += 1;
    loadedCopyOperation += 1;
    if (leavingFresh) {
      [primarySlot, comparisonSlot].forEach((slot) => {
        slot.token += 1;
        slot.fingerprintOperation += 1;
        if (slot.state === 'pending') {
          slot.state = 'empty';
          slot.record = null;
          setSlotStatus(slot, 'No file chosen.');
        }
      });
    }
    if (leavingResponse) clearLoadedResponseView();
    freshSections.forEach((section) => {
      if (section.id === 'view-actions') {
        section.hidden = mode !== 'fresh' || !currentExportText;
      } else if (section.id === 'response-output') {
        section.hidden = mode !== 'fresh' || !currentResponseSnapshot;
      } else {
        section.hidden = mode !== 'fresh';
      }
    });
    responseModeSection.hidden = mode !== 'response';
    modeFreshButton.setAttribute('aria-pressed', String(mode === 'fresh'));
    modeResponseButton.setAttribute('aria-pressed', String(mode === 'response'));
    if (announce) {
      status.textContent = mode === 'response'
        ? 'Saved response view. Fresh review draft is hidden on this page.'
        : 'Fresh review view.';
    }
  }

  modeFreshButton.addEventListener('click', () => setMode('fresh', true));
  modeResponseButton.addEventListener('click', () => setMode('response', true));
  startFreshButton.addEventListener('click', () => setMode('fresh', true));

  primarySlot.fingerprintButton.addEventListener('click', () => {
    calculateFingerprint(primarySlot);
  });
  comparisonSlot.fingerprintButton.addEventListener('click', () => {
    calculateFingerprint(comparisonSlot);
  });

  addTaskButton.addEventListener('click', addTaskRow);

  [responseEvidenceInput, responseOwnerInput, responseActionInput].forEach((input) => {
    input.addEventListener('input', () => {
      const errorEl = document.getElementById(input.id + '-error');
      const hintId = input.id + '-hint';
      if (input.value.trim()) clearControlError(input, errorEl, hintId);
      responseStaleMessage.hidden = !currentResponseSnapshot && responseStaleMessage.hidden;
      const hadSnapshot = Boolean(currentResponseSnapshot);
      invalidateResponseOutput();
      if (hadSnapshot) responseStaleMessage.hidden = false;
    });
  });

  generateResponseButton.addEventListener('click', generateResponse);

  clearResponseButton.addEventListener('click', () => {
    clearResponseDraftOnly();
    refreshResponseBasis();
    status.textContent = 'Response cleared. Current practice records are unchanged.';
    responseHeadingFocus();
  });

  copyResponseButton.addEventListener('click', () => {
    copyResponse();
  });

  printResponseButton.addEventListener('click', () => {
    if (!currentResponseSnapshot || responseOutputSection.hidden ||
        generatedResponse.value !== currentResponseText ||
        responsePrintView.textContent !== currentResponseText ||
        currentResponseBasisVersion !== responseBasisVersion) {
      status.textContent = 'Generate a response before printing.';
      generateResponseButton.focus();
      return;
    }
    applyPrintTarget('response');
  });

  downloadResponseJsonButton.addEventListener('click', () => {
    downloadCurrentResponse('json');
  });
  downloadResponseTextButton.addEventListener('click', () => {
    downloadCurrentResponse('text');
  });

  editResponseButton.addEventListener('click', () => {
    responseCopyOperation += 1;
    const firstChecked = changedFieldRows.querySelector('input[type="checkbox"]:checked');
    const firstTask = taskRows.querySelector('textarea');
    if (firstChecked) firstChecked.focus();
    else if (firstTask) firstTask.focus();
    else responseEvidenceInput.focus();
    status.textContent = 'Edit your response entries, then generate the response again.';
  });

  responseFileInput.addEventListener('change', () => {
    handleResponseFileChange();
  });

  clearLoadedButton.addEventListener('click', () => {
    clearLoadedResponseView();
    status.textContent = 'Saved response cleared.';
  });

  copyLoadedButton.addEventListener('click', () => {
    copyLoadedResponse();
  });

  printLoadedButton.addEventListener('click', () => {
    if (loadedState.state !== 'valid' || !loadedState.record || loadedActions.hidden ||
        !loadedResponseText.value || loadedPrintView.textContent !== loadedResponseText.value) {
      status.textContent = 'Choose a valid saved response first.';
      responseFileInput.focus();
      return;
    }
    applyPrintTarget('loaded');
  });

  refreshResponseBasis();
  setMode('fresh', false);

  copyButton.disabled = true;
  printButton.disabled = true;
  updateSummaries();
  updateClearComparisonButton();
})();
