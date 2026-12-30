export async function readAllRows(makeQuery, signal) {
  const pageSize = 500;
  const rows = [];
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await makeQuery().range(start, start + pageSize - 1).abortSignal(signal);
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

export function writeUnpaidBill(client, userId, billId, payload) {
  const eligible = Object.hasOwn(payload, 'amount')
    ? 'and(or(status.neq.Paid,status.is.null),or(is_final.eq.false,is_final.is.null))'
    : 'status.neq.Paid,status.is.null';
  return client.from('bills').update(payload).eq('id', billId).eq('user_id', userId)
    .or(eligible).select('id').maybeSingle().abortSignal(AbortSignal.timeout(8000));
}

const UNDO = {
  paid: { change: { status: 'Unpaid', paid_date: null }, only: 'status.eq.Paid' },
  final: { change: { is_final: false, final_date: null }, only: 'status.neq.Paid,status.is.null' },
};

export function undoBill(client, userId, billId, field) {
  const { change, only } = UNDO[field];
  return client.from('bills').update(change).eq('id', billId).eq('user_id', userId)
    .or(only).select('id').maybeSingle().abortSignal(AbortSignal.timeout(8000));
}
