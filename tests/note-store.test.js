import assert from 'node:assert/strict';
import test from 'node:test';
import {createNoteStore} from '../site/fit/note-store.js';

test('a new release starts empty and keeps old annotation text in history', t => {
  const values = new Map();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() { return values.size; },
      key(index) { return [...values.keys()][index] ?? null; },
      getItem(key) { return values.get(key) ?? null; },
      setItem(key, value) { values.set(key, value); }
    }
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  });
  const v2 = {id: '8136eba201e1', label: 'V2'};
  const v3 = {id: 'add420382a17', label: 'V3'};
  const valid = note => typeof note?.text === 'string';
  const old = createNoteStore('jacket', v2, {valid});
  const other = createNoteStore('another-jacket', v2, {valid});
  const current = createNoteStore('jacket', v3, {previous: [v2], valid});
  old.write([{text: '旧领口'}]);
  other.write([{text: '另一款标注'}]);

  assert.deepEqual(current.read(), []);
  assert.deepEqual(current.history(), [{version: v2, items: [{text: '旧领口'}]}]);
  current.write([{text: '新领口', version: 'V3'}]);
  assert.deepEqual(current.read(), [{text: '新领口', version: 'V3'}]);
  assert.deepEqual(old.read(), [{text: '旧领口'}]);
  assert.deepEqual(old.history(), [{version: v3, items: [{text: '新领口', version: 'V3'}]}]);
});
