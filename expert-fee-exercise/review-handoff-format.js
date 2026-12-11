(() => {
  'use strict';

  // Length measurement: JavaScript string length (UTF-16 code units), matching
  // the creator page's HTML maxlength semantics.
  // Maximum total: 80 + 1500 + 240 + 80 + 1500 + 240 + 1500 + 1500 + 120 + 1500
  // = 8,260 code units. At a conservative 6 bytes per code unit for worst-case
  // JSON escaping/UTF-8 expansion: 8,260 * 6 = 49,560 bytes. Adding the fixed
  // envelope, keys, labels, indentation and newlines leaves ample headroom
  // below the strict 65,536-byte cap.
  const RECORD_TYPE = 'records-intelligence.fern-hall-review-draft';
  const SCHEMA_VERSION = 1;
  const MAX_BYTES = 65536;

  const FIELD_DEFS = Object.freeze([
    Object.freeze({ key: 'earlier-point', label: 'Earlier as-of date or point', maxLength: 80 }),
    Object.freeze({ key: 'earlier-observation', label: 'Earlier observation', maxLength: 1500 }),
    Object.freeze({ key: 'earlier-citation', label: 'Earlier precise source/page citation', maxLength: 240 }),
    Object.freeze({ key: 'later-point', label: 'Later date or point', maxLength: 80 }),
    Object.freeze({ key: 'later-observation', label: 'Later observation', maxLength: 1500 }),
    Object.freeze({ key: 'later-citation', label: 'Later precise source/page citation', maxLength: 240 }),
    Object.freeze({ key: 'remaining-uncertainty', label: 'Remaining uncertainty', maxLength: 1500 }),
    Object.freeze({ key: 'evidence-request', label: 'Next evidence request', maxLength: 1500 }),
    Object.freeze({ key: 'handoff-owner', label: 'Proposed handoff owner', maxLength: 120 }),
    Object.freeze({ key: 'handoff-action', label: 'Proposed handoff action', maxLength: 1500 })
  ]);

  const FIELD_KEYS = Object.freeze(FIELD_DEFS.map((def) => def.key));
  const MAX_LENGTHS = Object.freeze({
    'earlier-point': 80,
    'earlier-observation': 1500,
    'earlier-citation': 240,
    'later-point': 80,
    'later-observation': 1500,
    'later-citation': 240,
    'remaining-uncertainty': 1500,
    'evidence-request': 1500,
    'handoff-owner': 120,
    'handoff-action': 1500
  });
  const TOP_LEVEL_KEYS = Object.freeze(['recordType', 'schemaVersion', 'fields']);

  function hasOwn(value, key) {
    return Object.prototype.hasOwnProperty.call(value, key);
  }

  function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function hasExactKeys(value, expectedKeys) {
    if (!isObject(value)) return false;
    const keys = Object.keys(value);
    if (keys.length !== expectedKeys.length) return false;
    return expectedKeys.every((key) => hasOwn(value, key));
  }

  function validateFields(fields) {
    if (!hasExactKeys(fields, FIELD_KEYS)) return false;
    return FIELD_DEFS.every((def) => {
      const value = fields[def.key];
      return typeof value === 'string' &&
        value.length > 0 &&
        value.length <= def.maxLength &&
        value.trim().length > 0 &&
        value === value.trim();
    });
  }

  function validateRecord(record) {
    return isObject(record) &&
      hasExactKeys(record, TOP_LEVEL_KEYS) &&
      record.recordType === RECORD_TYPE &&
      record.schemaVersion === SCHEMA_VERSION &&
      validateFields(record.fields);
  }

  function buildFields(fields) {
    return {
      'earlier-point': fields['earlier-point'],
      'earlier-observation': fields['earlier-observation'],
      'earlier-citation': fields['earlier-citation'],
      'later-point': fields['later-point'],
      'later-observation': fields['later-observation'],
      'later-citation': fields['later-citation'],
      'remaining-uncertainty': fields['remaining-uncertainty'],
      'evidence-request': fields['evidence-request'],
      'handoff-owner': fields['handoff-owner'],
      'handoff-action': fields['handoff-action']
    };
  }

  function createRecord(fields) {
    if (!validateFields(fields)) return null;
    return {
      recordType: RECORD_TYPE,
      schemaVersion: SCHEMA_VERSION,
      fields: buildFields(fields)
    };
  }

  function serializeRecord(record) {
    if (!validateRecord(record)) return null;
    const ordered = {
      recordType: RECORD_TYPE,
      schemaVersion: SCHEMA_VERSION,
      fields: buildFields(record.fields)
    };
    return JSON.stringify(ordered, null, 2) + '\n';
  }

  function formatNote(record) {
    if (!validateRecord(record)) return null;
    const fields = record.fields;
    const lines = [
      'Two-round review note — fictional practice',
      'This note reflects only the entries below. It is not a worked answer or a verification of those entries.',
      '',
      'Earlier round',
      'Earlier as-of date or point: ' + fields['earlier-point'],
      'Earlier observation: ' + fields['earlier-observation'],
      'Earlier precise source/page citation: ' + fields['earlier-citation'],
      '',
      'Later round',
      'Later date or point: ' + fields['later-point'],
      'Later observation: ' + fields['later-observation'],
      'Later precise source/page citation: ' + fields['later-citation'],
      '',
      'Remaining uncertainty: ' + fields['remaining-uncertainty'],
      'Next evidence request: ' + fields['evidence-request'],
      '',
      'Proposed handoff owner: ' + fields['handoff-owner'],
      'Proposed handoff action: ' + fields['handoff-action']
    ];
    return lines.join('\n');
  }

  function parseRecord(text) {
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
    return createRecord(parsed.fields);
  }

  const api = Object.freeze({
    RECORD_TYPE,
    SCHEMA_VERSION,
    MAX_BYTES,
    FIELD_DEFS,
    FIELD_KEYS,
    MAX_LENGTHS,
    validateFields,
    validateRecord,
    createRecord,
    serializeRecord,
    formatNote,
    parseRecord
  });

  if (typeof window !== 'undefined') {
    window.ReviewHandoffFormat = api;
  }
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
})();
