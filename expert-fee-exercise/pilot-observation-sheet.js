(() => {
  'use strict';

  const MAX_MINUTES = 10080;
  const TIME_PATTERN = /^(?:\d+(?:\.\d*)?|\.\d+)$/;
  const SOURCE_LABELS = {
    'self-report-operator': 'Self-report by operator',
    'reviewer-observation': 'Observation by reviewer',
    'supplier-demonstration': 'Supplier demonstration notes'
  };
  const OUTCOME_LABELS = {
    'not-attempted': 'Not attempted',
    'attempted-not-completed': 'Attempted but not completed',
    'completed-reported': 'Completed according to the person',
    'unable-determine': 'Unable to determine'
  };
  const TIME_SOURCE_LABELS = {
    'participant-estimate': 'Participant estimate',
    'reviewer-timed': 'Reviewer timed observation',
    'other-described': 'Other described method'
  };
  const ASSISTANCE_LABELS = {
    '': 'Not recorded',
    'no-assistance': 'No assistance reported',
    'assistance-used': 'Assistance used'
  };
  const SOURCE_USE_LABELS = {
    '': 'Unrecorded',
    'not-opened': 'Not opened',
    'opened-reported': 'Opened as reported',
    'opened-observed': 'Opened and observed by the recorder'
  };
  const SOURCE_RECORDS = [
    ['record-a', 'Record A · page 1'],
    ['record-b', 'Record B · page 1'],
    ['record-c', 'Record C · page 1'],
    ['record-d', 'Record D · page 1']
  ];
  const COMPARE_RESULT_LABELS = {
    '': 'Unrecorded',
    'not-run': 'Not run',
    'exact-match-reported': 'Exact match reported',
    'mismatch-reported': 'Mismatch reported',
    'mixed-results': 'Mixed results',
    'unable-determine': 'Unable to determine'
  };
  const STOP_LABELS = {
    '': 'Unrecorded',
    'still-in-progress': 'Still in progress',
    'stopped-by-choice': 'Stopped by choice',
    'stopped-by-difficulty': 'Stopped by difficulty',
    'finished-scope': 'Finished the intended scope as reported'
  };

  function parseTimeValue(raw) {
    if (typeof raw !== 'string') return { ok: false };
    const text = raw.trim();
    if (!TIME_PATTERN.test(text)) return { ok: false };
    const value = Number(text);
    if (!Number.isFinite(value) || value < 0 || value > MAX_MINUTES) return { ok: false };
    return { ok: true, value, text };
  }

  function stageHasDetail(stage) {
    return Boolean(stage.observation || stage.difficulty || stage.reference || stage.timeText ||
      stage.timeSource || stage.timeMethod || stage.assistance || stage.assistanceDetail || stage.effort);
  }

  function validateTimeFields(timeText, timeSource, timeMethod, prefix, errorKeys) {
    if (!timeText) return;
    const base = prefix.endsWith('-') ? prefix.slice(0, -1) : prefix;
    const parsed = parseTimeValue(timeText);
    if (!parsed.ok) {
      errorKeys.push(base + '-time');
      return;
    }
    if (!timeSource) errorKeys.push(base + '-time-source');
    if (timeSource === 'other-described' && !timeMethod) errorKeys.push(base + '-time-method');
  }

  function validateObservationData(data) {
    const errorKeys = [];
    if (!data || !SOURCE_LABELS[data.sourceRole]) errorKeys.push('observation-source');

    let recordedCount = 0;
    (data.stages || []).forEach((stage, index) => {
      const prefix = 'stage' + (index + 1) + '-';
      if (stage.outcome) recordedCount += 1;
      if (!stage.outcome && stageHasDetail(stage)) errorKeys.push(prefix + 'outcome');
      if ((stage.outcome === 'attempted-not-completed' || stage.outcome === 'completed-reported') &&
          !stage.observation) {
        errorKeys.push(prefix + 'observation');
      }
      validateTimeFields(stage.timeText, stage.timeSource, stage.timeMethod, prefix, errorKeys);
      if (stage.assistance === 'assistance-used' && !stage.assistanceDetail) {
        errorKeys.push(prefix + 'assistance-detail');
      }
    });

    const sourceUse = data.sourceUse || {};
    SOURCE_RECORDS.forEach(([recordId]) => {
      if (!(sourceUse[recordId] in SOURCE_USE_LABELS)) errorKeys.push('source-use-' + recordId);
    });

    [['recipient', data.comparisons && data.comparisons.recipient, 'stage4'],
     ['sender', data.comparisons && data.comparisons.sender, 'stage5']].forEach(([, comparison, prefix]) => {
      if (!comparison) return;
      if (!(comparison.result in COMPARE_RESULT_LABELS)) errorKeys.push(prefix + '-compare-result');
      if (['exact-match-reported', 'mismatch-reported', 'mixed-results'].includes(comparison.result) &&
          !comparison.detail) {
        errorKeys.push(prefix + '-compare-detail');
      }
    });

    if (data.stop) {
      if (!(data.stop.state in STOP_LABELS)) errorKeys.push('run-stop-state');
      if (data.stop.state && !data.stop.location) errorKeys.push('run-stop-location');
      if (data.stop.state === 'stopped-by-difficulty' && !data.stop.reason) {
        errorKeys.push('run-stop-reason');
      }
    }

    if (data.baseline && data.baseline.state === 'described') {
      if (!data.baseline.task) errorKeys.push('baseline-task');
      if (!data.baseline.source) errorKeys.push('baseline-source');
      validateTimeFields(data.baseline.timeText, data.baseline.timeSource, data.baseline.timeMethod, 'baseline', errorKeys);
    }

    if (recordedCount === 0) errorKeys.push('observation-form');
    return { valid: errorKeys.length === 0, errorKeys };
  }

  function timeLine(label, timeText, timeSource, timeMethod) {
    if (!timeText) return label + ': Not measured';
    const source = TIME_SOURCE_LABELS[timeSource] || timeSource;
    const method = timeSource === 'other-described' && timeMethod ? ' — ' + timeMethod : '';
    return label + ': ' + timeText + ' minutes (' + source + method + ')';
  }

  function buildObservationText(data) {
    const recorded = data.stages.filter((stage) => Boolean(stage.outcome)).length;
    const attempted = data.stages.filter((stage) => stage.outcome === 'attempted-not-completed').length;
    const completed = data.stages.filter((stage) => stage.outcome === 'completed-reported').length;

    const lines = [
      'Fern Hall practice observation note — fictional rehearsal',
      'Format: fern-hall-observation-text v1',
      'Entries are supplied by the person recording them and are not independently verified. This note is not a score, acceptance certificate, or proof of usefulness.',
      'Sample size: one rehearsal entry (this sheet). No firm or participant count beyond the person completing this sheet is recorded.',
      'Recorded stages: ' + recorded + ' of 5 prompts. Attempted but not completed (as reported): ' + attempted +
        '. Completed according to the person: ' + completed + '. These counts are not a score.',
      'Observation source: ' + SOURCE_LABELS[data.sourceRole],
      'Environment: ' + (data.environmentNote || 'Not supplied'),
      'Prior exposure/order: ' + (data.priorExposure || 'Not recorded'),
      'Source use (as reported; link activation alone is not evidence of reading): ' +
        SOURCE_RECORDS.map(([recordId, label]) =>
          label + ': ' + SOURCE_USE_LABELS[(data.sourceUse && data.sourceUse[recordId]) || '']).join('; ')
    ];

    if (data.sourceRole === 'supplier-demonstration') {
      lines.push('Supplier demonstration notes are not an independent firm evaluation.');
    }

    data.stages.forEach((stage, index) => {
      lines.push('');
      lines.push('Stage ' + (index + 1) + ' of 5');
      if (!stage.outcome) {
        lines.push('Outcome: Unrecorded');
        return;
      }
      lines.push('Outcome: ' + OUTCOME_LABELS[stage.outcome]);
      if (stage.outcome === 'attempted-not-completed' || stage.outcome === 'completed-reported') {
        lines.push('Observation: ' + stage.observation);
      } else if (stage.observation) {
        lines.push('Observation: ' + stage.observation);
      }
      if (stage.difficulty) lines.push('Trouble, omission, or correction: ' + stage.difficulty);
      if (stage.reference) {
        lines.push('Reference: ' + stage.reference);
      } else if (stage.outcome === 'attempted-not-completed' || stage.outcome === 'completed-reported') {
        lines.push('Reference: Not supplied');
      }
      lines.push(timeLine('Active time', stage.timeText, stage.timeSource, stage.timeMethod));
      lines.push('Assistance: ' + ASSISTANCE_LABELS[stage.assistance] +
        (stage.assistance === 'assistance-used' ? ' — ' + stage.assistanceDetail : ''));
      if (stage.effort) lines.push('Effort note: ' + stage.effort);
      if (index === 3 && data.comparisons && data.comparisons.recipient) {
        lines.push('Recipient comparison result (as reported): ' +
          COMPARE_RESULT_LABELS[data.comparisons.recipient.result || ''] +
          (data.comparisons.recipient.detail ? ' — ' + data.comparisons.recipient.detail : ''));
      }
      if (index === 4 && data.comparisons && data.comparisons.sender) {
        lines.push('Sender comparison result (as reported): ' +
          COMPARE_RESULT_LABELS[data.comparisons.sender.result || ''] +
          (data.comparisons.sender.detail ? ' — ' + data.comparisons.sender.detail : ''));
      }
    });

    if (data.stop) {
      lines.push('');
      lines.push('Run stop (as reported): ' + STOP_LABELS[data.stop.state || ''] +
        (data.stop.location ? ' at ' + data.stop.location : '') +
        (data.stop.reason ? '; reason: ' + data.stop.reason : ''));
    }

    lines.push('');
    lines.push('Baseline and comparison limitation:');
    if (data.baseline && data.baseline.state === 'described') {
      lines.push('Baseline described by the person: ' + data.baseline.task);
      lines.push('Baseline source: ' + data.baseline.source);
      lines.push(timeLine('Baseline time', data.baseline.timeText, data.baseline.timeSource, data.baseline.timeMethod));
      lines.push('No time saving or improvement percentage is calculated from these entries.');
    } else {
      lines.push('No comparable baseline recorded — comparative benefit is unmeasured.');
    }

    lines.push('');
    lines.push('Reflection');
    lines.push('Useful again: ' + (data.reflection.useful || 'Not recorded'));
    lines.push('Prevented progress: ' + (data.reflection.prevented || 'Not recorded'));
    lines.push('Next change or further observation: ' + (data.reflection.nextChange || 'Not recorded'));
    lines.push('Proposed next-action owner (generic role): ' + (data.reflection.nextOwner || 'Not recorded'));
    lines.push('');
    lines.push('Limitations: one rehearsal entry only; blank means unrecorded and blank time means Not measured; reported completion is not independently observed unless the declared source says so; schema/field completion is not acceptance, payment, or truth. Sharing a saved note is manual and voluntary.');
    return lines.join('\n');
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { MAX_MINUTES, parseTimeValue, validateObservationData, buildObservationText };
  }
  if (typeof document === 'undefined') return;

  const tool = document.getElementById('observation-tool');
  if (!tool) return;
  tool.hidden = false;

  const status = document.getElementById('observation-status');
  const staleMessage = document.getElementById('observation-stale-message');
  const formError = document.getElementById('observation-form-error');
  const generateButton = document.getElementById('generate-observation');
  const resetButton = document.getElementById('reset-observation');
  const outputSection = document.getElementById('observation-output');
  const outputHeading = document.getElementById('observation-output-heading');
  const generatedText = document.getElementById('generated-observation');
  const printView = document.getElementById('observation-print-view');
  const downloadButton = document.getElementById('download-observation');
  const copyButton = document.getElementById('copy-observation');
  const printButton = document.getElementById('print-observation');
  const editButton = document.getElementById('edit-observation');
  const baselineState = document.getElementById('baseline-state');
  const baselineFields = document.getElementById('baseline-fields');

  let generation = 0;
  let copyOperation = 0;
  let currentText = '';
  let currentGeneration = -1;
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

  function el(id) {
    return document.getElementById(id);
  }

  function trimmed(id) {
    const input = el(id);
    return input ? input.value.trim() : '';
  }

  function setError(input, message) {
    const errorEl = el(input.id + '-error');
    if (!errorEl) return;
    errorEl.textContent = message;
    errorEl.hidden = false;
    input.setAttribute('aria-invalid', 'true');
    const hint = el(input.id + '-hint');
    input.setAttribute('aria-describedby', (hint ? hint.id + ' ' : '') + errorEl.id);
  }

  function clearError(input) {
    const errorEl = el(input.id + '-error');
    if (errorEl) {
      errorEl.textContent = '';
      errorEl.hidden = true;
    }
    input.removeAttribute('aria-invalid');
    const hint = el(input.id + '-hint');
    if (hint) input.setAttribute('aria-describedby', hint.id);
    else input.removeAttribute('aria-describedby');
  }

  function clearAllErrors() {
    tool.querySelectorAll('input, select, textarea').forEach((input) => {
      const errorEl = el(input.id + '-error');
      if (errorEl) {
        errorEl.textContent = '';
        errorEl.hidden = true;
      }
      input.removeAttribute('aria-invalid');
      const hint = el(input.id + '-hint');
      if (hint) input.setAttribute('aria-describedby', hint.id);
    });
    formError.textContent = '';
    formError.hidden = true;
  }

  function errorMessageFor(key) {
    if (key === 'observation-source') return 'Choose the observation source.';
    if (key === 'observation-form') return 'Select at least one stage outcome.';
    if (key.endsWith('-outcome')) return 'Choose an outcome for the stage notes you entered.';
    if (key.endsWith('-observation')) return 'Write a concrete observation for this attempted or completed stage.';
    if (key.endsWith('-time')) return 'Enter a nonnegative decimal number of minutes, up to 10080, or leave blank for Not measured.';
    if (key.endsWith('-time-source')) return 'Choose the timing source for the entered time.';
    if (key.endsWith('-time-method')) return 'Describe the timing method.';
    if (key.endsWith('-assistance-detail')) return 'Describe the assistance used.';
    if (key.endsWith('-compare-detail')) return 'Describe what was compared and the result dimension.';
    if (key === 'run-stop-location') return 'State the stage or prompt where the run ended.';
    if (key === 'run-stop-reason') return 'Give a useful reason for stopping by difficulty.';
    if (key === 'baseline-task') return 'Describe the same baseline task and criteria.';
    if (key === 'baseline-source') return 'State the source of the baseline description or timing.';
    return 'Please complete this field.';
  }

  function invalidateOutput() {
    const hadText = Boolean(currentText);
    generation += 1;
    copyOperation += 1;
    currentText = '';
    currentGeneration = -1;
    generatedText.value = '';
    printView.textContent = '';
    outputSection.hidden = true;
    downloadButton.disabled = true;
    copyButton.disabled = true;
    printButton.disabled = true;
    editButton.disabled = true;
    if (hadText) staleMessage.hidden = false;
  }

  function collectData() {
    const stages = [1, 2, 3, 4, 5].map((n) => ({
      outcome: trimmed('stage' + n + '-outcome'),
      observation: trimmed('stage' + n + '-observation'),
      difficulty: trimmed('stage' + n + '-difficulty'),
      reference: trimmed('stage' + n + '-reference'),
      timeText: trimmed('stage' + n + '-time'),
      timeSource: trimmed('stage' + n + '-time-source'),
      timeMethod: trimmed('stage' + n + '-time-method'),
      assistance: trimmed('stage' + n + '-assistance'),
      assistanceDetail: trimmed('stage' + n + '-assistance-detail'),
      effort: trimmed('stage' + n + '-effort')
    }));
    return {
      sourceRole: trimmed('observation-source'),
      environmentNote: trimmed('environment-note'),
      priorExposure: trimmed('prior-exposure-note'),
      sourceUse: {
        'record-a': trimmed('source-use-record-a'),
        'record-b': trimmed('source-use-record-b'),
        'record-c': trimmed('source-use-record-c'),
        'record-d': trimmed('source-use-record-d')
      },
      comparisons: {
        recipient: {
          result: trimmed('stage4-compare-result'),
          detail: trimmed('stage4-compare-detail')
        },
        sender: {
          result: trimmed('stage5-compare-result'),
          detail: trimmed('stage5-compare-detail')
        }
      },
      stop: {
        state: trimmed('run-stop-state'),
        location: trimmed('run-stop-location'),
        reason: trimmed('run-stop-reason')
      },
      stages,
      baseline: {
        state: trimmed('baseline-state') || 'none',
        task: trimmed('baseline-task'),
        source: trimmed('baseline-source'),
        timeText: trimmed('baseline-time'),
        timeSource: trimmed('baseline-time-source'),
        timeMethod: trimmed('baseline-time-method')
      },
      reflection: {
        useful: trimmed('reflection-useful'),
        prevented: trimmed('reflection-prevented'),
        nextChange: trimmed('reflection-next-change'),
        nextOwner: trimmed('reflection-next-owner')
      }
    };
  }

  function isCurrent(operation, gen, text) {
    return operation === copyOperation && gen === generation &&
      gen === currentGeneration && generatedText.value === text &&
      printView.textContent === text && !outputSection.hidden;
  }

  async function copyNote() {
    if (!currentText || outputSection.hidden || generatedText.value !== currentText ||
        printView.textContent !== currentText) {
      status.textContent = 'Generate an observation note before copying.';
      generateButton.focus();
      return;
    }
    copyOperation += 1;
    const operation = copyOperation;
    const gen = generation;
    const text = currentText;
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
      if (isCurrent(operation, gen, text)) {
        generatedText.focus();
        generatedText.select();
        status.textContent = 'Clipboard copy is unavailable. The note is selected — copy it manually.';
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      if (isCurrent(operation, gen, text)) status.textContent = 'Observation note copied.';
    } catch {
      if (isCurrent(operation, gen, text)) {
        generatedText.focus();
        generatedText.select();
        status.textContent = 'Clipboard copy was not completed. The note is selected — copy it manually.';
      }
    }
  }

  function downloadNote() {
    if (!currentText || outputSection.hidden || generatedText.value !== currentText ||
        printView.textContent !== currentText || currentGeneration !== generation) {
      status.textContent = 'Generate an observation note before downloading.';
      generateButton.focus();
      return;
    }
    if (typeof Blob === 'undefined' || typeof URL === 'undefined' ||
        typeof URL.createObjectURL !== 'function' || typeof URL.revokeObjectURL !== 'function') {
      status.textContent = 'Download is unavailable in this browser. You can copy the note manually.';
      return;
    }
    const blob = new Blob([currentText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    pendingDownloadUrls.add(url);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'fern-hall-practice-observation.txt';
    try {
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      status.textContent = 'Observation TXT download prepared.';
      setTimeout(() => {
        if (pendingDownloadUrls.delete(url)) URL.revokeObjectURL(url);
      }, 1000);
    } catch {
      anchor.remove();
      if (pendingDownloadUrls.delete(url)) URL.revokeObjectURL(url);
      status.textContent = 'Download could not be started in this browser. You can copy the note manually.';
    }
  }

  generateButton.addEventListener('click', () => {
    const data = collectData();
    const validation = validateObservationData(data);
    clearAllErrors();
    if (!validation.valid) {
      invalidateOutput();
      let firstInput = null;
      validation.errorKeys.forEach((key) => {
        if (key === 'observation-form') {
          formError.textContent = 'Select at least one stage outcome. Unrecorded stages may remain blank in a partial note.';
          formError.hidden = false;
          if (!firstInput) firstInput = el('stage1-outcome');
          return;
        }
        const input = el(key);
        if (input) {
          setError(input, errorMessageFor(key));
          if (!firstInput) firstInput = input;
        }
      });
      status.textContent = validation.errorKeys.includes('observation-form') && validation.errorKeys.length === 1
        ? 'Select at least one stage outcome.'
        : 'Please complete the observation fields marked below.';
      if (firstInput) firstInput.focus();
      return;
    }

    const text = buildObservationText(data);
    generation += 1;
    copyOperation += 1;
    currentText = text;
    currentGeneration = generation;
    generatedText.value = text;
    printView.textContent = text;
    outputSection.hidden = false;
    downloadButton.disabled = false;
    copyButton.disabled = false;
    printButton.disabled = false;
    editButton.disabled = false;
    staleMessage.hidden = true;
    status.textContent = 'Observation note generated.';
    outputHeading.focus();
  });

  tool.querySelectorAll('input, select, textarea').forEach((input) => {
    const handler = () => {
      if (input.id === 'baseline-state') {
        baselineFields.hidden = input.value !== 'described';
      }
      const errorEl = el(input.id + '-error');
      if (errorEl && !errorEl.hidden && input.value.trim()) clearError(input);
      invalidateOutput();
    };
    input.addEventListener('input', handler);
    input.addEventListener('change', handler);
  });

  copyButton.addEventListener('click', () => copyNote());
  downloadButton.addEventListener('click', downloadNote);

  printButton.addEventListener('click', () => {
    if (!currentText || outputSection.hidden || generatedText.value !== currentText ||
        printView.textContent !== currentText || currentGeneration !== generation) {
      status.textContent = 'Generate an observation note before printing.';
      generateButton.focus();
      return;
    }
    document.body.dataset.printTarget = 'observation';
    window.print();
    setTimeout(() => {
      if (document.body.dataset.printTarget === 'observation') delete document.body.dataset.printTarget;
    }, 1000);
  });

  editButton.addEventListener('click', () => {
    copyOperation += 1;
    const source = el('observation-source');
    const target = source.value ? el('stage1-outcome') : source;
    target.focus();
    status.textContent = 'Edit your entries, then generate the observation note again.';
  });

  resetButton.addEventListener('click', () => {
    tool.querySelectorAll('input, select, textarea').forEach((input) => {
      input.value = '';
    });
    baselineState.value = 'none';
    baselineFields.hidden = true;
    clearAllErrors();
    revokePendingDownloads();
    invalidateOutput();
    staleMessage.hidden = true;
    status.textContent = 'Form cleared.';
    el('observation-source').focus();
  });

  baselineFields.hidden = baselineState.value !== 'described';
})();
