# Manuelle lønnsperioder og delt visning

Prosjektet bruker fortsatt én rad per eier i `public.budsjette_state`. Feltet `revision` brukes ved samtidige endringer. RLS på grunntabellen skal være aktivert, og policyene i `schema.sql` skal begrense lesing, oppretting og oppdatering til radens eier.

## Oppgradering av en eksisterende installasjon

`finance.sql` forutsetter den eksisterende detaljvisningen i `public-budget.sql` og eierkoblingen i `shared-edit.sql`. Kjør bare `finance.sql` i denne installasjonen. Skriptet beholder funksjonssignaturen for eldre klienter, lager `edit_shared_entry` og oppdaterer `budsjette_public` i samme transaksjon. Det endrer ingen lagrede budsjettrader. Ikke kjør delingsskriptene for en privat installasjon.

Alle med lenken kan opprette, endre og slette føringer og redigere lønn. Nye offentlige felt heter `sharedDescription` og `sharedSubcategory`. Eksisterende `note`, `subcategoryName`, personlige budsjettplaner og kontodetaljer er ikke med i visningen. Ved tilbakeføring må begge redigeringsfunksjoner og visningen vurderes samlet. Den gamle funksjonen bruker den nye.

## Perioder og beregninger

Aktiv periode har ingen bindende sluttdato. Eldre klienter kan ha lagret en anslått `endDate`. Ved manuell opprettelse settes foregående periodes sluttdato til dagen før ny start. Flytting av grensen fordeler føringer etter dato uten å endre ID. Valgfri `plannedPayday` brukes bare til prognoser.

Underbeløp ligger i `allocations[].children` med underkategoriens ID som nøkkel. De fordeler hovedbeløpet uten å legges til totalen. Budsjettavvik er planlagte utbetalinger minus forbruk, sparing og gjeldsbetalinger. Spareandel er registrert sparing delt på inntekt inkludert justeringer. Prognosen trekker gjennomsnittlig dagsforbruk for gjenværende hele dager før lønn fra dagens disponible beløp.

Ved første åpning av eierens budsjett suppleres manglende kategorier og forslag én gang. Eksisterende valg beholdes. Innstillingen `categoryPack` markerer at dette er gjort. Ingen nye perioder opprettes ved innlogging.
