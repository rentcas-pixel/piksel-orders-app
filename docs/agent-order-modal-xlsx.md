# Order modal + XLS export — agent guide

Šis dokumentas skirtas AI agentams (Cursor, Codex ir pan.). Keičiant `EditOrderModal`, reklamos plano XLSX ar susijusius failus — sek šias taisykles ir failų žemėlapį.

## Greita navigacija

| Tema | Failai |
|------|--------|
| Modal atidarymas / UI | `src/components/EditOrderModal.tsx`, `src/app/page.tsx`, `src/app/piksel/agency/page.tsx` |
| Reklamos plano XLSX | `src/lib/export-reklamos-planas.ts` |
| Logo + freeze | `src/lib/xlsx-embed-logo.ts` |
| Order/screen mapping, failų vardai | `src/lib/reklamos-planas-data.ts` |
| Kainos / inactive / partner filtras | `src/lib/campaign-calculator.ts` |
| Grid | `src/lib/reklamos-planas-grid.ts` |
| Post-campaign „Parodyta“ | `src/lib/reklamos-planas-post-campaign.ts` |
| Intensyvumas | `src/lib/campaign-intensity.ts` |
| Partner download tracking | `src/lib/reklamos-planas-downloads.ts` |
| Paprastas Excel (lentelės) | `src/lib/export-excel.ts` |
| Smoke test | `scripts/verify-export-xlsx.ts` |
| PDF (ne XLS, tas pats planas) | `src/lib/export-reklamos-planas-pdf.ts` |

Paprasti Excel export’ai (ne reklamos planas): `OrdersTable`, `AgencyOrdersTable`, `ScreenRevenueAnalysis`, `PartnerRevenueAnalysis`.

---

## 1. Kas nutinka paspaudus užsakymo eilutę

Nėra atskiro „details only“ modalо. Visur atidaromas `EditOrderModal`.

### Parent flow

```
eilutės onClick → onEditOrder(order) → setEditingOrder(order)
→ <EditOrderModal order={editingOrder} isOpen={!!editingOrder} />
```

- Internal: `src/app/page.tsx` — `handleEditOrder` → `setEditingOrder`
- Agency: `src/app/piksel/agency/page.tsx` — `setSelectedOrder`

### Modal open side-effects (`EditOrderModal`)

Paleidžiama kai pasikeičia `order` / `isOpen`:

| Kas | Šaltinis | Kada / sąlyga |
|-----|----------|----------------|
| Formos laukai | PocketBase `order` + spec kaina | iškart kai yra `order` |
| Spec order panel | Supabase `getOrderSpecPrice` | kaina > 0 → `isSpecOrder` + panelė open |
| Quote nuorodos | PB `getQuoteByOrderId(id)` → fallback `invoice_id` | iškart |
| Billing periods | Supabase `getOrderBillingPeriod` | jei entries > 0 → custom periods + panelė |
| Kainos sync | `PocketBaseService.syncOrderPriceIfNeeded` | tik `variant=internal`, ne-spec |
| Export partnerių sąrašas | screens → `getScreensWithPartner` + `getPartners` | tik internal; **dar negeneruoja XLS** |
| City OTS | `loadCampaignExportData` + `computeCityOtsBreakdown` | tik agency |
| Comments | Supabase | kai `isOpen` |
| Invoice status | Supabase (mėnesio arba bendras) | kai `isOpen` |
| Reminders + printscreens | Supabase | po **500 ms** delay |
| Focus dialog + Escape → close | DOM / keyboard | UI |

### Variantai

- **`variant="internal"`** (default): redagavimas, invoice toggle, kainos sync, Excel export mygtukai.
- **`variant="agency"`**: daugiau read-only, OTS breakdown, be export partnerių sąrašo.

### Agentų taisyklės — modal

