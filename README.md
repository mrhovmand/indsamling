# Indsamling

En selvstændig app, der samler tegninger og oplysninger til en ny byggeplads-app
(i stil med Stejlepladsen etape 2). Administrator opretter et projekt pr. plads og sender
et link plus en kode til den, der skal lægge filer op. Når alt er samlet, hentes det som
én zip-pakke, som gives til Claude.

## Filer
- `index.html`, `style.css` – skærmen
- `data.js` – kategorierne (ret her for at tilføje eller fjerne en kategori)
- `app.js` – skærme, upload, kø, pakke
- `backend.js` – lager: Supabase når `config.js` er udfyldt, ellers prøve-udgave i browseren
- `zip.js` – zip uden bibliotek
- `sw.js` – service worker (offline + opdatering)
- `config.js` – Supabase URL og offentlig nøgle. Aldrig hemmelige nøgler.
- `supabase/opsaetning.sql`, `supabase/VEJLEDNING.md` – database og vejledning

## Pakken (zip)
```
manifest.json          projektinfo, noter, status og filliste
LÆS_MIG.txt            kort forklaring og status pr. kategori
01_projektinfo/ …      en mappe pr. kategori
```

## Udgivelse
- Ret `VERSION` i `sw.js` og `APP_VERSION` i `app.js` ved hver udgivelse.
- Kommer der en ny fil til, skal den med i `SHELL` i `sw.js`.

## Status
Version 0.1.0 er en første prøve. Prøve-udgaven (uden Supabase) er afprøvet i browser.
Databasens adgangsregler er afprøvet i en lokal Postgres. Forbindelsen til et rigtigt
Supabase-projekt (login, anonym adgang, fil-lager) er endnu ikke afprøvet, fordi projektet
ikke er oprettet.
