// Order exports carry integer fields as text, including zero-padded quantities.
export function parseQuantity(raw: string): number {
  if (!/^[0-9]{1,3}$/.test(raw)) throw new RangeError('Invalid quantity');
  const quantity = Number.parseInt(raw, 10);
  if (quantity === 0) throw new RangeError('Quantity must be positive');
  return quantity;
}

export function subtotalCents(lines: readonly { unitCents: number; quantity: string }[]): number {
  if (!lines.length) throw new RangeError('An order needs at least one item');
  let subtotal = 0;
  for (const line of lines) {
    if (!Number.isSafeInteger(line.unitCents) || line.unitCents < 0) {
      throw new RangeError('Invalid unit price');
    }
    subtotal += line.unitCents * parseQuantity(line.quantity);
    if (!Number.isSafeInteger(subtotal)) throw new RangeError('Subtotal exceeds safe range');
  }
  return subtotal;
}
