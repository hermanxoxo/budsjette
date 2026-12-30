# Apple Pay probe (prototype)

The probe verifies which Wallet transaction fields a real iPhone Shortcut can pass to Budsjette. It does not write to Supabase tables, create a draft, send a push notification, or log transaction values.

## Current setup

The probe is deployed to the existing Supabase project at `https://frszuijswnvscupcolpw.supabase.co/functions/v1/apple-pay-probe`. Its private token is already stored in Supabase Edge Secrets. Use the token provided in the setup conversation in your personal Shortcut's `X-Budsjette-Probe-Token` request header. Treat it like a password; rotate it if the Shortcut is shared or the token is exposed.

The function uses its own token check because Shortcuts cannot safely use a Supabase service-role key. It does not use a service-role key at all. The platform JWT check is disabled for this endpoint, but the custom random token remains required.

## Configure a test automation

On iPhone, create a Personal Automation with the Wallet transaction trigger and select the card(s) to test. Run a Shortcut immediately after the trigger and pass the transaction input into that Shortcut.

In the Shortcut, make a Dictionary with these keys:

- `amount`: select the transaction input's Amount detail.
- `merchant`: select the transaction input's Merchant detail.
- `date`: select its Date detail if iOS offers it. Leave this key out if not; do not substitute the current date during the probe.

Use **Get Contents of URL** with method `POST`, JSON request body set to that Dictionary, `Content-Type: application/json`, and the `X-Budsjette-Probe-Token` header. The URL is `https://frszuijswnvscupcolpw.supabase.co/functions/v1/apple-pay-probe`. Add **Show Result** after the request. The response lists each field as available/unavailable, its type and value, and confirms `stored: false`.

Apple's guide confirms a Wallet transaction trigger but does not enumerate the data fields passed to Shortcuts. The field picker and returned values must therefore be checked on the user's iPhone/iOS version. This probe only establishes what the chosen Wallet automation can pass; merchant and amount can vary by card, terminal, and transaction type.
