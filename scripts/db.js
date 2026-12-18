(function (global) {
    "use strict";

    const CURRENCIES = ["USD", "ILS", "GBP", "EURO"];

    // Initial example rates allow synchronous standalone testing.
    // The application must load the actual configured rates at startup.
    const INITIAL_RATES = Object.freeze({
        USD: 1,
        GBP: 0.6,
        EURO: 0.7,
        ILS: 3.4
    });

    // Resolve the rates file relative to this script, not the current page.
    const script = global.document && global.document.currentScript;
    const defaultRatesURL = script && script.src
        ? new URL("../rates.json", script.src).href
        : "rates.json";

    function validateCurrency(currency) {
        if (!CURRENCIES.includes(currency)) {
            throw new Error("Unsupported currency: " + currency);
        }
    }

    function validateSum(sum) {
        if (typeof sum !== "number" || !Number.isFinite(sum)) {
            throw new Error("The sum must be a finite number.");
        }
    }

    function validateRates(rates) {
        if (rates === null || typeof rates !== "object") {
            throw new Error("Invalid exchange rate data.");
        }

        const result = {};

        for (const currency of CURRENCIES) {
            const rate = rates[currency];

            if (typeof rate !== "number" ||
                !Number.isFinite(rate) || rate <= 0) {
                throw new Error("Invalid rate for " + currency + ".");
            }

            result[currency] = rate;
        }

        if (result.USD !== 1) {
            throw new Error("The USD exchange rate must be 1.");
        }

        return result;
    }

    function validateYear(year) {
        if (!Number.isInteger(year)) {
            throw new Error("The year must be an integer.");
        }
    }

    function validateMonth(month) {
        if (!Number.isInteger(month) || month < 1 || month > 12) {
            throw new Error("The month must be between 1 and 12.");
        }
    }

    function getCurrentDate() {
        const now = new Date();

        return {
            year: now.getFullYear(),
            month: now.getMonth() + 1,
            day: now.getDate()
        };
    }

    // Each database has its own local storage entry.
    function getStorageKey(databaseName) {
        return "cost-manager:" + databaseName;
    }

    function openCostsDB(databaseName, databaseVersion) {
        if (typeof databaseName !== "string" || !databaseName.trim()) {
            throw new Error("A database name is required.");
        }

        if (!Number.isInteger(databaseVersion) || databaseVersion < 1) {
            throw new Error("The database version must be a positive integer.");
        }

        const storageKey = getStorageKey(databaseName);
        let exchangeRates = { ...INITIAL_RATES };

        function readDatabase() {
            const rawData = global.localStorage.getItem(storageKey);
            return rawData === null ? null : JSON.parse(rawData);
        }

        function saveDatabase(database) {
            global.localStorage.setItem(storageKey, JSON.stringify(database));
        }

        const existingDatabase = readDatabase();

        if (existingDatabase === null) {
            saveDatabase({ version: databaseVersion, costs: [] });
        } else if (databaseVersion > existingDatabase.version) {
            // Updating the version must not remove existing costs.
            existingDatabase.version = databaseVersion;
            saveDatabase(existingDatabase);
        }

        function addCost(cost) {
            if (cost === null || typeof cost !== "object") {
                throw new Error("A cost object is required.");
            }

            const { sum, currency, category, description } = cost;

            validateSum(sum);
            validateCurrency(currency);

            if (typeof category !== "string" ||
                typeof description !== "string") {
                throw new Error("Category and description must be strings.");
            }

            const newCost = { sum, currency, category, description };
            const storedCost = {
                ...newCost,
                date: getCurrentDate()
            };

            const database = readDatabase();
            database.costs.push(storedCost);
            saveDatabase(database);

            // Return the exact four properties required by the specification.
            return newCost;
        }

        function setRates(rates) {
            exchangeRates = validateRates(rates);
            return getRates();
        }

        function getRates() {
            // Return a copy to prevent changes outside the database library.
            return { ...exchangeRates };
        }

        async function loadRates(url = defaultRatesURL) {
            // The default rates file is fetched even without a custom URL.
            const address = typeof url === "string" && url.trim()
                ? url.trim()
                : defaultRatesURL;

            const response = await global.fetch(address, { cache: "no-store" });

            if (!response.ok) {
                throw new Error("Could not load rates: HTTP " + response.status);
            }

            return setRates(await response.json());
        }

        function convert(sum, fromCurrency, toCurrency) {
            validateSum(sum);
            validateCurrency(fromCurrency);
            validateCurrency(toCurrency);

            if (fromCurrency === toCurrency) {
                return sum;
            }

            // Rates represent currency units per one US dollar.
            const amountInUSD = sum / exchangeRates[fromCurrency];
            return amountInUSD * exchangeRates[toCurrency];
        }

        function getReport(currency = "USD", year, month) {
            const today = getCurrentDate();
            const reportYear = year === undefined ? today.year : year;
            const reportMonth = month === undefined ? today.month : month;

            validateCurrency(currency);
            validateYear(reportYear);
            validateMonth(reportMonth);

            const database = readDatabase();
            const costs = [];
            let total = 0;

            for (const cost of database.costs) {
                if (cost.date.year !== reportYear ||
                    cost.date.month !== reportMonth) {
                    continue;
                }

                // Keep each cost in its original currency in the report.
                costs.push({
                    sum: cost.sum,
                    currency: cost.currency,
                    category: cost.category,
                    description: cost.description,
                    date: { day: cost.date.day }
                });

                // Only the overall total is converted to the selected currency.
                total += convert(cost.sum, cost.currency, currency);
            }

            return {
                year: reportYear,
                month: reportMonth,
                costs,
                total: { currency, sum: total }
            };
        }

        function getCategoryTotals(currency = "USD", year, month) {
            const report = getReport(currency, year, month);
            const totals = new Map();

            for (const cost of report.costs) {
                const amount = convert(cost.sum, cost.currency, currency);
                const previous = totals.get(cost.category) || 0;
                totals.set(cost.category, previous + amount);
            }

            return Array.from(totals, ([category, sum]) => {
                return { category, sum };
            });
        }

        function getYearlyTotals(currency = "USD", year = getCurrentDate().year) {
            validateCurrency(currency);
            validateYear(year);

            // All twelve months are included, even if no costs were added.
            const totals = Array.from({ length: 12 }, (_, index) => {
                return { month: index + 1, sum: 0 };
            });

            const database = readDatabase();

            for (const cost of database.costs) {
                if (cost.date.year === year) {
                    totals[cost.date.month - 1].sum +=
                        convert(cost.sum, cost.currency, currency);
                }
            }

            return totals;
        }

        return {
            addCost,
            getReport,
            setRates,
            getRates,
            loadRates,
            convert,
            getCategoryTotals,
            getYearlyTotals
        };
    }

    // The course's test HTML accesses db directly on the global object.
    global.db = Object.freeze({
        openCostsDB,
        defaultRatesURL
    });
}(window));
