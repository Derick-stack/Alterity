// If you change this, also change connect-src in every page's Content-Security-Policy (tests check they match).
export const SUPABASE_URL = 'https://tkibyqkudkttsuruasyd.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRraWJ5cWt1ZGt0dHN1cnVhc3lkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI4MDUzNjIsImV4cCI6MjEwODM4MTM2Mn0.Kgc6K93UtFkkmZ8BcWs1uXLe4LTcT0QKHxaZJTEwSNQ';

export const supabaseConfigured = Boolean(
  SUPABASE_URL.startsWith('https://') &&
  !SUPABASE_URL.includes('YOUR_PROJECT_REF') &&
  SUPABASE_ANON_KEY.length > 20 &&
  !SUPABASE_ANON_KEY.includes('YOUR_SUPABASE_ANON_KEY')
);
// "Continue with Google". Turn on only after enabling the Google provider in Supabase
// (Authentication → Sign In / Providers → Google, with a Google Cloud OAuth client); until then
// the button would only lead to a Supabase error page.
export const GOOGLE_SIGN_IN = false;

// Web push reminders (optional). Generate a key pair with `npx web-push generate-vapid-keys`,
// put the PUBLIC key here and the private key in the send-reminders function's secrets.
// Leave empty to keep reminders in-tab only.
export const VAPID_PUBLIC_KEY = 'BMc_CYpv-9FzkrGd6N7D5Ucg9NlyZszcL_ru2VAxLzjUwm_VA3Fj_9kWr1TbhwwIASJQ8-BkR2NHM89ctkOp8xE';

// The Supabase library is large, so pages load it only when someone may be signed in: a saved
// session in this browser, or a sign-in link (magic link, confirmation, Google) landing on the page.
export function mayHaveSession() {
  if (!supabaseConfigured) return false;
  try {
    if (Object.keys(localStorage).some(key => /^sb-.+-auth-token$/.test(key))) return true;
  } catch { return true; }
  return /access_token=|refresh_token=|[?&]code=|error_description=|type=(signup|recovery|magiclink|invite|email)/.test(location.hash + location.search);
}
