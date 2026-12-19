export type Tier = "standard" | "plus";

const STANDARD_FREE_THRESHOLD_CENTS = 5000;
const PLUS_FREE_THRESHOLD_CENTS = 2500;
const INTERNATIONAL_SHIPPING_CENTS = 1599;
const DOMESTIC_SHIPPING_CENTS = 499;

export function qualifiesForFreeShipping(
  subtotalCents: number,
  tier: Tier,
  domestic: boolean,
): boolean {
  if (!domestic) {
    return false;
  }

  const threshold =
    tier === "plus" ? PLUS_FREE_THRESHOLD_CENTS : STANDARD_FREE_THRESHOLD_CENTS;
  if (subtotalCents >= threshold) {
    return true;
  } else {
    return false;
  }
}

export function canExpedite(
  domestic: boolean,
  inStock: boolean,
  hazardous: boolean,
): boolean {
  if (domestic && inStock && !hazardous) {
    return true;
  } else {
    return false;
  }
}

export function shippingCents(
  subtotalCents: number,
  tier: Tier,
  domestic: boolean,
): number {
  if (!Number.isSafeInteger(subtotalCents) || subtotalCents < 0) {
    throw new RangeError("subtotalCents must be a nonnegative safe integer");
  }

  if (!domestic) {
    return INTERNATIONAL_SHIPPING_CENTS;
  }

  return qualifiesForFreeShipping(subtotalCents, tier, domestic)
    ? 0
    : DOMESTIC_SHIPPING_CENTS;
}
