# Apple Pay og push på iPhone

## Sikker oppsettstatus

Edge Functionen `apple-pay` er deployet til prosjektet og krever en privat integrasjonstoken. Nye betalingstabeller har RLS aktivert og gir ingen direkte tilgang til `anon` eller `authenticated`; bare Edge Functionens `service_role` kan lese og skrive dem. Integrasjonen starter deaktivert. Et kjøp blir et utkast, og blir ikke lagt til i Budsjette før du trykker **Lagre** i registreringsvinduet.

Tokenen ligger i Supabase Edge Secrets og i en ignorert lokal fil på maskinen der Supabase CLI ble kjørt: `supabase/.temp/apple-pay-integration-token.txt`. Den er ikke lagt i GitHub eller denne veiledningen. Bruk samme token i Budsjette-innstillingen og i snarveiens header. Ikke del eller legg den i snarvei-eksporten.

## Klargjør Budsjette på iPhone

1. Åpne Budsjette i Safari, trykk **Del**, velg **Legg til på Hjem-skjerm**, og åpne deretter appikonet. iPhone krever at en webapp er lagt på Hjem-skjermen før den kan be om push-tillatelse.
2. Gå til **Innstillinger → Apple Pay og varsler**.
3. Lim inn integrasjonstokenet i feltet og trykk **Lagre**.
4. Trykk **Aktiver push på denne enheten** og godkjenn iOS-varselet.
5. Trykk **Test varsel**. Fortsett først når testvarselet kommer fram.
6. Trykk **Simuler Apple Pay-kjøp**. Testvarselet skal ha testbutikk og 123,45 kr. Trykk på det, kontroller forhåndsutfylt beløp/butikk/dato og lukk simuleringen. Testen skal ikke lage en budsjettføring.
7. Når simuleringen virker, kan du aktivere reelle innlesinger med **Aktiver Apple Pay-innlesing etter test**. Du kan slå den av igjen her.

## Oppdater den eksisterende snarveien

Behold Wallet-transaksjonstriggeren og kortvalget du allerede har satt opp. Inne i snarveien, legg til eller kontroller disse handlingene i rekkefølge:

1. **Hent gjeldende dato**.
2. **Formater dato**: egendefinert format `yyyy-MM-dd'T'HH:mm:ssZZZZZ`. Dette blir tidspunktet snarveien kjørte, siden Wallet-inputen ikke tilbyr transaksjonsdato.
3. **Ordbok** med:
   - `amount` → transaksjonsvariabelen **Amount**
   - `merchant` → **Merchant**
   - `card` → **Card**
   - `date` → formatert dato fra forrige handling
4. **Hent innholdet i URL**:
   - URL: `https://frszuijswnvscupcolpw.supabase.co/functions/v1/apple-pay`
   - Metode: `POST`
   - Request Body: `JSON`, bruk ordboken
   - Header: `X-Budsjette-Integration-Token` = samme lokale token som du lagret i Budsjette
5. **Vis resultat** mens du tester. Når integrasjonen er på, skal svaret inneholde `accepted: true`, `duplicate: false` og et utkast-ID. Ved gjentatt identisk kall blir `duplicate: true`, og det sendes ikke et nytt varsel.

Ikke legg til Supabase service-role-nøkkel eller anon-nøkkel i snarveien. Integrasjonstokenet er den eneste legitimasjonen for dette endepunktet. Beløp og forhandler må være til stede; hvis dato mangler eller er tom, serveren bruker mottakstidspunktet. Ugyldig beløp eller forhandler avvises uten å opprette utkast.

## Feilsøking og personvern

- Hvis **Test varsel** ikke kommer, kontroller iOS-varselstillatelsen og at Budsjette er åpnet fra Hjem-skjermikonet.
- Hvis snarveien får `401`, lim inn tokenet på nytt i både Budsjette og snarveien.
- Hvis den får `integration_disabled`, slå på **Apple Pay-innlesing** etter at push og simulering er testet.
- Avviste og bekreftede utkast forblir private. Merchant-kategori lagres som et forslag etter at du selv har lagret en føring.
- Appikonets badge krever iOS-støtte for webapp-badging og at Budsjette er installert på Hjem-skjermen.
