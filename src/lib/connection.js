import { supabase } from './supabase';
import { withTimeout } from './utils';

// navigator.onLine is also true on a signal too weak to use. A session that can
// be refreshed is the real sign that saving will work.
export async function isConnected() {
  if (!navigator.onLine) return false;
  try {
    const { data } = await withTimeout(supabase.auth.getSession(), 5000);
    return Boolean(data.session);
  } catch {
    return false;
  }
}
