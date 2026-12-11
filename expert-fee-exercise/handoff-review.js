(() => {
  'use strict';

  const tool = document.getElementById('handoff-tool');
  const format = window.ReviewHandoffFormat;
  if (!tool || !format || !format.parseRecord || !format.formatNote || !format.validateRecord) return;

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

  function makeSlot(prefix, label) {
    return {
      label,
      input: document.getElementById(prefix + '-file'),
      statusEl: document.getElementById(prefix + '-status'),
      summaryEl: document.getElementById(prefix + '-summary'),
      token: 0,
      record: null,
      state: 'empty'
    };
  }

  const primarySlot = makeSlot('primary', 'Primary practice record');
  const comparisonSlot = makeSlot('comparison', 'Comparison practice record');

  let viewVersion = 0;
  let copyOperation = 0;
  let currentExportText = '';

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
      } else if (primarySlot.state === 'too-large' || primarySlot.state === 'unreadable' || primarySlot.state === 'invalid') {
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
    viewActions.hidden = false;
    copyButton.disabled = false;
    printButton.disabled = false;
  }

  async function handleSlotChange(slot) {
    slot.token += 1;
    const token = slot.token;
    slot.record = null;

    const file = slot.input.files && slot.input.files[0] ? slot.input.files[0] : null;
    if (!file) {
      slot.state = 'empty';
      setSlotStatus(slot, 'No file chosen.');
      rebuildView();
      status.textContent = slot.label + ' cleared.';
      return;
    }

    if (file.size > format.MAX_BYTES) {
      slot.state = 'too-large';
      setSlotStatus(slot, 'This file is too large to be a practice handoff record.');
      rebuildView();
      status.textContent = slot.label + ' file is too large.';
      return;
    }

    slot.state = 'pending';
    setSlotStatus(slot, 'Reading…');
    rebuildView();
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
      status.textContent = slot.label + ' could not be read.';
      return;
    }

    if (token !== slot.token) return;

    const record = format.parseRecord(text);
    if (!record) {
      slot.state = 'invalid';
      slot.record = null;
      setSlotStatus(slot, 'This file is not a valid practice handoff record.');
      rebuildView();
      status.textContent = slot.label + ' is not valid.';
      return;
    }

    slot.state = 'valid';
    slot.record = record;
    setSlotStatus(slot, 'Ready.');
    rebuildView();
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
    comparisonSlot.record = null;
    comparisonSlot.state = 'empty';
    comparisonSlot.input.value = '';
    setSlotStatus(comparisonSlot, 'No file chosen.');
    rebuildView();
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
      slot.record = null;
      slot.state = 'empty';
      slot.input.value = '';
      setSlotStatus(slot, 'No file chosen.');
    });
    changedOnly.checked = false;
    rebuildView();
    status.textContent = 'Page reset. Choose a primary practice record.';
  });

  copyButton.disabled = true;
  printButton.disabled = true;
  updateSummaries();
  updateClearComparisonButton();
})();
