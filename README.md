# AVELUNE Studio

Portfolio sajt fiktivnog studija profesionalne šminke. Početna prikazuje ponudu iz baze, galeriju i kontakt, a javno zakazivanje upisuje probne termine. Probni panel deli istu sesiju sa zakazivanjem. Privatni panel ima svoj raspored i ponudu, uz prijavu vlasnice preko Supabase Auth.

## Lokalni pregled

Potreban je Node.js 22.12 ili noviji. Preporučena je LTS grana Node.js 24.

```sh
npm ci
npm run dev -- --port 3210
```

Otvorite [lokalnu početnu](http://127.0.0.1:3210/), [zakazivanje](http://127.0.0.1:3210/zakazivanje) ili [probni panel](http://127.0.0.1:3210/demo/admin). Zadržite isti pregledač za zakazivanje i panel. Za odvojenu probu otvorite anonimni prozor. Na potvrdi možete otvoriti panel direktno na dan rezervacije. Koristite dugme **Popunite probnim podacima** ili sopstvene izmišljene podatke. Za početne uzorke u panelu izaberite nedeljni prikaz i pogledajte naredne dane.

Ako `DATABASE_URL` nije podešen, skripta pokreće lokalni PostgreSQL na povratnoj adresi `127.0.0.1`, primenjuje migraciju i učitava početnu ponudu. Lokalni podaci se čuvaju u ignorisanom folderu `.avelune-postgres/`. Ugrađeni paket podržava uobičajene varijante Windowsa, macOS-a i Linuxa prikazane u svojoj dokumentaciji. Za druge platforme možete povezati sopstvenu Postgres instancu, primeniti migraciju i seed i zadati `DATABASE_URL`. [Embedded Postgres](https://www.npmjs.com/package/embedded-postgres)

Za pregled produkcijskog builda prvo zaustavite razvojni server, pa koristite sledeće komande.

```sh
npm run build
npm start -- --port 3210
```

## Baza na Supabase-u

1. Napravite Supabase projekat u regionu blizu regiona aplikacije.
2. U SQL Editor-u primenite [migraciju](supabase/migrations/001_avelune.sql), zatim [početne podatke](supabase/seed.sql). Isto možete uraditi kroz migracije Supabase CLI-ja. Migracija i seed predviđeni su da se izvrše jednom na novoj bazi.
3. U **Connect** kopirajte Postgres adresu. Za Vercel koristite **Transaction pooler** na portu 6543. Kod koristi parametrizovane upite bez imenovanih pripremljenih iskaza. URL sa lozinkom čuvajte samo kao serversku tajnu. Koristite TLS sa proverom sertifikata. Po potrebi postavite Supabase CA kao `DATABASE_CA` i izostavite SSL parametre iz adrese kako bi se primenila podešavanja iz aplikacije. [Supabase povezivanje sa Postgresom](https://supabase.com/docs/guides/database/connecting-to-postgres)
4. Iskopirajte [primer okruženja](.env.example) u `.env.local` za lokalnu konfiguraciju ili unesite iste vrednosti u podešavanja hostinga. Ključeve i lozinke nemojte čuvati u repozitorijumu. Možete generisati `SESSION_SECRET` komandom `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.

### Model podataka

| Tabela | Sadržaj |
| --- | --- |
| `workspaces`, `sessions` | Početni prostor, privatni prostor vlasnice i zasebni demo prostori sa heširanim tokenima i istekom. |
| `services` | Cena, trajanje, opis i status prikaza. Upotrebljene usluge se arhiviraju po uklanjanju. |
| `weekly_intervals`, `date_exceptions`, `exception_intervals` | Nedeljno radno vreme i potpune zamene rasporeda po datumu. Granica 1440 označava narednu ponoć. |
| `occupancy` | Rezervacije i blokade. Čuva početak i kraj kao `timestamptz`, stanje i podatke usluge u trenutku rezervacije. |
| `request_keys`, `rate_limits`, `email_outcomes` | Rezultati ponovljenih zahteva, ograničenje učestalosti i pregled i ishod poruka po primaocu. |

Server izvodi obračun u zoni `Europe/Belgrade`. Upisi i promene koriste transakciju i zaključavaju red radnog prostora. Uz to, Postgres ograničenje `EXCLUDE USING gist` sprečava preklapanja aktivnih rezervacija i blokada, a susedne intervale dozvoljava. Tabele su u šemi `avelune`, sa uključenim RLS-om bez javnih politika i bez javnih RPC funkcija. Šemu ostavite van liste izloženih šema Data API-ja. [Postgres ograničenja opsega](https://www.postgresql.org/docs/current/rangetypes.html#RANGETYPES-CONSTRAINT)

Probna sesija traje 24 sata od kreiranja. Reset vraća početne podatke samo te sesije. Kreiranje novih sesija ujedno čisti istekle prostore i stare brojače. Za vremenski zakazano čišćenje kada demo nema poseta, u Supabase Cron možete koristiti sledeće upite.

```sql
delete from avelune.workspaces
where id in (select workspace_id from avelune.sessions where expires_at <= now());
delete from avelune.rate_limits where window_start < now() - interval '2 days';
```

### Privatni nalog

U Supabase Auth omogućite e-mail i lozinku, isključite javnu registraciju i u **Authentication → Users** dodajte potvrđen nalog vlasnice. Preuzmite njegov UUID za `SALON_OWNER_ID` i unesite `SUPABASE_URL` i `SUPABASE_PUBLISHABLE_KEY`. Za prijavu otvorite `/admin/prijava`. Server proverava UUID vlasnice i pre prikaza stranice i pri svakom privatnom API pozivu. Privatni radni prostor dobija početnu ponudu i radno vreme prilikom prvog pristupa podacima. [Supabase Auth](https://supabase.com/docs/guides/auth/passwords)

### Kontakti i mejl

`SALON_INSTAGRAM` prihvata HTTPS adresu Instagram profila, `SALON_PHONE` broj telefona, a `SALON_EMAIL` e-mail za kontakt. Javna stranica prikazuje status za prazne kanale. Grupni upit je probni formular za najmanje tri osobe, sa potvrdom na ekranu.

U demou su poruka vlasnici i potvrda klijentkinji dostupne kroz **Pregled mejla**. Ako klijentkinja izostavi e-mail, postoji samo poruka vlasnici. Za privatno slanje podesite `RESEND_API_KEY`, `EMAIL_FROM` sa adrese na verifikovanom domenu i `SALON_NOTIFICATION_EMAIL`, pa eksplicitno postavite `ENABLE_EMAIL=true`. [Resend verifikacija domena](https://resend.com/docs/dashboard/domains/introduction)

Poruke se pripremaju pri upisu, a spoljni poziv se izvodi posle završetka transakcije. Pomeranje termina osvežava sadržaj poruke do prvog pokušaja slanja. Posle prvog pokušaja čuvaju se originalni sadržaj i ključ po primaocu. Panel označava poruke sa ranijim podacima o terminu i izuzima ih iz ponovnog slanja. Ponovno slanje je ograničeno na 23 sata od prvog pokušaja, unutar Resend perioda od 24 sata za sprečavanje duplikata. [Resend ključevi idempotencije](https://resend.com/changelog/idempotency-keys)

## Vercel, posle odobrenja za objavu

1. Uvezite repozitorijum kao **Next.js** projekat. Podesite Node.js 24 i **Build Command** `npm run build`. Region izvršavanja je Frankfurt (`fra1`) u `vercel.json`. Uskladite ga sa regionom odabranog Supabase projekta.
2. U Vercel okruženje dodajte `DATABASE_URL`, `SESSION_SECRET` i `SITE_URL` sa konačnom HTTPS adresom. Ako Supabase integracija već postavlja `POSTGRES_URL`, aplikacija može da koristi tu vezu kada je `DATABASE_URL` prazna. Za portfolio je dovoljna dodeljena `.vercel.app` adresa. Opcione vrednosti iz primera dodajte kada želite privatni nalog i kontakt kanale. Za odvojeni testni deployment koristite zasebnu bazu i tajne.
3. Posle autorizovane objave proverite ponudu, jedan probni upis, panel u istoj sesiji i anonimnom prozoru, kao i preusmerenje privatnog panela. Za SEO proverite `/sitemap.xml` i Open Graph sliku.

Planovi provereni 7. decembra 2026.

- Vercel Hobby odgovara ličnom nekomercijalnom portfoliju. Korišćenje za komercijalni rad podleže Vercel uslovima za plaćene planove. [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Vercel uslovi korišćenja](https://vercel.com/legal/terms)
- Supabase Free ima do dva aktivna projekta i 500 MB baze po projektu. Besplatni projekti mogu biti pauzirani posle nedelju dana neaktivnosti. [Supabase Free](https://supabase.com/pricing)
- Probe rade bez Resend naloga. Resend Free za transakcione poruke prikazuje do 3.000 poruka mesečno i 100 dnevno. [Resend planovi](https://resend.com/pricing)

## Provere

```sh
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run test:browser
npm run build
```

Integracioni test pokreće privremenu lokalnu Postgres bazu i koristi iste migracije kao hosting. Test u pregledaču očekuje Google Chrome i razvojni ili produkcijski server na portu 3210. Drugu adresu prosledite kroz `AVELUNE_TEST_URL`.

### Pravila vremena

Prošla su 3 jedinična testa. Pokriveni su poslednji polazak u 16:30 za termin od 90 minuta, dvokratni raspored, interval od 10:15, granice od dva sata i 90 dana i obe promene sata. Otvaranje redovno slobodnog dana provereno je kroz upis datumskog izuzetka.

### Rezervacije i preklapanje

Probni termin zakazan dodirom prikazao se u panelu istog pregledača. Dva istovremena HTTP zahteva za preklapajuće termine vratila su 200 i 409. Ponovljeni zahtev vratio je istu rezervaciju. Integracioni test je potvrdio PostgreSQL ograničenje na dve nezavisne konekcije i uspešan upis susednih termina.

### Upravljanje terminima

Provereni su dodavanje, menjanje i uklanjanje usluge, ručni upis, neuspešno i uspešno pomeranje, otkazivanje, brisanje i uklanjanje delimične i celodnevne blokade. Postojeća rezervacija zadržala je prvobitnu cenu i trajanje. Izmena radnog vremena prikazala je upozorenje i zadržala aktivan termin nakon potvrde.

### Izolacija

Dva konteksta Chrome-a zadržala su odvojene ponude i termine nakon izmene i resetovanja. Provera u bazi odbila je isteklu sesiju. Chrome i API potvrdili su da privatnom panelu treba ovlašćenje.

### Mejl

Provereni su simulirani pregledi za obe publike, neposlata kopija bez konfiguracije i kontrolisani odgovori koji oponašaju Resend. Greška je sačuvana uz postojeću rezervaciju, a ponovni pokušaj je zadržao isti ključ po primaocu. Posle uspešnog odgovora naredni pokušaj nije slao duplikat.

### Upotrebljivost i build

Prošla su ukupno 4 Chrome scenarija, 7 integracionih testova, lint, TypeScript provera i produkcijski build. Provereni su oporavak od greške pri učitavanju termina, zaštita rasporeda od prepisivanja iz drugog taba, prikazi telefona, tableta i desktopa, tastatura za meni i galeriju, povratak fokusa, srpska slova i smanjeno kretanje. Izračunati kontrast je 6,31:1 za primarno dugme, 8,31:1 u hover stanju i 5,60:1 za sekundarni tekst na toploj površini.

Provere su izvedene lokalno. Prijava sa stvarnim Supabase nalogom i stvarna isporuka mejla zahtevaju podešene naloge. Aplikacija nije objavljena.

Osam originalnih generisanih fotografija nalazi se u `public/photos/` kao WebP. Hero i proces rada su 1440 × 960, a šest portreta 800 × 1000. `public/avelune-og.jpg` je isečak naslovne fotografije za deljenje.