1. Naujus duomenų fetch’us dėti į esamus `useEffect` / `useCallback` pattern’us su `cancelled` flag.
2. Sunkesnius load’us (reminders, printscreens) laikyti atidėtus arba lazy — neatblokuoк modal open.
3. Export partnerių load ≠ Excel generavimas. XLS startuoja tik mygtuko handler’iuose.
4. Agency vs internal skirtumus saugoti per `isAgency` / `variant`, ne dubliuoti modalą.
5. Po sėkmingo save parent’as dažnai daro `onOrderUpdated` → refresh + modal close (`page.tsx` `handleOrderUpdated`).

---

## 2. Reklamos plano XLSX — export tipai

UI entry: `EditOrderModal` handler’iai. Prieš kiekvieną export:

```
getOrder → getCampaignScreens(!!viaduct) + getBundles
→ toCampaignOrderInput / toCampaignScreen
→ download*
```

| UI veiksmas | Funkcija | `partnerId` | `mode` |
|-------------|----------|-------------|--------|
| Vieno partnerio planas | `downloadReklamosPlanas` | partner id | `standard` |
| Bendras planas | `downloadReklamosPlanasCombined` | `null` | `standard` |
| Parodymų ataskaita | `downloadReklamosPlanasPostCampaign` | `null` | `post-campaign` |
| Visi partneriai ZIP | `downloadReklamosPlanasZip` | kiekvienas atskirai | `standard` |

Ataskaitos mygtukas UI — tik kai `isCampaignEnded(order)`.

### Pipeline

```
createCampaignCalculator(order, screens, bundles, partnerId)
→ buildWorksheet(calc, order, mode)
→ XLSX.write (array)
→ embedLogoInXlsx (/Piksel-Logotipas-juodas-RGB.jpg)
→ applyFreezePanesInXlsx(buffer, HEADER_ROW=9)
→ downloadXlsxBuffer | JSZip
```

---

## 3. XLSX taisyklės (nekeisti be reikalo)

### Hard constraints

1. **Viaduktų užsakymai** — `buildReklamosPlanasXlsxBuffer` meta klaidą; neimplementuota.
2. Layout atitinka **reference XLS** — stulpelių indeksai `COL`, merge’ai, balti stulpeliai/eilutės, col widths.
3. Fontas: **Open Sans** (kaip esamuose stiliuose).
4. Kiekvienas ekranas = **2 Excel eilutės** (data + spacer), merge pagal `STANDARD_MERGE_COLS` / `POST_CAMPAIGN_MERGE_COLS`.
5. Po write — logo embed + freeze; nepraleisti.

### Katalogas / eilutės

- Katalogas: visi ekranai pagal `order.viaduct` filtrą, sort `priority` desc (`orderedCatalogScreens`).
- `hidden_screens` — nepatenka į lapą.
- **Inactive** (`!selected` arba ne to partnerio): pilkas stilius, be datų/kainų/parodymų.
- Aktyvus: miestas, pavadinimas (+ link), matmenys, px, tipas, from/to, dienos, parodymai, ir pagal mode — OTS/kainos arba Parodyta/Skirtumas.

### `standard` režimas

**Info blokas (B/C):** Agentūra, Klientas, Laikotarpis, Intensyvumas, Plano Nr., Klipo trukmė.

**Header:** Miestas, Ekranas, Matmenys, Parametrai, Tipas | Pradžia, Pabaiga, Dienų sk. | Parodymų sk., OTS, Klipo kaina, CPT, Kaina be PVM, Nuolaida, Kaina.

**Kainos eilutėje:**
- Nuolaida: partnerio plane — tik `details.discount` (be bundles); bendrame — bundle discount **tik jei plane visi to paketo ekranai**, kitaip campaign discount; on-sale — `on_sale_discount`.
- AB (Kaina): visada formulė `Z*(1-AA)`. Jei yra `details.screenPrices[id]`, nuolaida AA paskaičiuojama taip, kad formulė sutaptų su ta kaina. Langelyje lieka ir įsiminta reikšmė.

**Totals:**
- U/V/Z/AB = SUM; X/Y/AA = AVERAGE. Visada formulės, ir partnerio, ir bendrame plane. Įsiminta reikšmė — ta pati, kurią formulė suskaičiuoja.
- Footer (ne viaduktams): Apimties Nuolaida, Laikotarpio Nuolaida, Galutinė Kaina.
- Galutinė: visada `AB_viso*(1-apimtis-laikotarpis)`. Rankinis `details.finalPrice` / `details.total` formulės nebepakeičia.

