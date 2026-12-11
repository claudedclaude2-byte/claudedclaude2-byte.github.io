(() => {
  'use strict';

  const handoffFormat = typeof window !== 'undefined'
    ? window.ReviewHandoffFormat
    : globalThis.ReviewHandoffFormat;

  const RECORD_TYPE = 'records-intelligence.fern-hall-review-response';
  const SCHEMA_VERSION = 1;

  // Response limits reuse the handoff limits where the same kind of text is
  // recorded. Entry counts are finite: at most ten changed-field entries and
  // at most five unresolved tasks.
  const MAX_FIELD_ENTRIES = 10;
  const MAX_TASK_ENTRIES = 5;
  const MAX_REFERENCE_LENGTH = 240;
  const MAX_TASK_LENGTH = 1500;
  const MAX_EVIDENCE_REQUEST_LENGTH = 1500;
  const MAX_OWNER_LENGTH = 120;
  const MAX_ACTION_LENGTH = 1500;
  const DISPOSITIONS = Object.freeze([
    'Needs evidence',
    'Needs clarification',
    'Observation recorded'
  ]);
  const FINGERPRINT_STATES = Object.freeze([
    'calculated',
    'not-calculated',
    'unavailable',
    'failed'
  ]);

  // Byte-cap arithmetic (UTF-16 code units, worst-case 6 escaped bytes/unit):
  // two embedded handoff value sets: 2 * 8260 * 6 = 99,120
  // ten field references: 10 * 240 * 6 = 14,400
  // five tasks (text + reference): 5 * (1500 + 240) * 6 = 52,200
  // shared strings: (1500 + 120 + 1500) * 6 = 18,720
  // dispositions/keys/labels: 20,000; envelope/indentation/headroom: 32,768
  // Total bound: 237,208 bytes, below the strict 262,144-byte cap.
  const MAX_BYTES = 262144;

  const TOP_LEVEL_KEYS = Object.freeze([
    'recordType', 'schemaVersion', 'basis', 'entries', 'evidenceRequest', 'handoffOwner', 'handoffAction'
  ]);
  const BASIS_KEYS = Object.freeze(['primary', 'comparison', 'primaryFingerprint', 'comparisonFingerprint']);
  const FINGERPRINT_KEYS = Object.freeze(['state', 'digest']);
  const FIELD_ENTRY_KEYS = Object.freeze(['kind', 'fieldKey', 'disposition', 'reference']);
  const TASK_ENTRY_KEYS = Object.freeze(['kind', 'taskId', 'task', 'reference']);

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

  function isCanonicalText(value, maxLength) {
    return typeof value === 'string' &&
      value.length > 0 &&
      value.length <= maxLength &&
      value.trim().length > 0 &&
      value === value.trim();
  }

  function validateFingerprint(value, recordPresent) {
    if (!hasExactKeys(value, FINGERPRINT_KEYS)) return false;
    if (!FINGERPRINT_STATES.includes(value.state)) return false;
    if (value.state === 'calculated') {
      return recordPresent && typeof value.digest === 'string' && /^[0-9a-f]{64}$/.test(value.digest);
    }
    return value.digest === null;
  }

  function canonicalFingerprint(value) {
    return { state: value.state, digest: value.digest };
  }

  function canonicalSnapshot(record) {
    return handoffFormat.createRecord(record.fields);
  }

  function validateBasis(basis) {
    if (!handoffFormat || !hasExactKeys(basis, BASIS_KEYS)) return false;
    if (!handoffFormat.validateRecord(basis.primary)) return false;
    if (basis.comparison !== null && !handoffFormat.validateRecord(basis.comparison)) return false;
    if (!validateFingerprint(basis.primaryFingerprint, true)) return false;
    if (!validateFingerprint(basis.comparisonFingerprint, basis.comparison !== null)) return false;
    if (basis.comparison === null && basis.comparisonFingerprint.state === 'calculated') return false;
    return true;
  }

  function fieldDefFor(key) {
    return handoffFormat.FIELD_DEFS.find((def) => def.key === key) || null;
  }

  function validateEntries(entries, basis) {
    if (!Array.isArray(entries) || entries.length === 0 ||
        entries.length > MAX_FIELD_ENTRIES + MAX_TASK_ENTRIES) return false;

    const seenFieldKeys = new Set();
    let fieldCount = 0;
    let taskCount = 0;

    for (const entry of entries) {
      if (!isObject(entry)) return false;
      if (entry.kind === 'changed-field') {
        fieldCount += 1;
        if (!hasExactKeys(entry, FIELD_ENTRY_KEYS)) return false;
        const def = fieldDefFor(entry.fieldKey);
        if (!def || seenFieldKeys.has(entry.fieldKey)) return false;
        seenFieldKeys.add(entry.fieldKey);
        if (!basis.comparison) return false;
        if (basis.primary.fields[entry.fieldKey] === basis.comparison.fields[entry.fieldKey]) return false;
        if (!DISPOSITIONS.includes(entry.disposition)) return false;
        if (!isCanonicalText(entry.reference, MAX_REFERENCE_LENGTH)) return false;
      } else if (entry.kind === 'unresolved-task') {
        taskCount += 1;
        if (!hasExactKeys(entry, TASK_ENTRY_KEYS)) return false;
        if (entry.taskId !== 'task-' + taskCount) return false;
        if (!isCanonicalText(entry.task, MAX_TASK_LENGTH)) return false;
        if (!isCanonicalText(entry.reference, MAX_REFERENCE_LENGTH)) return false;
      } else {
        return false;
      }
    }

    return fieldCount <= MAX_FIELD_ENTRIES && taskCount <= MAX_TASK_ENTRIES;
  }

  function validateRecord(record) {
    if (!handoffFormat || !isObject(record) || !hasExactKeys(record, TOP_LEVEL_KEYS)) return false;
    if (record.recordType !== RECORD_TYPE || record.schemaVersion !== SCHEMA_VERSION) return false;
    if (!validateBasis(record.basis)) return false;
    if (!validateEntries(record.entries, record.basis)) return false;
    return isCanonicalText(record.evidenceRequest, MAX_EVIDENCE_REQUEST_LENGTH) &&
      isCanonicalText(record.handoffOwner, MAX_OWNER_LENGTH) &&
      isCanonicalText(record.handoffAction, MAX_ACTION_LENGTH);
  }

  function canonicalEntries(entries) {
    const fieldEntries = [];
    const taskEntries = [];
    entries.forEach((entry) => {
      if (entry.kind === 'changed-field') {
        fieldEntries.push({
          kind: 'changed-field',
          fieldKey: entry.fieldKey,
          disposition: entry.disposition,
          reference: entry.reference
        });
      } else {
        taskEntries.push({
          kind: 'unresolved-task',
          taskId: entry.taskId,
          task: entry.task,
          reference: entry.reference
        });
      }
    });
    fieldEntries.sort((a, b) => {
      const aIndex = handoffFormat.FIELD_DEFS.findIndex((def) => def.key === a.fieldKey);
      const bIndex = handoffFormat.FIELD_DEFS.findIndex((def) => def.key === b.fieldKey);
      return aIndex - bIndex;
    });
    taskEntries.sort((a, b) => Number(a.taskId.slice(5)) - Number(b.taskId.slice(5)));
    return fieldEntries.concat(taskEntries);
  }

  function buildOrdered(record) {
    return {
      recordType: RECORD_TYPE,
      schemaVersion: SCHEMA_VERSION,
      basis: {
        primary: canonicalSnapshot(record.basis.primary),
        comparison: record.basis.comparison === null ? null : canonicalSnapshot(record.basis.comparison),
        primaryFingerprint: canonicalFingerprint(record.basis.primaryFingerprint),
        comparisonFingerprint: canonicalFingerprint(record.basis.comparisonFingerprint)
      },
      entries: canonicalEntries(record.entries),
      evidenceRequest: record.evidenceRequest,
      handoffOwner: record.handoffOwner,
      handoffAction: record.handoffAction
    };
  }

  function createResponse(input) {
    if (!isObject(input)) return null;
    const candidate = {
      recordType: RECORD_TYPE,
      schemaVersion: SCHEMA_VERSION,
      basis: input.basis,
      entries: input.entries,
      evidenceRequest: input.evidenceRequest,
      handoffOwner: input.handoffOwner,
      handoffAction: input.handoffAction
    };
    if (!validateRecord(candidate)) return null;
    return buildOrdered(candidate);
  }

  function serializeResponse(record) {
    if (!validateRecord(record)) return null;
    return JSON.stringify(buildOrdered(record), null, 2) + '\n';
  }

  function fingerprintLine(label, fingerprint) {
    if (fingerprint.state === 'calculated') return label + ': calculated — sha256:' + fingerprint.digest;
    if (fingerprint.state === 'unavailable') return label + ': unavailable in this browser context';
    if (fingerprint.state === 'failed') return label + ': calculation failed';
    return label + ': not calculated';
  }

  function formatResponseText(record) {
    if (!validateRecord(record)) return null;
    const lines = [
      'Practice handoff response — fictional practice',
      'This response records reader-entered dispositions about recorded practice snapshots. It is not proof that any entry is true, approved, allocated, or verified.',
      '',
      'Recorded basis snapshots (original files were not reopened for this rendering)',
      'Primary practice record (recorded snapshot)',
      handoffFormat.formatNote(record.basis.primary)
    ];

    if (record.basis.comparison) {
      lines.push('');
      lines.push('Comparison practice record (recorded snapshot)');
      lines.push(handoffFormat.formatNote(record.basis.comparison));
    } else {
      lines.push('');
      lines.push('No comparison practice record is included in the recorded basis.');
    }

    lines.push('');
    lines.push(fingerprintLine('Primary fingerprint', record.basis.primaryFingerprint));
    lines.push(fingerprintLine('Comparison fingerprint', record.basis.comparisonFingerprint));
    lines.push('Fingerprints identify exact original file bytes when calculated; they do not establish author, truth, approval, or allocation.');

    lines.push('');
    lines.push('Response entries');
    record.entries.forEach((entry) => {
      if (entry.kind === 'changed-field') {
        const def = fieldDefFor(entry.fieldKey);
        lines.push('- Changed field: ' + def.label + ' (' + entry.fieldKey + ')');
        lines.push('  Disposition: ' + entry.disposition);
        lines.push('  Reference: ' + entry.reference);
      } else {
        lines.push('- Unresolved task ' + entry.taskId + ': ' + entry.task);
        lines.push('  Reference: ' + entry.reference);
      }
    });

    lines.push('');
    lines.push('Next evidence request: ' + record.evidenceRequest);
    lines.push('Proposed handoff owner: ' + record.handoffOwner);
    lines.push('Proposed handoff action: ' + record.handoffAction);
    return lines.join('\n');
  }

  function parseResponse(text) {
    if (typeof text !== 'string') return null;
    if (typeof TextEncoder !== 'undefined' &&
        new TextEncoder().encode(text).byteLength > MAX_BYTES) {
      return null;
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      return null;
    }
    if (!validateRecord(parsed)) return null;
    return buildOrdered(parsed);
  }

  const api = Object.freeze({
    RECORD_TYPE,
    SCHEMA_VERSION,
    MAX_BYTES,
    MAX_FIELD_ENTRIES,
    MAX_TASK_ENTRIES,
    MAX_REFERENCE_LENGTH,
    MAX_TASK_LENGTH,
    MAX_EVIDENCE_REQUEST_LENGTH,
    MAX_OWNER_LENGTH,
    MAX_ACTION_LENGTH,
    DISPOSITIONS,
    FINGERPRINT_STATES,
    validateRecord,
    createResponse,
    serializeResponse,
    formatResponseText,
    parseResponse
  });

  if (typeof window !== 'undefined') {
    window.ReviewHandoffResponseFormat = api;
  }
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})();
