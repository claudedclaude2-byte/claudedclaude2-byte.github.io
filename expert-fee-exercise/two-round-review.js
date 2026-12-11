(() => {
  'use strict';

  const tool = document.getElementById('review-tool');
  const form = document.getElementById('review-form');
  const format = window.ReviewHandoffFormat;
  if (!tool || !form || !format || !format.createRecord || !format.serializeRecord ||
      !format.formatNote || !format.validateRecord) return;

  tool.hidden = false;

  const status = document.getElementById('review-status');
  const staleMessage = document.getElementById('stale-message');
  const noteSection = document.getElementById('note-section');
  const generatedNote = document.getElementById('generated-note');
  const printNote = document.getElementById('print-note');
  const generateButton = document.getElementById('generate-note');
  const resetButton = document.getElementById('reset-review');
  const copyButton = document.getElementById('copy-note');
  const printButton = document.getElementById('print-note-button');
  const downloadJsonButton = document.getElementById('download-json');
  const downloadNoteButton = document.getElementById('download-note');
  const editButton = document.getElementById('edit-note');
  const noteHeading = document.getElementById('note-heading');

  const fieldDefinitions = [
    ['earlier-point', 'Earlier as-of date or point'],
    ['earlier-observation', 'Earlier observation'],
    ['earlier-citation', 'Earlier source/page citation'],
    ['later-point', 'Later date or point'],
    ['later-observation', 'Later observation'],
    ['later-citation', 'Later source/page citation'],
    ['remaining-uncertainty', 'Remaining uncertainty'],
    ['evidence-request', 'Next evidence request'],
    ['handoff-owner', 'Proposed handoff owner'],
    ['handoff-action', 'Proposed handoff action']
  ];

  const fields = fieldDefinitions.map(([id, label]) => ({
    id,
    label,
    input: document.getElementById(id),
    error: document.getElementById(id + '-error')
  })).filter((field) => field.input && field.error);

  let hasCurrentNote = false;
  let noteVersion = 0;
  let copyOperation = 0;
  let currentSnapshot = null;
  let currentNoteText = '';
  const pendingDownloadUrls = new Set();

  function revokePendingDownloads() {
    pendingDownloadUrls.forEach((url) => {
      URL.revokeObjectURL(url);
    });
    pendingDownloadUrls.clear();
  }

  window.addEventListener('pagehide', revokePendingDownloads);

  function setError(field, message) {
    field.error.textContent = message;
    field.error.hidden = false;
    field.input.setAttribute('aria-invalid', 'true');
    field.input.setAttribute('aria-describedby', field.id + '-hint ' + field.id + '-error');
  }

  function clearError(field) {
    field.error.textContent = '';
    field.error.hidden = true;
    field.input.removeAttribute('aria-invalid');
    field.input.setAttribute('aria-describedby', field.id + '-hint');
  }

  function isCurrentNote(operation, version, noteText) {
    return operation === copyOperation &&
      version === noteVersion &&
      hasCurrentNote &&
      !noteSection.hidden &&
      generatedNote.value === noteText &&
      printNote.textContent === noteText;
  }

  function invalidateNote() {
    const hadCurrentNote = hasCurrentNote;
    hasCurrentNote = false;
    noteVersion += 1;
    copyOperation += 1;
    currentSnapshot = null;
    currentNoteText = '';
    generatedNote.value = '';
    printNote.textContent = '';
    noteSection.hidden = true;
    copyButton.disabled = true;
    printButton.disabled = true;
    downloadJsonButton.disabled = true;
    downloadNoteButton.disabled = true;
    editButton.disabled = true;
    if (hadCurrentNote) {
      staleMessage.hidden = false;
      status.textContent = 'Entries changed. Generate the note again.';
    }
  }

  function manualCopyFallback(message) {
    generatedNote.focus();
    generatedNote.select();
    status.textContent = message + ' The note is selected — copy it manually.';
  }

  function downloadCurrent(kind) {
    if (!hasCurrentNote || noteSection.hidden || !currentSnapshot ||
        !format.validateRecord(currentSnapshot) ||
        generatedNote.value !== currentNoteText ||
        printNote.textContent !== currentNoteText ||
        format.formatNote(currentSnapshot) !== currentNoteText) {
      status.textContent = 'Generate a note before downloading.';
      generateButton.focus();
      return;
    }

    if (typeof Blob === 'undefined' || typeof URL === 'undefined' ||
        typeof URL.createObjectURL !== 'function' ||
        typeof URL.revokeObjectURL !== 'function') {
      status.textContent = 'Download is unavailable in this browser. You can copy the note manually.';
      return;
    }

    const isJson = kind === 'json';
    const text = isJson ? format.serializeRecord(currentSnapshot) : currentNoteText;
    if (text === null) {
      status.textContent = 'Generate a note before downloading.';
      generateButton.focus();
      return;
    }

    const blob = new Blob([text], { type: isJson ? 'application/json;charset=utf-8' : 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    pendingDownloadUrls.add(url);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = isJson ? 'fern-hall-review-draft.json' : 'fern-hall-review-note.txt';
    try {
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      status.textContent = isJson ? 'Handoff JSON download prepared.' : 'Note text download prepared.';
      setTimeout(() => {
        if (pendingDownloadUrls.delete(url)) URL.revokeObjectURL(url);
      }, 1000);
    } catch {
      anchor.remove();
      if (pendingDownloadUrls.delete(url)) URL.revokeObjectURL(url);
      status.textContent = 'Download could not be started in this browser. You can copy the note manually.';
    }
  }

  async function copyNote() {
    if (!hasCurrentNote || !generatedNote.value || noteSection.hidden ||
        printNote.textContent !== generatedNote.value) {
      status.textContent = 'Generate a note before copying.';
      generateButton.focus();
      return;
    }

    copyOperation += 1;
    const operation = copyOperation;
    const version = noteVersion;
    const noteText = generatedNote.value;

    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      if (isCurrentNote(operation, version, noteText)) {
        manualCopyFallback('Clipboard copy is unavailable.');
      }
      return;
    }

    try {
      await navigator.clipboard.writeText(noteText);
      if (isCurrentNote(operation, version, noteText)) {
        status.textContent = 'Note copied.';
      }
    } catch {
      if (isCurrentNote(operation, version, noteText)) {
        manualCopyFallback('Clipboard copy was not completed.');
      }
    }
  }

  fields.forEach((field) => {
    field.input.addEventListener('input', () => {
      if (field.input.value.trim()) clearError(field);
      invalidateNote();
    });
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
  });

  generateButton.addEventListener('click', () => {
    const values = {};
    let firstInvalid = null;
    let invalidCount = 0;

    fields.forEach((field) => {
      const value = field.input.value.trim();
      values[field.id] = value;
      if (!value) {
        setError(field, field.label + ' is required.');
        invalidCount += 1;
        if (!firstInvalid) firstInvalid = field;
      } else if (value.length > format.MAX_LENGTHS[field.id]) {
        setError(field, field.label + ' is too long (up to ' + format.MAX_LENGTHS[field.id] + ' characters).');
        invalidCount += 1;
        if (!firstInvalid) firstInvalid = field;
      } else {
        clearError(field);
      }
    });

    if (firstInvalid) {
      hasCurrentNote = false;
      noteVersion += 1;
      copyOperation += 1;
      currentSnapshot = null;
      currentNoteText = '';
      generatedNote.value = '';
      printNote.textContent = '';
      noteSection.hidden = true;
      copyButton.disabled = true;
      printButton.disabled = true;
      downloadJsonButton.disabled = true;
      downloadNoteButton.disabled = true;
      editButton.disabled = true;
      staleMessage.hidden = true;
      status.textContent = invalidCount === 1
        ? 'Please complete the required field marked below.'
        : 'Please complete the ' + invalidCount + ' required fields marked below.';
      firstInvalid.input.focus();
      return;
    }

    const snapshot = format.createRecord(values);
    const note = snapshot ? format.formatNote(snapshot) : null;
    if (!snapshot || note === null) {
      hasCurrentNote = false;
      noteVersion += 1;
      copyOperation += 1;
      currentSnapshot = null;
      currentNoteText = '';
      generatedNote.value = '';
      printNote.textContent = '';
      noteSection.hidden = true;
      copyButton.disabled = true;
      printButton.disabled = true;
      downloadJsonButton.disabled = true;
      downloadNoteButton.disabled = true;
      editButton.disabled = true;
      staleMessage.hidden = true;
      status.textContent = 'Please check your entries and generate the note again.';
      fields[0].input.focus();
      return;
    }

    noteVersion += 1;
    copyOperation += 1;
    currentSnapshot = snapshot;
    currentNoteText = note;
    generatedNote.value = note;
    printNote.textContent = note;
    noteSection.hidden = false;
    copyButton.disabled = false;
    printButton.disabled = false;
    downloadJsonButton.disabled = false;
    downloadNoteButton.disabled = false;
    editButton.disabled = false;
    hasCurrentNote = true;
    staleMessage.hidden = true;
    status.textContent = 'Note generated from your entries.';
    noteHeading.focus();
  });

  copyButton.addEventListener('click', () => {
    copyNote();
  });

  printButton.addEventListener('click', () => {
    if (!hasCurrentNote || noteSection.hidden || !generatedNote.value ||
        printNote.textContent !== generatedNote.value) {
      status.textContent = 'Generate a note before printing.';
      generateButton.focus();
      return;
    }
    window.print();
  });

  downloadJsonButton.addEventListener('click', () => {
    downloadCurrent('json');
  });

  downloadNoteButton.addEventListener('click', () => {
    downloadCurrent('text');
  });

  editButton.addEventListener('click', () => {
    copyOperation += 1;
    fields[0].input.focus();
    status.textContent = 'Edit your entries, then generate the note again.';
  });

  resetButton.addEventListener('click', () => {
    fields.forEach((field) => {
      field.input.value = '';
      clearError(field);
    });
    generatedNote.value = '';
    printNote.textContent = '';
    noteSection.hidden = true;
    copyButton.disabled = true;
    printButton.disabled = true;
    downloadJsonButton.disabled = true;
    downloadNoteButton.disabled = true;
    editButton.disabled = true;
    hasCurrentNote = false;
    currentSnapshot = null;
    currentNoteText = '';
    noteVersion += 1;
    copyOperation += 1;
    revokePendingDownloads();
    staleMessage.hidden = true;
    status.textContent = 'Form cleared.';
    fields[0].input.focus();
  });

  copyButton.disabled = true;
  printButton.disabled = true;
  downloadJsonButton.disabled = true;
  downloadNoteButton.disabled = true;
  editButton.disabled = true;
})();