**Grid:** tik `standard` — „Išdėstymas“ M15–S, valandos K, note su `viewsPerHour`.

**Logo:** eilutė 8, stulpeliai N–R.

**Sheet name:** `"{from} - {to}"`. Jei užsakyme yra aktyvios bangos (`details.billingPeriods`), partnerio, bendras ir partneriams siunčiamas XLS gauna po lapą kiekvienai bangai. Be bangų — vienas lapas per visą laikotarpį. Post-campaign lieka vienas lapas.

### `post-campaign` režimas

- Info: vietoj klipo trukmės — `Tipas: Parodymų ataskaita` (italic).
- Stulpeliai: … Parodymų sk., Parodyta, Skirtumas — **be** OTS/kainų.
- K–T ir X–AB slepiami (`hidden` / width 0).
- Parodyta = planuoti + deterministinis mėnesinis boost (`orderId:screenId` hash) — žr. `reklamos-planas-post-campaign.ts`.
- Skirtumas totals: `V_sum - U_sum`.
- Logo: eilutė 5, V–W, fiksuotas dydis coliais.
- Sheet name: `Ataskaita_{invoice}_{YYYY-MM-DD}_{klientas}` (max 31 simb.).
- Filename owner suffix: `Bendras-Ataskaita`.

### Failų vardai

`Piksel-{invoice_id}-{invoicePrefix}-{client}-{YYYY-MM-DD}[-{owner}].xlsx`

- Bendras: owner = `Bendras`
- ZIP: be per-partner owner faile, archyvas `.zip`; entry vardai unikalūs (` (2)` suffix jei reikia).

### Partner vs combined — calculator

Žr. `createCampaignCalculator(..., partnerId)`:

- `partnerId != null` → kito partnerio ekranai inactive; nuolaida be bundles; totals iš calc.
- `partnerId == null` → bundles; galima override su `details.finalPrice` / `details.total`.

---

## 4. Paprastas Excel (`export-excel.ts`)

```ts
downloadExcel(data: unknown[][], filename: string)
// → vienas lapas "Duomenys", be stilių / logo
```

Nenaudoti reklamos plano layout’ui. Lentelių export’ams — OK.

---

## 5. Kaip testuoti

```bash
# iš piksel-orders-app/
npx tsx scripts/verify-export-xlsx.ts
# rašo /tmp/piksel-test-export.xlsx ir logina kelis langelius
```

Keičiant layout — tikrinti: header eil. 9, data nuo 10, logo, freeze, partner vs bendras totals, post-campaign stulpelius.

---

## 6. Do / Don’t agentams

**Do**
- Keičiant export — skaityti `export-reklamos-planas.ts` + `campaign-calculator.ts` kartu.
- Išlaikyti 1-based Excel row vs 0-based `COL` / merges konsistenciją (`writeCell` naudoja Excel row).
- Partnerio ir bendro totals logiką keisti sinchroniškai su calculator.

**Don’t**
- Negeneruoti XLS ant modal open.
- Nedėti viaduktų export’o „greitai“ be atskiro layout sprendimo.
- Nekeisti stulpelių raidžių/merge’ų be reference XLS patikros.
- Nemaišyti `downloadExcel` su reklamos plano generatoriumi.
- Agency variante neįjungti internal-only export partner load be reikalo.

---

## 7. Susiję UI state (modal export)

`EditOrderModal` state: `exportPartners`, `exportPartnersLoading`, `exportingPartnerId`, `exportingCombined`, `exportingPostCampaign`, `exportingAllZip`, `exportError`.

Handler’iai: `handlePartnerPlanExcelExport`, `handleCombinedPlanExcelExport` — `loadCampaignExportData`, tada bangos iš užsakymo (`firstCampaignWaves`) ir `download*`. Partnerių laiško XLS (`/api/partner-plans/send`) naudoja tas pačias bangas.
