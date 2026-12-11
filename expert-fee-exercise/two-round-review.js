(() => {
  'use strict';

  const tool = document.getElementById('review-tool');
  const form = document.getElementById('review-form');
  if (!tool || !form) return;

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
    generatedNote.value = '';
    printNote.textContent = '';
    noteSection.hidden = true;
    copyButton.disabled = true;
    printButton.disabled = true;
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
      } else {
        clearError(field);
      }
    });

    if (firstInvalid) {
      hasCurrentNote = false;
      noteVersion += 1;
      copyOperation += 1;
      generatedNote.value = '';
      printNote.textContent = '';
      noteSection.hidden = true;
      copyButton.disabled = true;
      printButton.disabled = true;
      editButton.disabled = true;
      staleMessage.hidden = true;
      status.textContent = invalidCount === 1
        ? 'Please complete the required field marked below.'
        : 'Please complete the ' + invalidCount + ' required fields marked below.';
      firstInvalid.input.focus();
      return;
    }

    const lines = [
      'Two-round review note — fictional practice',
      'This note reflects only the entries below. It is not a worked answer or a verification of those entries.',
      '',
      'Earlier as-of date or point: ' + values['earlier-point'],
      'Earlier observation: ' + values['earlier-observation'],
      'Earlier source/page citation: ' + values['earlier-citation'],
      '',
      'Later date or point: ' + values['later-point'],
      'Later observation: ' + values['later-observation'],
      'Later source/page citation: ' + values['later-citation'],
      '',
      'Remaining uncertainty: ' + values['remaining-uncertainty'],
      'Next evidence request: ' + values['evidence-request'],
      'Proposed handoff owner: ' + values['handoff-owner'],
      'Proposed handoff action: ' + values['handoff-action']
    ];

    const note = lines.join('\n');
    noteVersion += 1;
    copyOperation += 1;
    generatedNote.value = note;
    printNote.textContent = note;
    noteSection.hidden = false;
    copyButton.disabled = false;
    printButton.disabled = false;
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
    editButton.disabled = true;
    hasCurrentNote = false;
    noteVersion += 1;
    copyOperation += 1;
    staleMessage.hidden = true;
    status.textContent = 'Form cleared.';
    fields[0].input.focus();
  });

  copyButton.disabled = true;
  printButton.disabled = true;
  editButton.disabled = true;
})();
