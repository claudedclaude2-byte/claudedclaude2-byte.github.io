(() => {
  'use strict';

  const SOURCE_LABELS = {
    'facilitator-notes': 'Facilitator notes for fictional rehearsal',
    'operator-self-report': 'Operator self-report',
    'reviewer-observation': 'Reviewer observation (only if actually observed)'
  };
  const OUTCOME_LABELS = {
    'not-attempted': 'Not attempted',
    'attempted-incomplete': 'Attempted/incomplete',
    'completed-reported': 'Completed as reported',
    'unable-determine': 'Unable to determine'
  };
  const ASSISTANCE_LABELS = {
    '': 'Not recorded',
    'none-reported': 'None reported',
    'prompt-help-used': 'Prompt/help used',
    'task-demonstrated': 'Task demonstrated instead'
  };
  const NEXT_STEP_LABELS = {
    '': 'Unrecorded',
    'no-next-step': 'No next step chosen',
    'repeat-exercise': 'Repeat this fictional exercise',
    'review-source-task': 'Review a particular source/task again',
    'discuss-separately': 'Discuss the workflow separately',
    'stop-here': 'Stop here'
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
  const STAGE_TITLES = [
    'Choose online or offline route',
    'Identify cutoff and inspect source records',
    'Author and save handoff versions',
    'Recipient compare, review sources, and record a response',
    'Sender compare response with chosen originals',
    'Reflect locally'
  ];

  function createTimerState() {
    return { status: 'not-started', accumulatedMs: 0, segmentStartMs: null, pauseReason: '' };
  }

  function copyTimer(state) {
    return {
      status: state.status,
      accumulatedMs: state.accumulatedMs,
      segmentStartMs: state.segmentStartMs,
      pauseReason: state.pauseReason
    };
  }

  function elapsedMs(state, nowMs) {
    if (!state || state.status === 'not-started') return 0;
    if (state.status === 'running' && state.segmentStartMs !== null) {
      return state.accumulatedMs + Math.max(0, nowMs - state.segmentStartMs);
    }
    return state.accumulatedMs;
  }

  function startTimer(state, nowMs) {
    const next = copyTimer(state);
    if (next.status !== 'not-started') return next;
    next.status = 'running';
    next.segmentStartMs = nowMs;
    next.pauseReason = '';
    return next;
  }

  function pauseTimer(state, nowMs, reason) {
    const next = copyTimer(state);
    if (next.status !== 'running') return next;
    next.accumulatedMs = elapsedMs(state, nowMs);
    next.segmentStartMs = null;
    next.status = 'paused';
    next.pauseReason = reason || 'manual';
    return next;
  }

  function resumeTimer(state, nowMs) {
    const next = copyTimer(state);
    if (next.status !== 'paused') return next;
    next.status = 'running';
    next.segmentStartMs = nowMs;
    next.pauseReason = '';
    return next;
  }

  function stopTimer(state, nowMs) {
    const next = copyTimer(state);
    if (next.status !== 'running' && next.status !== 'paused') return next;
    next.accumulatedMs = elapsedMs(state, nowMs);
    next.segmentStartMs = null;
    next.status = 'stopped';
    next.pauseReason = '';
    return next;
  }

  function formatElapsed(ms) {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return minutes + ':' + String(seconds).padStart(2, '0');
  }

  function stageHasDetail(stage) {
    return Boolean(stage.assistance || stage.assistanceDetail || stage.notes || stage.reference);
  }

  function validateFacilitatorData(data) {
    const errorKeys = [];
    if (!SOURCE_LABELS[data.sourceRole]) errorKeys.push('facilitator-source');

    let recordedCount = 0;
    let meaningfulNotes = 0;
    (data.stages || []).forEach((stage, index) => {
      const prefix = 'stage' + (index + 1) + '-';
      if (stage.outcome) recordedCount += 1;
      if (stage.notes) meaningfulNotes += 1;
      if (!stage.outcome && stageHasDetail(stage)) errorKeys.push(prefix + 'outcome');
      if ((stage.assistance === 'prompt-help-used' || stage.assistance === 'task-demonstrated') &&
          !stage.assistanceDetail) {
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

    if (data.timing && data.timing.state === 'running') errorKeys.push('facilitator-timer');
    if (recordedCount === 0 && meaningfulNotes === 0) errorKeys.push('facilitator-form');
    return { valid: errorKeys.length === 0, errorKeys };
  }

  function buildFacilitatorText(data) {
    const recordedStages = data.stages.filter((stage) => Boolean(stage.outcome)).length;
    const completedReported = data.stages.filter((stage) => stage.outcome === 'completed-reported').length;
    const lines = [
      'Fern Hall practice facilitator debrief — fictional rehearsal',
      'Format: fern-hall-facilitator-text v1',
      'Entries are statements supplied during this fictional rehearsal. They are not independently verified completion, acceptance, or evidence of usefulness.',
      'Recording source: ' + SOURCE_LABELS[data.sourceRole],
      'Recorded stages: ' + recordedStages + ' of 6. Completed as reported: ' + completedReported + '. These counts are not a score.',
      'Source use (as reported; link activation alone is not evidence of reading): ' +
        SOURCE_RECORDS.map(([recordId, label]) =>
          label + ': ' + SOURCE_USE_LABELS[(data.sourceUse && data.sourceUse[recordId]) || '']).join('; ')
    ];

    if (data.timing.state === 'not-started') {
      lines.push('Facilitator-controlled elapsed active interval: Not measured (timer never started)');
    } else if (data.timing.state === 'paused') {
      lines.push('Facilitator-controlled elapsed active interval: Paused/incomplete — ' +
        formatElapsed(data.timing.elapsedMs) + ' active' +
        (data.timing.pauseReason === 'hidden-tab'
          ? ' (paused automatically when the tab became hidden; not auto-resumed)'
          : ' (excluding deliberate pauses)') + '.');
    } else if (data.timing.state === 'stopped') {
      lines.push('Facilitator-controlled elapsed active interval: Stopped final — ' +
        formatElapsed(data.timing.elapsedMs) + ' active (excluding pauses).');
    }

    data.stages.forEach((stage, index) => {
      lines.push('');
      lines.push('Stage ' + (index + 1) + ' — ' + STAGE_TITLES[index]);
      lines.push('Outcome: ' + (stage.outcome ? OUTCOME_LABELS[stage.outcome] : 'Unrecorded'));
      lines.push('Assistance: ' + ASSISTANCE_LABELS[stage.assistance] +
        (stage.assistanceDetail ? ' — ' + stage.assistanceDetail : ''));
      if (stage.notes) lines.push('Notes: ' + stage.notes);
      if (stage.reference) lines.push('Reference: ' + stage.reference);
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

    const gaps = data.stages
      .map((stage, index) => (stage.outcome ? null : 'Stage ' + (index + 1) + ' ' + STAGE_TITLES[index]))
      .filter(Boolean);
    lines.push('');
    lines.push('Unrecorded gaps: ' + (gaps.length ? gaps.join('; ') : 'none'));
    lines.push('Next step (as reported/selected): ' + NEXT_STEP_LABELS[data.nextStep || '']);
    if (data.followupNote) lines.push('Follow-up note: ' + data.followupNote);
    if (data.stop) {
      lines.push('Run stop (as reported): ' + STOP_LABELS[data.stop.state || ''] +
        (data.stop.location ? ' at ' + data.stop.location : '') +
        (data.stop.reason ? '; reason: ' + data.stop.reason : ''));
    }
    lines.push('Baseline: No comparable baseline recorded in this debrief — comparative benefit is unmeasured. No savings percentage is calculated.');
    lines.push('Limitations: one fictional rehearsal entry; demonstration is not operator completion; reported completion is not independently observed unless the declared source says so; timing excludes pauses and is not a score or independent effort measurement. Sharing a saved debrief is manual and voluntary.');
    return lines.join('\n');
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = {
      createTimerState,
      startTimer,
      pauseTimer,
      resumeTimer,
      stopTimer,
      elapsedMs,
      formatElapsed,
      validateFacilitatorData,
      buildFacilitatorText
    };
  }
  if (typeof document === 'undefined') return;

  const tool = document.getElementById('facilitator-tool');
  if (!tool) return;
  tool.hidden = false;

  const status = document.getElementById('facilitator-status');
  const staleMessage = document.getElementById('facilitator-stale-message');
  const formError = document.getElementById('facilitator-form-error');
  const generateButton = document.getElementById('generate-debrief');
  const resetRunButton = document.getElementById('reset-run');
  const runResetConfirm = document.getElementById('run-reset-confirm');
  const outputSection = document.getElementById('debrief-output');
  const outputHeading = document.getElementById('debrief-output-heading');
  const generatedText = document.getElementById('generated-debrief');
  const printView = document.getElementById('facilitator-print-view');
  const downloadButton = document.getElementById('download-debrief');
  const copyButton = document.getElementById('copy-debrief');
  const printButton = document.getElementById('print-debrief');
  const editButton = document.getElementById('edit-debrief');
  const timerStateEl = document.getElementById('timer-state');
  const timerDisplayEl = document.getElementById('timer-display');
  const timerHintEl = document.getElementById('timer-hint');
  const timerStartButton = document.getElementById('timer-start');
  const timerPauseButton = document.getElementById('timer-pause');
  const timerResumeButton = document.getElementById('timer-resume');
  const timerStopButton = document.getElementById('timer-stop');
  const timerResetButton = document.getElementById('timer-reset');
  const timerResetConfirm = document.getElementById('timer-reset-confirm');

  let timer = createTimerState();
  let timerInterval = null;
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
    if (key === 'facilitator-source') return 'Choose who is recording these entries.';
    if (key === 'facilitator-form') return 'Select at least one stage outcome or enter a stage note.';
    if (key.endsWith('-outcome')) return 'Choose an outcome for the stage entries you entered.';
    if (key.endsWith('-assistance-detail')) return 'Describe the prompt/help or demonstration.';
    if (key.endsWith('-compare-detail')) return 'Describe what was compared and the result dimension.';
    if (key === 'run-stop-location') return 'State the stage or prompt where the run ended.';
    if (key === 'run-stop-reason') return 'Give a useful reason for stopping by difficulty.';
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
    if (document.body.dataset.printTarget === 'facilitator') delete document.body.dataset.printTarget;
  }

  function stopInterval() {
    if (timerInterval !== null) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function refreshTimerUI() {
    const now = performance.now();
    if (timer.status === 'not-started') {
      timerStateEl.textContent = 'Not started';
      timerDisplayEl.textContent = 'Not measured';
      timerHintEl.textContent = 'Press Start only when the timed interval should begin.';
    } else {
      timerStateEl.textContent = timer.status === 'running'
        ? 'Running'
        : timer.status === 'paused'
          ? (timer.pauseReason === 'hidden-tab' ? 'Paused — tab hidden' : 'Paused')
          : 'Stopped';
      timerDisplayEl.textContent = formatElapsed(elapsedMs(timer, now));
      timerHintEl.textContent = timer.status === 'running'
        ? 'Running — this tab becoming hidden will pause it automatically.'
        : timer.status === 'paused'
          ? (timer.pauseReason === 'hidden-tab'
            ? 'Paused automatically when the tab became hidden. Press Resume explicitly when you return; it will not auto-resume.'
            : 'Paused. Press Resume to continue the same interval.')
          : 'Stopped. Reset timer before starting again.';
    }
    timerStartButton.disabled = timer.status !== 'not-started';
    timerPauseButton.disabled = timer.status !== 'running';
    timerResumeButton.disabled = timer.status !== 'paused';
    timerStopButton.disabled = timer.status !== 'running' && timer.status !== 'paused';
    timerResetButton.disabled = timer.status === 'not-started';
  }

  function transitionTimer(next, message) {
    timer = next;
    stopInterval();
    if (timer.status === 'running') {
      timerInterval = setInterval(refreshTimerUI, 250);
    }
    refreshTimerUI();
    invalidateOutput();
    status.textContent = message;
  }

  timerStartButton.addEventListener('click', () => {
    transitionTimer(startTimer(timer, performance.now()), 'Timer started.');
  });
  timerPauseButton.addEventListener('click', () => {
    transitionTimer(pauseTimer(timer, performance.now(), 'manual'), 'Timer paused.');
  });
  timerResumeButton.addEventListener('click', () => {
    transitionTimer(resumeTimer(timer, performance.now()), 'Timer resumed.');
  });
  timerStopButton.addEventListener('click', () => {
    transitionTimer(stopTimer(timer, performance.now()), 'Timer stopped.');
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && timer.status === 'running') {
      transitionTimer(
        pauseTimer(timer, performance.now(), 'hidden-tab'),
        'Timer paused automatically because this tab became hidden. Resume explicitly when you return.'
      );
    }
  });

  timerResetButton.addEventListener('click', () => {
    timerResetConfirm.hidden = false;
    el('timer-reset-confirm-button').focus();
  });
  el('timer-reset-cancel').addEventListener('click', () => {
    timerResetConfirm.hidden = true;
    timerResetButton.focus();
  });
  el('timer-reset-confirm-button').addEventListener('click', () => {
    timerResetConfirm.hidden = true;
    stopInterval();
    timer = createTimerState();
    refreshTimerUI();
    invalidateOutput();
    status.textContent = 'Timer reset. Stage notes were preserved.';
    timerResetButton.focus();
  });

  function collectData() {
    return {
      sourceRole: trimmed('facilitator-source'),
      stages: [1, 2, 3, 4, 5, 6].map((n) => ({
        outcome: trimmed('stage' + n + '-outcome'),
        assistance: trimmed('stage' + n + '-assistance'),
        assistanceDetail: trimmed('stage' + n + '-assistance-detail'),
        notes: trimmed('stage' + n + '-notes'),
        reference: trimmed('stage' + n + '-reference')
      })),
      timing: {
        state: timer.status,
        elapsedMs: timer.status === 'not-started' ? null : elapsedMs(timer, performance.now()),
        pauseReason: timer.pauseReason || ''
      },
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
      nextStep: trimmed('participant-next-step'),
      followupNote: trimmed('followup-note')
    };
  }

  function isCurrent(operation, gen, text) {
    return operation === copyOperation && gen === generation &&
      gen === currentGeneration && generatedText.value === text &&
      printView.textContent === text && !outputSection.hidden;
  }

  async function copyDebrief() {
    if (!currentText || outputSection.hidden || generatedText.value !== currentText ||
        printView.textContent !== currentText) {
      status.textContent = 'Generate a debrief before copying.';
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
        status.textContent = 'Clipboard copy is unavailable. The debrief is selected — copy it manually.';
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      if (isCurrent(operation, gen, text)) status.textContent = 'Debrief copied.';
    } catch {
      if (isCurrent(operation, gen, text)) {
        generatedText.focus();
        generatedText.select();
        status.textContent = 'Clipboard copy was not completed. The debrief is selected — copy it manually.';
      }
    }
  }

  function downloadDebrief() {
    if (!currentText || outputSection.hidden || generatedText.value !== currentText ||
        printView.textContent !== currentText || currentGeneration !== generation) {
      status.textContent = 'Generate a debrief before downloading.';
      generateButton.focus();
      return;
    }
    if (typeof Blob === 'undefined' || typeof URL === 'undefined' ||
        typeof URL.createObjectURL !== 'function' || typeof URL.revokeObjectURL !== 'function') {
      status.textContent = 'Download is unavailable in this browser. You can copy the debrief manually.';
      return;
    }
    const blob = new Blob([currentText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    pendingDownloadUrls.add(url);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'fern-hall-facilitator-debrief.txt';
    try {
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      status.textContent = 'Debrief TXT download prepared.';
      setTimeout(() => {
        if (pendingDownloadUrls.delete(url)) URL.revokeObjectURL(url);
      }, 1000);
    } catch {
      anchor.remove();
      if (pendingDownloadUrls.delete(url)) URL.revokeObjectURL(url);
      status.textContent = 'Download could not be started in this browser. You can copy the debrief manually.';
    }
  }

  generateButton.addEventListener('click', () => {
    if (timer.status === 'running') {
      status.textContent = 'Pause or stop the timer before generating the debrief.';
      timerPauseButton.focus();
      return;
    }
    const data = collectData();
    const validation = validateFacilitatorData(data);
    clearAllErrors();
    if (!validation.valid) {
      invalidateOutput();
      let firstInput = null;
      validation.errorKeys.forEach((key) => {
        if (key === 'facilitator-form') {
          formError.textContent = 'Record at least one stage outcome or a meaningful stage note. Unrecorded stages may remain blank.';
          formError.hidden = false;
          if (!firstInput) firstInput = el('stage1-outcome');
          return;
        }
        if (key === 'facilitator-timer') {
          if (!firstInput) firstInput = timerPauseButton;
          return;
        }
        const input = el(key);
        if (input) {
          setError(input, errorMessageFor(key));
          if (!firstInput) firstInput = input;
        }
      });
      status.textContent = 'Please complete the facilitator fields marked below.';
      if (firstInput) firstInput.focus();
      return;
    }

    const text = buildFacilitatorText(data);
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
    status.textContent = 'Facilitator debrief generated.';
    outputHeading.focus();
  });

  tool.querySelectorAll('input, select, textarea').forEach((input) => {
    const handler = () => {
      const errorEl = el(input.id + '-error');
      if (errorEl && !errorEl.hidden && input.value.trim()) clearError(input);
      invalidateOutput();
    };
    input.addEventListener('input', handler);
    input.addEventListener('change', handler);
  });

  copyButton.addEventListener('click', () => copyDebrief());
  downloadButton.addEventListener('click', downloadDebrief);

  printButton.addEventListener('click', () => {
    if (!currentText || outputSection.hidden || generatedText.value !== currentText ||
        printView.textContent !== currentText || currentGeneration !== generation) {
      status.textContent = 'Generate a debrief before printing.';
      generateButton.focus();
      return;
    }
    document.body.dataset.printTarget = 'facilitator';
    window.print();
    setTimeout(() => {
      if (document.body.dataset.printTarget === 'facilitator') delete document.body.dataset.printTarget;
    }, 1000);
  });

  editButton.addEventListener('click', () => {
    copyOperation += 1;
    const source = el('facilitator-source');
    (source.value ? el('stage1-outcome') : source).focus();
    status.textContent = 'Edit your entries, then generate the debrief again.';
  });

  resetRunButton.addEventListener('click', () => {
    runResetConfirm.hidden = false;
    el('run-reset-confirm-button').focus();
  });
  el('run-reset-cancel').addEventListener('click', () => {
    runResetConfirm.hidden = true;
    resetRunButton.focus();
  });
  el('run-reset-confirm-button').addEventListener('click', () => {
    runResetConfirm.hidden = true;
    stopInterval();
    timer = createTimerState();
    tool.querySelectorAll('input, select, textarea').forEach((input) => {
      input.value = '';
    });
    clearAllErrors();
    revokePendingDownloads();
    invalidateOutput();
    staleMessage.hidden = true;
    refreshTimerUI();
    status.textContent = 'Whole run reset.';
    resetRunButton.focus();
  });

  resetRunButton.disabled = false;
  refreshTimerUI();
})();
