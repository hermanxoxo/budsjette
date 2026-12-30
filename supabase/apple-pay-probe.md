# Apple Pay probe (prototype)

The probe verifies which Wallet transaction fields a real iPhone Shortcut can pass to Budsjette. It does not write to Supabase tables, create a draft, send a push notification, or log transaction values.

## Deploy the probe

1. Install and authenticate the Supabase CLI for the existing project.
2. Generate a private random token (for example, `openssl rand -hex 32`). Do not put it in the repository or a `VITE_*` variable.
3. Set it as an Edge Function secret: `supabase secrets set APPLE_PAY_PROBE_TOKEN=<random-token> --project-ref frszuijswnvscupcolpw`.
4. Deploy: `supabase functions deploy apple-pay-probe --no-verify-jwt --project-ref frszuijswnvscupcolpw`.
5. Keep the same token in the personal Shortcut's `X-Budsjette-Probe-Token` request header. Treat it like a password. Rotate it with `supabase secrets set` if the Shortcut is shared or the token is exposed.

The function uses its own token check because Shortcuts cannot safely use a Supabase service-role key. It does not use a service-role key at all. `--no-verify-jwt` disables only the platform JWT check for this endpoint; the custom random token remains required.

## Configure a test automation

On iPhone, create a Personal Automation with the Wallet transaction trigger and select the card(s) to test. Run a Shortcut immediately after the trigger and pass the transaction input into that Shortcut.

In the Shortcut, make a Dictionary with these keys:

- `amount`: select the transaction input's Amount detail.
- `merchant`: select the transaction input's Merchant detail.
- `date`: select its Date detail if iOS offers it. Leave this key out if not; do not substitute the current date during the probe.

Use **Get Contents of URL** with method `POST`, JSON request body set to that Dictionary, `Content-Type: application/json`, and the `X-Budsjette-Probe-Token` header. The URL is `https://frszuijswnvscupcolpw.supabase.co/functions/v1/apple-pay-probe`. Add **Show Result** after the request. The response lists each field as available/unavailable, its type and value, and confirms `stored: false`.

Apple's guide confirms a Wallet transaction trigger but does not enumerate the data fields passed to Shortcuts. The field picker and returned values must therefore be checked on the user's iPhone/iOS version. This probe only establishes what the chosen Wallet automation can pass; merchant and amount can vary by card, terminal, and transaction type.
