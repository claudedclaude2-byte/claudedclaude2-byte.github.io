(() => {
  'use strict';

  const format = typeof window !== 'undefined'
    ? window.ReviewHandoffFormat
    : globalThis.ReviewHandoffFormat;

  const SAMPLE_FIELDS = Object.freeze({
    earlier: Object.freeze({
      'earlier-point': '6 February',
      'earlier-observation': 'Invoice PV-17 shows £820 due. One £120 credit under CN-8 and the £500 receipt allocated to PV-17 leave a supported balance of £200.',
      'earlier-citation': 'Record A · page 1; Record B · page 1; Record C · page 1',
      'later-point': 'After 6 February — subsequent receipts or adjustments not yet supplied',
      'later-observation': 'No later receipt or adjustment has been supplied at this stage; whether the £200 balance remained outstanding after 6 February is unresolved.',
      'later-citation': 'Record C · page 1 — Receipts extract ends 6 February',
      'remaining-uncertainty': 'Subsequent receipts or adjustments allocated to PV-17 after 6 February have not been supplied, so the position after 6 February is unresolved.',
      'evidence-request': 'Request a receipts and adjustments extract allocated to PV-17 from 7 February onward.',
      'handoff-owner': 'Fictional accounts-team reviewer',
      'handoff-action': 'Review the requested later extract before proposing any next step.'
    }),
    later: Object.freeze({
      'earlier-point': '6 February',
      'earlier-observation': 'Invoice PV-17 shows £820 due. One £120 credit under CN-8 and the £500 receipt allocated to PV-17 leave a supported balance of £200.',
      'earlier-citation': 'Record A · page 1; Record B · page 1; Record C · page 1',
      'later-point': '7 February',
      'later-observation': 'Record D records a £200 bank/receipts entry on 7 February; its invoice reference is blank and allocation is pending, so it is not shown as applied to PV-17.',
      'later-citation': 'Record D · page 1 — Receipts extract · 7 February',
      'remaining-uncertainty': 'Allocation of the 7 February £200 entry to PV-17 is unconfirmed, and the entry does not state that it applies to PV-17.',
      'evidence-request': 'Request confirmation of the allocation of the 7 February £200 entry and any subsequent receipts or adjustments allocated to PV-17.',
      'handoff-owner': 'Fictional accounts-team reviewer',
      'handoff-action': 'Seek allocation confirmation for the 7 February entry before proposing a revised balance or chasing PV-17.'
    })
  });

  function buildSampleRecord(kind) {
    if (!format || !SAMPLE_FIELDS[kind]) return null;
    return format.createRecord(SAMPLE_FIELDS[kind]);
  }

  function serializeSample(kind) {
    const record = buildSampleRecord(kind);
    return record ? format.serializeRecord(record) : null;
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = { SAMPLE_FIELDS, buildSampleRecord, serializeSample };
  }

  if (typeof document === 'undefined') return;

  const earlierButton = document.getElementById('sample-earlier');
  const laterButton = document.getElementById('sample-later');
  const status = document.getElementById('sample-status');
  if (!earlierButton || !laterButton || !status) return;

  const pendingDownloadUrls = new Set();

  function revokePendingDownloads() {
    pendingDownloadUrls.forEach((url) => {
      URL.revokeObjectURL(url);
    });
    pendingDownloadUrls.clear();
  }

  window.addEventListener('pagehide', revokePendingDownloads);

  function downloadSample(kind) {
    const text = serializeSample(kind);
    const isEarlier = kind === 'earlier';
    if (text === null || typeof Blob === 'undefined' || typeof URL === 'undefined' ||
        typeof URL.createObjectURL !== 'function' || typeof URL.revokeObjectURL !== 'function') {
      status.textContent = 'Sample download is unavailable in this browser. You can use the author desk or blank worksheet instead.';
      return;
    }

    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    pendingDownloadUrls.add(url);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = isEarlier ? 'fictional-earlier-handoff.json' : 'fictional-later-handoff.json';
    try {
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      status.textContent = isEarlier
        ? 'Earlier fictional handoff download prepared.'
        : 'Later fictional follow-up handoff download prepared.';
      setTimeout(() => {
        if (pendingDownloadUrls.delete(url)) URL.revokeObjectURL(url);
      }, 1000);
    } catch {
      anchor.remove();
      if (pendingDownloadUrls.delete(url)) URL.revokeObjectURL(url);
      status.textContent = 'Sample download could not be started in this browser.';
    }
  }

  earlierButton.addEventListener('click', () => downloadSample('earlier'));
  laterButton.addEventListener('click', () => downloadSample('later'));
})();
