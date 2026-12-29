import assert from 'node:assert/strict';
import test from 'node:test';
import pkg from './package.json' with { type: 'json' };

test('Contributions declares a minimum plugin API, not an exact host release', () => {
  // A bare date pins one host build and rejects later patch releases.
  assert.equal(pkg.openclaw.compat.pluginApi, '>=2026.12.21');
});
