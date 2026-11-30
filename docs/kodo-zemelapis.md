# Kodo žemėlapis

Kūrėjų puslapis, kuris iš tikro kodo ir Git parodo Piksel Pocket modulius bei pakeitimo poveikį. Jis nėra klientų funkcija ir viešuose adresuose duomenų nerodo.

## Paleisti

Iš `piksel-orders-app`:

```bash
npm run dev
```

Naršyklėje atidarykite [http://localhost:3000/dev/zemelapis](http://localhost:3000/dev/zemelapis).

Puslapis veikia tik kai adresas yra `localhost`. `play.piksel.lt`, `hub.piksel.lt` ir kiti vieši hostai jo negauna.

## Atnaujinti analizę

Puslapyje paspauskite **Atnaujinti analizę**. Tai nėra gyvas srautas: skaičiai pasikeičia tik po šio veiksmo.

Laukas „Lyginti su“ priima šaką arba commit (`main` arba sąrašą iš Git). Varnele įtraukiami neišsaugoti pakeitimai.

Tą patį skaitymą galima paleisti terminale:

```bash
npm run map:analyze
npm run map:analyze -- main
npm run map:analyze -- main --committed-only
```

## Kas veikia

- Trys git projektai: užsakymų programa (`piksel-orders-app`), grotuvas (`piksel-player`), Player API (`piksel-api-server`).
- Moduliai pavadinti pagal esamą navigaciją ir failus: Užsakymai, Sąskaitos, Bankas, Partneriai, Agentūros, Skaičiuoklė, Media, Įrenginiai ir kiti. Kas neturi taisyklės, lieka „Nepriskirta“.
- Paspaudus modulį matyti failai, funkcijos, tiesioginiai ir vieno žingsnio ryšiai, Git eilutės (`+` / `−`) ir nuoroda į kodą.
- Spalvos: gintarinė — Git pakeitimas, mėlyna — galimas poveikis pagal importą arba `/api` kelią, punktyras — nežinoma. DI hipotezių įrankis nekuria.
- **Paleisti susijusius testus** paleidžia tik rastus testų failus ir tik tada parodo rezultatą.

## Ko negarantuoja

- Antras poveikio žingsnis neina per bendrus tipus, PocketBase, Supabase ir programos langą.
- Poveikis skaičiuojamas pagal dabartinį kodą, ne pagal seną bazės medį.
- Lentelės vardas yra teksto sutapimas, ne įrodytas ryšys.
- Grotuvas, API ir užsakymų programa tarpusavyje automatiškai nesiejami.
- `.env`, raktai ir slaptažodžiai į žemėlapį neįrašomi. Nustatymų failų turinys neskaitomas.
- Nėra vertinimo „100 % saugu“.
- Į produkciją šis puslapis neišleidžiamas šiuo įrankiu. Diegimas ir `git push` čia nedaromi.

## Testai

Iš `piksel-orders-app` naudokite jau įdiegtą Vitest. `npx vitest` gali atsisiųsti kitą versiją ir čia neveikia.

```bash
./node_modules/.bin/vitest run src/lib/code-map/code-map.test.ts
```

2026-11-03 paleista:

- Žemėlapio testai: 12 iš 12 praėjo.
- Šalia esantys bibliotekos testai (maršrutų, sąskaitų, užsakymų, įrenginių, barterio, skaičiuoklės): kartu su žemėlapiu 54 iš 54 praėjo.
- Mygtuko „Paleisti susijusius testus“ kelias: 10 Vitest failų (57 testai) ir du Player API `node --test` failai (5 testai) — visi praėjo. Grotuvo testai į tą pasiūlymą nepateko, nes sąrašas ribojamas ir pirmi užsipildė užsakymų programos failai.
- Visas programos testų rinkinys nepaleistas. Nepraėjusių paleistų testų nebuvo.
