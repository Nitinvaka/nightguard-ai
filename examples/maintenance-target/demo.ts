import { subtotalCents } from './src/order-import.js';
import { shippingCents, type Tier } from './src/shipping.js';

const orders: { id: string; tier: Tier; domestic: boolean; lines: {unitCents:number; quantity:string}[] }[] = [
  { id: 'ORD-1001', tier:'standard', domestic:true, lines: [{unitCents: 1250, quantity:'003'}, {unitCents:625, quantity:'2'}] },
  { id: 'ORD-1002', tier:'plus', domestic:true, lines: [{unitCents: 2499, quantity:'1'}] },
  { id: 'ORD-1003', tier:'standard', domestic:true, lines: [{unitCents: 999, quantity:'2x'}] },
  { id: 'ORD-1004', tier:'plus', domestic:false, lines: [{unitCents: 2500, quantity:'2'}] }
];

for (const {id, lines, tier, domestic} of orders) {
  try {
    const subtotal = subtotalCents(lines);
    console.log(id, 'accepted · subtotal (cents)', subtotal, 'shipping (cents)', shippingCents(subtotal, tier, domestic));
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    console.log(id, 'rejected ·', error.message);
  }
}
