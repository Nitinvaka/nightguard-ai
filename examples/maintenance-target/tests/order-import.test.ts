import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuantity, subtotalCents } from '../src/order-import.js';

test('reads decimal quantities, including zero padding and the maximum', () => {
  assert.equal(parseQuantity('008'), 8);
  assert.equal(parseQuantity('010'), 10);
  assert.equal(parseQuantity('999'), 999);
});

test('rejects partial numbers, signs, whitespace, zero and oversized quantities', () => {
  for (const raw of ['', '0', '000', '2x', '0xA', ' 2', '2 ', '2.5', '-2', '+2', '1e2', '1000']) {
    assert.throws(() => parseQuantity(raw), RangeError, raw);
  }
});

test('totals a multi-item order in cents', () => {
  assert.equal(subtotalCents([{unitCents: 1250, quantity: '003'}, {unitCents: 625, quantity: '2'}]), 5000);
});

test('rejects empty orders, invalid prices and unsafe arithmetic', () => {
  assert.throws(() => subtotalCents([]), RangeError);
  for (const unitCents of [-1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => subtotalCents([{unitCents, quantity:'2'}]), RangeError);
  }
  assert.throws(() => subtotalCents([{unitCents:Number.MAX_SAFE_INTEGER, quantity:'1'},
    {unitCents:1, quantity:'1'}]), RangeError);
});
