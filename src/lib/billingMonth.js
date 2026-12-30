const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

// Safari returns Invalid Date for new Date('January 2027'), so read the label directly.
export function parseBillingMonth(label) {
  const [, name, year] = /^\s*([a-z]+)\s+(\d{4})\s*$/i.exec(label ?? '') || [];
  const month = MONTHS.indexOf(name?.toLowerCase());
  return month < 0 ? null : new Date(Number(year), month, 1);
}
