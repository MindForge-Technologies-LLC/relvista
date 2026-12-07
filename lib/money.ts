/** Parse decimal dollars without multiplying a floating-point amount. */
export function parseMoney(
  value: unknown,
  maximum = 100_000_000_000,
): number | null {
  if (typeof value !== "string" || !/^\d+(?:\.\d{1,2})?$/.test(value.trim()))
    return null;
  const [whole, fraction = ""] = value.trim().split(".");
  const minor = BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
  return minor <= BigInt(maximum) ? Number(minor) : null;
}

export function moneyInput(minor: number): string {
  return `${Math.trunc(minor / 100)}.${String(minor % 100).padStart(2, "0")}`;
}

/**
 * Minor units as an exact decimal string, for anything that leaves the app.
 *
 * Takes the amount as a *string* because that is how a `bigint` sum arrives
 * from Postgres, and a report total can exceed what a JavaScript number holds
 * exactly. No division happens here at all — the last two digits are the
 * cents — so there is nothing to round. `moneyInput` above does the same job
 * for a single deal's value in a form field, where a number is already safe.
 */
export function minorToDecimal(minor: string): string {
  if (!/^-?\d+$/.test(minor)) throw new Error("Not an integer amount");
  const negative = minor.startsWith("-");
  const digits = (negative ? minor.slice(1) : minor).padStart(3, "0");
  return `${negative ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/**
 * The same exact amount, grouped for reading: "12,000.00".
 *
 * `minorToDecimal` is for files, where a comma would be a column break.
 * This is for a person's eye, where "$1200000.00" has to be counted digit by
 * digit. The grouping is done on the string, so it is exact at any size.
 */
export function minorToDisplay(minor: string): string {
  const [whole, cents] = minorToDecimal(minor).split(".") as [string, string];
  const negative = whole.startsWith("-");
  const digits = negative ? whole.slice(1) : whole;
  return `${negative ? "-" : ""}${digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${cents}`;
}
