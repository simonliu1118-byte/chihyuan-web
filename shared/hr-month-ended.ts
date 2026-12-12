/** A month has ended once today (Taiwan date, YYYY-MM-DD) is after its last day; the last day itself is not yet ended. */
export function monthHasEnded(month: string, today: string): boolean {
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  return today > last;
}
