import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { changelog, version } from '../src/lib/changelog.js';
import { isDay } from '../src/lib/manila.js';

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const parts = (v) => v.split('.').map(Number);
const newer = (a, b) => { const [x, y] = [parts(a), parts(b)]; for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

test('package.json, the lockfile and the newest release agree on the version', () => {
  assert.equal(json('package.json').version, version);
  assert.equal(json('package-lock.json').version, version);
});

test('releases are newest first, with real dates and something to say', () => {
  for (const r of changelog) {
    assert.match(r.version, /^\d+\.\d+\.\d+$/, r.version);
    assert.ok(isDay(r.date), `${r.version} date ${r.date}`);
    assert.ok(r.title && r.changes.length, `${r.version} needs a title and changes`);
  }
  for (let i = 1; i < changelog.length; i += 1) {
    assert.ok(newer(changelog[i - 1].version, changelog[i].version), `${changelog[i - 1].version} must be newer than ${changelog[i].version}`);
    assert.ok(changelog[i - 1].date >= changelog[i].date, `${changelog[i - 1].version} is dated before ${changelog[i].version}`);
  }
});
