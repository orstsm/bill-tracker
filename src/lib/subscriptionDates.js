export function nextRenewal(renewalDate, cycle, savedAnchor) {
  const current = new Date(renewalDate);
  const anchorDay = savedAnchor ?? current.getUTCDate();
  const months = cycle === 'Monthly' ? 1 : 12;
  const year = current.getUTCFullYear();
  const month = current.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  current.setUTCFullYear(year, month, Math.min(anchorDay, lastDay));
  return { renewalDate: current.toISOString(), anchorDay };
}
