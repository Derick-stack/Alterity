// The account server writes its errors for developers. These are the words people see instead.
const PLAIN = [
  [/invalid login credentials/, 'That email and password do not match. Check for typos, or reset your password.'],
  [/email not confirmed/, 'Please confirm your email first. Check your inbox (and spam folder) for the link.'],
  [/already (?:been )?registered/, 'An account with this email already exists. Try signing in instead.'],
  [/rate limit|too many/, 'Too many attempts. Please wait a minute and try again.'],
  [/failed to fetch|load failed|network/, 'Could not reach the server. Check your connection and try again.'],
  [/should be different/, 'Your new password must be different from your old one.'],
  [/session missing|session_not_found|jwt|refresh token|token is expired/, 'You’ve been signed out. Sign in again, then try once more.'],
  [/unable to validate email|email address .*invalid/, 'That email address doesn’t look right. Check it for typos.'],
  [/non-2xx|edge function|functions?(?:http|relay|fetch)error/, 'The server couldn’t do that just now. Nothing was changed. Try again in a minute.']
];

/** What to tell someone about an error, in plain words. A message that's already plain is shown as it is. */
export function plainError(error, otherwise = 'Something went wrong. Please try again.') {
  const message = String(error?.message || '').toLowerCase();
  if (error?.status === 429) return PLAIN[3][1];
  return PLAIN.find(([pattern]) => pattern.test(message))?.[1] || error?.message || otherwise;
}
