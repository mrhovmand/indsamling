# Opsætning af deling (Supabase) – Indsamling

Det tager ca. 10 minutter og er nemmest fra computeren. Du skal kun gøre det én gang.
Indtil det er gjort, kører appen som prøve-udgave, hvor alt kun gemmes på den enhed, den åbnes på.

1. **Opret projekt:** Log ind på supabase.com (samme konto som til Stejlepladsen-appen), og tryk **New project**.
   - Name: `indsamling`
   - Database password: tryk **Generate a password** og gem den et sikkert sted (den skal ikke bruges i appen).
   - Region: **Central EU (Frankfurt)**
   - Plan: **Free**. Tryk **Create new project**, og vent 1–2 minutter.
   - Gratisplanen tillader to aktive projekter. Får du besked om, at grænsen er nået, så sig det til Claude, før du gør mere.
2. **Opret tabeller:** Venstre menu → **SQL Editor** → **New query**. Åbn `supabase/opsaetning.sql`, kopiér alt, sæt det ind og tryk **Run**. Der skal stå "Success. No rows returned".
3. **Tillad anonyme brugere:** Venstre menu → **Authentication** → **Sign In / Providers**.
   - **Allow new users to sign up** skal være slået **til**.
   - **Allow anonymous sign-ins** skal slås **til**. Tryk **Save**.
   - Det er det, der gør, at Jonas kan åbne sit projekt med link og kode uden at have en konto. En anonym bruger kan intet, før han har skrevet en rigtig kode til et rigtigt link.
4. **Opret din administrator-bruger:** **Authentication** → **Users** → **Add user** → **Create new user**.
   - Email: din egen mail
   - Password: en adgangskode, du selv vælger (lang, og ikke en du bruger andre steder)
   - Sæt flueben i **Auto Confirm User** → **Create user**.
5. **Gør brugeren til administrator:** **SQL Editor** → **New query**. Sæt linjen herunder ind, ret mailadressen til din egen, og tryk **Run**. Der skal stå "Success".

   ```sql
   insert into public.ind_admins select id from auth.users where email = 'DIN@MAIL.DK' on conflict do nothing;
   ```
6. **Send to værdier til Claude:**
   - **Project URL** (ser ud som `https://abcdefgh.supabase.co`) – findes under **Project Settings → Data API** eller via **Connect** øverst.
   - **Publishable key** (starter med `sb_publishable_`) – findes under **Project Settings → API Keys**. Har projektet kun den gamle slags, så brug **anon public**.
   - Send **aldrig** "secret"/"service_role"-nøglen, database-adgangskoden eller din administrator-adgangskode.

De to værdier skrives i `config.js`. Projektkoderne vælger du selv i appen – dem skal Claude heller ikke have.

## Sådan er adgangen skruet sammen
- Kun du (administrator) kan oprette projekter, se dem alle, hente pakken, skifte kode og slette.
- Den, der får et link og en kode, kan kun se og lægge op i det ene projekt. Han kan ikke se, at der findes andre.
- Koden gemmes kun som en hash. Otte forkerte forsøg på et link spærrer det i et kvarter.
- Skifter du koden, bliver alle, der har åbnet projektet, bedt om den nye.
- Tabellerne kan ikke læses direkte udefra. Al adgang går gennem funktioner i databasen, som tjekker, hvem der spørger.

## Godt at vide
- **Plads:** Gratisplanen har 1 GB til filer, og den enkelte fil må højst være 50 MB. Store A1-tegninger som PDF fylder typisk 1–10 MB. Når en plads er færdig og pakken er hentet, kan projektet slettes i appen, så pladsen bliver fri.
- **Pause:** Gratis projekter sættes på pause efter en uges inaktivitet. Sker det, så log ind på supabase.com og tryk **Restore**. Filer, der er lagt i kø på telefonen imens, sendes, når projektet kører igen.
- **Skift din egen adgangskode:** Authentication → Users → klik på brugeren → skift password.
