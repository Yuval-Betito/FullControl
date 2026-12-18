# Cost Manager — Student A: data and infrastructure

This package provides the vanilla database library, static exchange-rate data, and automated checks. It does not contain Student B's application UI.

## Files to integrate

- `scripts/db.js`: standalone vanilla JavaScript library. No modules or dependencies.
- `rates.json`: example exchange-rate endpoint, served from the website's root.
- `tests/test.html` and `tests/test.js`: automated database and Fetch checks.
- `tests/course-test.html`: the operations in the course's sample test.
- `tests/custom-rates.json`: custom exchange-rate test fixture (not production rates).

## Run locally

1. Open this folder in VS Code.
2. Serve the folder through Live Server or run `python -m http.server 8000` in the folder.
3. Open `http://localhost:8000/tests/test.html` for the automated tests.
4. Open `http://localhost:8000/tests/course-test.html` in a fresh browser profile to check the course sample. The expected first-run total is 600. Refreshing this sample adds two more costs because local storage persists.

Do not open the HTML directly with the file protocol; Fetch and origin-scoped local storage require a web server.

## Integration contract for Student B

Load the script before the UI script:

```html
<script src="scripts/db.js"></script>
<script src="scripts/app.js"></script>
```

Use one database connection throughout the application:

```js
const database = db.openCostsDB("costsdb", 1);
```

### Load the exchange rates at application startup

```js
async function initializeRates() {
    const savedURL = localStorage.getItem("cost-manager-rates-url");
    await database.loadRates(savedURL || undefined);
}
```

The UI should call and await this function at startup, before making any currency conversion, report, or chart that the user sees. Show a clear error and offer a retry if loading fails. The synchronous database methods have initial example rates so the library can run in isolation during grading; the actual application must fetch its exchange rates.

`database.loadRates()` uses Fetch API and defaults to the deployed website's `rates.json`, resolved relative to `scripts/db.js`. No settings URL is required. If the user saves a custom URL, await `database.loadRates(url)` before saving it to local storage or refreshing reports and charts. Never replace the last successful settings URL with a failed URL.

Alternatively, the UI may make the Fetch call itself, validate the HTTP status and call `database.setRates(await response.json())`. The default address is available as `db.defaultRatesURL`.

### Database functions

All functions below are synchronous except `loadRates`.

| Function | Return value |
| --- | --- |
| `db.openCostsDB(name, version)` | Database object with the following methods |
| `database.addCost(cost)` | Added cost: `{sum, currency, category, description}` |
| `database.getReport(currency, year, month)` | `{year, month, costs, total: {currency, sum}}` |
| `database.getCategoryTotals(currency, year, month)` | Array of `{category, sum}` for a pie chart |
| `database.getYearlyTotals(currency, year)` | Array of 12 objects: `{month, sum}`, months 1–12 |
| `database.setRates(rates)` | Validated copy of the rates object |
| `database.getRates()` | Copy of the current rates |
| `database.convert(sum, fromCurrency, toCurrency)` | Converted number |
| `database.loadRates(url)` | Promise resolving to the loaded rates |

Supported currency strings: USD, ILS, GBP, EURO (not EUR). The example rates represent units per USD. Categories are strings, so the UI may use its chosen list. Invalid input or unsupported currencies cause an Error. The library accepts finite numeric sums; the UI is responsible for restricting cost amounts to positive numbers if desired.

### Add a cost

```js
database.addCost({
    sum: 120,
    currency: "GBP",
    category: "Education",
    description: "Zoom License"
});
```

The date is automatically assigned according to local time, not passed in by the caller. The original sum and currency are persisted.

### Report and charts

```js
const report = database.getReport("USD", 2025, 9);
const pieData = database.getCategoryTotals("USD", 2025, 9);
const barData = database.getYearlyTotals("USD", 2025);
```

The report retains original sum/currency on each cost and exposes its date as `{day}`, as required by the course. The UI can display a full date using `report.year`, `report.month` and `cost.date.day`. The report's total and chart values are converted into the requested currency. Months use 1–12. If year/month are omitted, the current year/month are used. An empty month has no costs and a zero total. A bar chart always has 12 entries, including zero-cost months.

Values are kept at numeric precision; the UI may round or format amounts to two decimal places for display.

## Deployment and handoff

Place `rates.json` at the same level as `index.html` and `scripts/db.js` in the scripts folder in the final repository. A static deployment (Render Static Site, Netlify, or another approved host) can serve both files. The URL derived by the library will point to the deployed rates file automatically.

After merging Student B's UI, deploy the website, open the deployed rates URL, ensure the default Fetch succeeds in Chrome, and test a custom rates URL. Actual public deployment and the full UI integration are not part of this standalone package.

The example exchange rates are deliberately static, not live market rates, as permitted by the specification.

For final submission: submit a standalone copy of this same vanilla db.js, the ZIP of the complete combined project, and the PDF containing the JavaScript code and required team details. Do not submit this Student A package alone as the final project.

## Integrate into Yuval's FullControl fork

In a local terminal:

```bash
git clone https://github.com/Yuval-Betito/FullControl.git
cd FullControl
git switch -c backend-data
```

Extract the supplied ZIP and copy its contents into the local FullControl folder. The new database file belongs beside the existing `scripts/app.js` and `scripts/charts.js`. Do not replace any existing UI files.

Run the tests before committing:

```bash
python -m http.server 8000
```

When the tests are complete, stop the server with Ctrl+C, then:

```bash
git add scripts/db.js rates.json tests README-student-a.md
git commit -m "Implement cost database and currency rates"
git push -u origin backend-data
```

The push targets Yuval's fork, not the upstream repository. A later pull request can propose the changes to the upstream master branch for the partner's review. Coordinate with the partner before merging.
