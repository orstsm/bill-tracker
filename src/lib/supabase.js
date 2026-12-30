import { AuthClient } from '@supabase/auth-js';
import { PostgrestClient } from '@supabase/postgrest-js';
import { withTimeout } from './utils';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn('Supabase URL or Anon Key is missing. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file.');
}

// The app only signs in and reads tables, so it loads just those two parts of
// supabase-js. The storage key is the one supabase-js uses, which keeps people
// signed in when they update.
const baseUrl = new URL(supabaseUrl || window.location.origin);
export const sessionStorageKey = `sb-${baseUrl.hostname.split('.')[0]}-auth-token`;

const auth = new AuthClient({
  url: new URL('auth/v1', baseUrl).href,
  headers: { Authorization: `Bearer ${supabaseAnonKey}`, apikey: supabaseAnonKey },
  storageKey: sessionStorageKey,
  autoRefreshToken: true,
  persistSession: true,
  detectSessionInUrl: true,
  flowType: 'implicit',
});

const database = new PostgrestClient(new URL('rest/v1', baseUrl).href, {
  headers: { apikey: supabaseAnonKey },
  fetch: async (input, init) => {
    const { data } = await withTimeout(auth.getSession(), 5000);
    // Without a session the database answers with empty lists, which would look
    // like an account with no bills. Fail instead, so the saved copy stays.
    if (!data.session) throw new Error('Not signed in, or the session could not be refreshed.');
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${data.session.access_token}`);
    return fetch(input, { ...init, headers });
  },
});

export const supabase = {
  auth,
  from: (table) => database.from(table),
  rpc: (name, args) => database.rpc(name, args),
};
