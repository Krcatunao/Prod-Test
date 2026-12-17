const fs = require('fs');
const path = require('path');

class StatusReporter {
  onBegin(config, suite) {
    this.startedAt = new Date().toISOString();
    this.rows = [];
  }

  onTestEnd(test, result) {
    let status = 'Blocked';
    if (result.status === 'passed') status = 'Pass';
    else if (result.status === 'failed' || result.status === 'timedOut' || result.status === 'interrupted') status = 'Fail';
    const annotations = (test.annotations || []).map(a => `${a.type || ''}:${a.description || ''}`).join(' | ');
    if (result.status === 'skipped' && /runs in .*project|exercised in Desktop|responsive viewport check runs in Mobile/i.test(annotations)) status = 'N/A';
    this.rows.push({
      project: (() => { try { return test.parent.project().name; } catch (_) { return ''; } })(),
      test: test.titlePath().join(' › '),
      status,
      durationMs: result.duration,
      retry: result.retry,
      error: result.error ? (result.error.message || String(result.error)).replace(/\s+/g, ' ').slice(0, 1000) : '',
      annotations
    });
  }

  onEnd(result) {
    const out = path.join(process.cwd(), 'output');
    fs.mkdirSync(out, { recursive: true });
    const cols = ['project', 'test', 'status', 'durationMs', 'retry', 'error', 'annotations'];
    const quote = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [cols.join(','), ...this.rows.map(r => cols.map(c => quote(r[c])).join(','))].join('\n');
    fs.writeFileSync(path.join(out, 'smoke-status.csv'), csv);
    const summary = {
      startedAt: this.startedAt,
      completedAt: new Date().toISOString(),
      overallStatus: result.status,
      counts: {
        pass: this.rows.filter(r => r.status === 'Pass').length,
        fail: this.rows.filter(r => r.status === 'Fail').length,
        blocked: this.rows.filter(r => r.status === 'Blocked').length,
        notApplicable: this.rows.filter(r => r.status === 'N/A').length
      },
      results: this.rows,
      safety: {
        paymentDetailsEntered: false,
        orderSubmissionAttempted: false,
        playerRosterChanged: false,
        cartCleanupRequired: true
      }
    };
    fs.writeFileSync(path.join(out, 'smoke-summary.json'), JSON.stringify(summary, null, 2));
  }
}
module.exports = StatusReporter;
