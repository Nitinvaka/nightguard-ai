import test from 'node:test';
import assert from 'node:assert/strict';
import { canExpedite, qualifiesForFreeShipping, shippingCents } from '../src/shipping.js';

for (const [tier, threshold] of [['standard',5000],['plus',2500]] as const) {
  test(tier + ' domestic shipping includes the exact threshold', () => {
    for (const [subtotal, cost] of [[0,499],[threshold-1,499],[threshold,0],[threshold+1,0]] as const) {
      assert.equal(qualifiesForFreeShipping(subtotal,tier,true),cost === 0);
      assert.equal(shippingCents(subtotal,tier,true),cost);
    }
  });
  test(tier + ' international shipping stays paid', () => {
    assert.equal(qualifiesForFreeShipping(10000,tier,false),false);
    assert.equal(shippingCents(10000,tier,false),1599);
  });
}
test('shipping rejects invalid cent amounts before applying rates', () => {
  for (const amount of [-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1]) {
    for (const domestic of [true,false]) {
      assert.throws(()=>shippingCents(amount,'standard',domestic),RangeError);
    }
  }
});
test('only domestic, stocked, nonhazardous goods can be expedited', () => {
  for (const domestic of [true,false]) {
    for (const stock of [true,false]) {
      for (const hazardous of [true,false]) {
        assert.equal(canExpedite(domestic,stock,hazardous),domestic && stock && !hazardous);
      }
    }
  }
});
