(() => {
  'use strict';

  const handoffFormat = typeof window !== 'undefined'
    ? window.ReviewHandoffFormat
    : globalThis.ReviewHandoffFormat;
  const responseFormat = typeof window !== 'undefined'
    ? window.ReviewHandoffResponseFormat
    : globalThis.ReviewHandoffResponseFormat;

  const RECEIPT_TITLE = 'Fern Hall practice author return-check receipt';
  const RECEIPT_FORMAT_LABEL = 'fern-hall-return-check-text v1';
  const SLOT_STATE_VALUES = Object.freeze(['valid', 'missing', 'pending', 'invalid']);
  const DIGEST_STATES = Object.freeze(['calculated', 'not-calculated', 'unavailable', 'failed', 'pending']);
  const INPUT_KEYS = Object.freeze([
    'response', 'primary', 'comparison', 'primaryFingerprint', 'comparisonFingerprint', 'slotStates'
  ]);
  const SLOT_STATE_KEYS = Object.freeze(['primary', 'comparison']);
  const DIGEST_KEYS = Object.freeze(['state', 'digest']);

  function hasOwn(value, key) {
    return Object.prototype.hasOwnProperty.call(value, key);
  }

  function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function hasExactKeys(value, expectedKeys) {
    if (!isObject(value)) return false;
    const keys = Object.keys(value);
    return keys.length === expectedKeys.length && expectedKeys.every((key) => hasOwn(value, key));
  }

  function validateDigestAssessment(value) {
    if (!hasExactKeys(value, DIGEST_KEYS)) return false;
    if (!DIGEST_STATES.includes(value.state)) return false;
    if (value.state === 'calculated') {
      return typeof value.digest === 'string' && /^[0-9a-f]{64}$/.test(value.digest);
    }
    return value.digest === null;
  }

  function canonicalDigest(value) {
    return { state: value.state, digest: value.digest };
  }

  function compareSnapshots(recorded, selected) {
    const differing = [];
    const matchingKeys = [];
    handoffFormat.FIELD_DEFS.forEach((def) => {
      if (recorded.fields[def.key] === selected.fields[def.key]) {
        matchingKeys.push(def.key);
      } else {
        differing.push({
          fieldKey: def.key,
          label: def.label,
          recordedValue: recorded.fields[def.key],
          selectedValue: selected.fields[def.key]
        });
      }
    });
    return { matchingCount: matchingKeys.length, matchingKeys, differing };
  }

  function changedKeysBetween(first, second) {
    if (!first || !second) return null;
    return handoffFormat.FIELD_DEFS
      .filter((def) => first.fields[def.key] !== second.fields[def.key])
      .map((def) => def.key);
  }

  function fingerprintRelationship(recorded, selected, applicable) {
    if (!applicable) {
      return {
        recorded: canonicalDigest(recorded),
        selected: { state: 'not-calculated', digest: null },
        relationship: 'not-applicable'
      };
    }
    let relationship;
    if (recorded.state !== 'calculated') {
      relationship = 'no-recorded-digest';
    } else if (selected.state === 'calculated') {
      relationship = recorded.digest === selected.digest ? 'equal' : 'different';
    } else {
      relationship = 'selected-' + selected.state;
    }
    return {
      recorded: canonicalDigest(recorded),
      selected: canonicalDigest(selected),
      relationship
    };
  }

  function assessReturnCheck(input) {
    if (!handoffFormat || !responseFormat || !isObject(input) || !hasExactKeys(input, INPUT_KEYS)) {
      return { status: 'invalid-input' };
    }
    if (!responseFormat.validateRecord(input.response)) {
      return { status: 'invalid-response' };
    }
    if (input.primary !== null && !handoffFormat.validateRecord(input.primary)) {
      return { status: 'invalid-input' };
    }
    if (input.comparison !== null && !handoffFormat.validateRecord(input.comparison)) {
      return { status: 'invalid-input' };
    }
    if (!hasExactKeys(input.slotStates, SLOT_STATE_KEYS) ||
        !SLOT_STATE_VALUES.includes(input.slotStates.primary) ||
        !SLOT_STATE_VALUES.includes(input.slotStates.comparison)) {
      return { status: 'invalid-input' };
    }
    if ((input.primary !== null) !== (input.slotStates.primary === 'valid') ||
        (input.comparison !== null) !== (input.slotStates.comparison === 'valid')) {
      return { status: 'invalid-input' };
    }
    if (!validateDigestAssessment(input.primaryFingerprint) ||
        !validateDigestAssessment(input.comparisonFingerprint)) {
      return { status: 'invalid-input' };
    }
    if (input.primary === null && input.primaryFingerprint.state === 'calculated') {
      return { status: 'invalid-input' };
    }
    if (input.comparison === null && input.comparisonFingerprint.state === 'calculated') {
      return { status: 'invalid-input' };
    }

    const response = responseFormat.parseResponse(responseFormat.serializeResponse(input.response));
    if (!response) return { status: 'invalid-input' };

    const recordedPrimary = response.basis.primary;
    const recordedComparison = response.basis.comparison;
    const selectedPrimary = input.primary;
    const extraComparison = recordedComparison === null && input.comparison !== null;

    const primaryAssessment = selectedPrimary
      ? compareSnapshots(recordedPrimary, selectedPrimary)
      : null;
    const comparisonAssessment = recordedComparison && input.comparison
      ? compareSnapshots(recordedComparison, input.comparison)
      : null;

    const recordedChangedKeys = changedKeysBetween(recordedPrimary, recordedComparison);
    const selectedChangedKeys = recordedComparison
      ? changedKeysBetween(selectedPrimary, input.comparison)
      : null;
    let changedSetsAgree = null;
    if (recordedChangedKeys !== null && selectedChangedKeys !== null) {
      changedSetsAgree = recordedChangedKeys.length === selectedChangedKeys.length &&
        recordedChangedKeys.every((key, index) => key === selectedChangedKeys[index]);
    }

    const covered = [];
    const coveredKeys = new Set();
    const tasks = [];
    response.entries.forEach((entry) => {
      if (entry.kind === 'changed-field') {
        const def = handoffFormat.FIELD_DEFS.find((item) => item.key === entry.fieldKey);
        covered.push({
          fieldKey: entry.fieldKey,
          label: def.label,
          disposition: entry.disposition,
          reference: entry.reference
        });
        coveredKeys.add(entry.fieldKey);
      } else {
        tasks.push({
          taskId: entry.taskId,
          task: entry.task,
          reference: entry.reference
        });
      }
    });
    const uncovered = recordedChangedKeys === null
      ? []
      : recordedChangedKeys
          .filter((key) => !coveredKeys.has(key))
          .map((key) => {
            const def = handoffFormat.FIELD_DEFS.find((item) => item.key === key);
            return { fieldKey: key, label: def.label };
          });

    let reversed = { possible: false, identicalAmbiguous: false };
    if (recordedComparison && selectedPrimary && input.comparison) {
      const primaryMatchesRecordedComparison =
        handoffFormat.FIELD_DEFS.every((def) => selectedPrimary.fields[def.key] === recordedComparison.fields[def.key]);
      const comparisonMatchesRecordedPrimary =
        handoffFormat.FIELD_DEFS.every((def) => input.comparison.fields[def.key] === recordedPrimary.fields[def.key]);
      const recordedPairIdentical =
        handoffFormat.FIELD_DEFS.every((def) => recordedPrimary.fields[def.key] === recordedComparison.fields[def.key]);
      if (primaryMatchesRecordedComparison && comparisonMatchesRecordedPrimary) {
        reversed = recordedPairIdentical
          ? { possible: false, identicalAmbiguous: true }
          : { possible: true, identicalAmbiguous: false };
      }
    }

    return {
      status: 'assessed',
      slotStates: {
        primary: input.slotStates.primary,
        comparison: input.slotStates.comparison
      },
      hasRecordedComparison: recordedComparison !== null,
      extraComparisonUnused: extraComparison,
      primary: primaryAssessment,
      comparison: comparisonAssessment,
      recordedChangedKeys,
      selectedChangedKeys,
      changedSetsAgree,
      coverage: { covered, uncovered, tasks },
      fingerprints: {
        primary: fingerprintRelationship(
          response.basis.primaryFingerprint,
          input.primaryFingerprint,
          true
        ),
        comparison: fingerprintRelationship(
          response.basis.comparisonFingerprint,
          input.comparisonFingerprint,
          recordedComparison !== null
        )
      },
      reversed,
      evidenceRequest: response.evidenceRequest,
      handoffOwner: response.handoffOwner,
      handoffAction: response.handoffAction
    };
  }

  function fieldListText(keys) {
    if (keys === null) return 'not applicable';
    if (keys.length === 0) return 'none';
    return keys.map((key) => {
      const def = handoffFormat.FIELD_DEFS.find((item) => item.key === key);
      return def.label + ' (' + key + ')';
    }).join('; ');
  }

  function fingerprintStateText(fingerprint) {
    if (fingerprint.state === 'calculated') return 'calculated — sha256:' + fingerprint.digest;
    if (fingerprint.state === 'unavailable') return 'unavailable in this browser context';
    if (fingerprint.state === 'failed') return 'calculation failed';
    if (fingerprint.state === 'pending') return 'pending';
    return 'not calculated';
  }

  function formatReceiptText(assessment) {
    if (!isObject(assessment) || assessment.status !== 'assessed') return null;

    const lines = [
      RECEIPT_TITLE,
      'Format: ' + RECEIPT_FORMAT_LABEL + ' — fictional practice',
      'This is a local comparison of a saved response against separately chosen original files. It is not a signature, acceptance, or independent verification of any assertion. Fingerprint equality identifies exact bytes only; it does not establish author, truth, approval, or allocation.',
      '',
      'Response schema: valid — records-intelligence.fern-hall-review-response schemaVersion 1',
      'Primary original slot: ' + assessment.slotStates.primary,
      'Comparison original slot: ' + assessment.slotStates.comparison
    ];

    if (assessment.primary) {
      lines.push('');
      lines.push('Primary field consistency: ' + assessment.primary.matchingCount + ' of 10 fields match the recorded primary snapshot.');
      assessment.primary.differing.forEach((item) => {
        lines.push('- Differing field: ' + item.label + ' (' + item.fieldKey + ')');
        lines.push('  Recorded: ' + item.recordedValue);
        lines.push('  Selected: ' + item.selectedValue);
      });
    } else {
      lines.push('');
      lines.push('Primary field consistency: no validated selected primary original is available for comparison.');
    }

    lines.push('');
    if (!assessment.hasRecordedComparison) {
      lines.push('Comparison field consistency: no recorded comparison in this response.');
      if (assessment.extraComparisonUnused) {
        lines.push('A comparison original is selected but unused for this primary-only response.');
      }
    } else if (assessment.comparison) {
      lines.push('Comparison field consistency: ' + assessment.comparison.matchingCount + ' of 10 fields match the recorded comparison snapshot.');
      assessment.comparison.differing.forEach((item) => {
        lines.push('- Differing field: ' + item.label + ' (' + item.fieldKey + ')');
        lines.push('  Recorded: ' + item.recordedValue);
        lines.push('  Selected: ' + item.selectedValue);
      });
    } else {
      lines.push('Comparison field consistency: recorded comparison exists, but no validated selected comparison original is available.');
    }

    if (assessment.reversed.possible) {
      lines.push('');
      lines.push('Possible reversed selection: selected primary values match the recorded comparison and selected comparison values match the recorded primary. Reselect the originals; nothing was swapped automatically.');
    } else if (assessment.reversed.identicalAmbiguous) {
      lines.push('');
      lines.push('Recorded primary and comparison values are identical, so the values alone do not establish order.');
    }

    lines.push('');
    lines.push('Recorded changed fields: ' + fieldListText(assessment.recordedChangedKeys));
    lines.push('Selected-original changed fields: ' + fieldListText(assessment.selectedChangedKeys));
    if (assessment.changedSetsAgree === null) {
      lines.push('Changed-set agreement: not applicable or not available from the current originals.');
    } else {
      lines.push('Changed-set agreement: ' + (assessment.changedSetsAgree ? 'agree' : 'disagree') + '.');
    }

    lines.push('');
    lines.push('Response coverage of recorded changed fields:');
    if (assessment.coverage.covered.length === 0) {
      lines.push('- Covered changed fields: none');
    } else {
      assessment.coverage.covered.forEach((item) => {
        lines.push('- Covered: ' + item.label + ' (' + item.fieldKey + ') — ' + item.disposition + '; reference: ' + item.reference);
      });
    }
    if (assessment.recordedChangedKeys !== null) {
      if (assessment.coverage.uncovered.length === 0) {
        lines.push('- Uncovered changed fields: none');
      } else {
        assessment.coverage.uncovered.forEach((item) => {
          lines.push('- Uncovered changed field: ' + item.label + ' (' + item.fieldKey + ')');
        });
      }
    }
    if (assessment.coverage.tasks.length === 0) {
      lines.push('- Unresolved tasks: none');
    } else {
      assessment.coverage.tasks.forEach((item) => {
        lines.push('- Unresolved task ' + item.taskId + ': ' + item.task + '; reference: ' + item.reference);
      });
    }

    lines.push('');
    lines.push('Fingerprints:');
    lines.push('- Primary recorded: ' + fingerprintStateText(assessment.fingerprints.primary.recorded));
    lines.push('  Primary selected original: ' + fingerprintStateText(assessment.fingerprints.primary.selected));
    lines.push('  Primary relationship: ' + assessment.fingerprints.primary.relationship);
    lines.push('- Comparison recorded: ' + fingerprintStateText(assessment.fingerprints.comparison.recorded));
    lines.push('  Comparison selected original: ' + fingerprintStateText(assessment.fingerprints.comparison.selected));
    lines.push('  Comparison relationship: ' + assessment.fingerprints.comparison.relationship);

    lines.push('');
    lines.push('Next evidence request: ' + assessment.evidenceRequest);
    lines.push('Proposed handoff owner: ' + assessment.handoffOwner);
    lines.push('Proposed handoff action: ' + assessment.handoffAction);
    lines.push('');
    lines.push('Limitations: selected originals were chosen on this device for this local check; coverage refers to the recorded basis even when selected originals differ; uncovered fields are not failures; no chronology was inferred from entered dates.');
    return lines.join('\n');
  }

  const api = Object.freeze({
    RECEIPT_TITLE,
    RECEIPT_FORMAT_LABEL,
    assessReturnCheck,
    formatReceiptText
  });

  if (typeof window !== 'undefined') {
    window.ReviewHandoffReturnFormat = api;
  }
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})();
