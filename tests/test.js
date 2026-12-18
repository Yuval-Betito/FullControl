"use strict";

async function runTests() {
    const results = document.getElementById("results");
    const name = "test-" + Date.now();
    const storageKey = "cost-manager:" + name;
    const output = [];
    const RealDate = window.Date;
    let passed = 0;
    let failed = 0;

    function assert(condition, message) {
        if (!condition) {
            throw new Error(message);
        }
    }

    function equal(actual, expected) {
        assert(JSON.stringify(actual) === JSON.stringify(expected),
            "Expected " + JSON.stringify(expected) +
            ", got " + JSON.stringify(actual));
    }

    function throws(action) {
        let caught = false;

        try {
            action();
        } catch (error) {
            caught = true;
        }

        assert(caught, "Expected an error.");
    }

    async function test(title, action) {
        try {
            await action();
            output.push("PASS: " + title);
            passed += 1;
        } catch (error) {
            output.push("FAIL: " + title + " - " + error.message);
            failed += 1;
        }
    }

    function withDate(year, month, day, action) {
        const fixedDate = new RealDate(year, month - 1, day, 12);

        window.Date = class extends RealDate {
            constructor(...args) {
                super(...(args.length ? args : [fixedDate.getTime()]));
            }
        };

        try {
            return action();
        } finally {
            window.Date = RealDate;
        }
    }

    const database = db.openCostsDB(name, 1);

    try {
        await test("Course-compatible synchronous API", () => {
            assert(typeof db.openCostsDB === "function", "Missing global db.");
            const current = database.getReport("USD");
            assert(typeof current.total.sum === "number", "Missing total.");

            const pizza = {
                sum: 200, currency: "USD", category: "FOOD", description: "pizza"
            };

            const fuel = {
                sum: 400, currency: "USD", category: "CAR", description: "fuel"
            };

            equal(database.addCost(pizza), pizza);
            equal(database.addCost(fuel), fuel);
            equal(database.getReport("USD").total.sum, 600);
        });

        await test("Local storage persists data across database connections", () => {
            const reopened = db.openCostsDB(name, 2);
            equal(reopened.getReport("USD").total.sum, 600);
        });

        await test("Default rates are loaded using Fetch", async () => {
            const rates = await database.loadRates();
            equal(rates, { USD: 1, ILS: 3.4, GBP: 0.6, EURO: 0.7 });
        });

        await test("Custom exchange-rate URL is supported", async () => {
            const rates = await database.loadRates("custom-rates.json");
            equal(rates, { USD: 1, ILS: 4, GBP: 0.5, EURO: 0.8 });
        });

        await test("Conversion supports all four currencies", () => {
            equal(database.convert(40, "ILS", "USD"), 10);
            equal(database.convert(10, "GBP", "ILS"), 80);
            equal(database.convert(8, "EURO", "USD"), 10);
            equal(database.convert(20, "USD", "EURO"), 16);
        });

        await test("Rates are validated and returned as a copy", () => {
            const rates = database.getRates();
            rates.USD = 200;
            equal(database.getRates().USD, 1);
            throws(() => database.setRates({ USD: 1 }));
            throws(() => database.setRates({
                USD: 1, GBP: -1, EURO: 0.8, ILS: 4
            }));
        });

        await test("Monthly report matches the assignment's exact shape", () => {
            withDate(2025, 9, 12, () => database.addCost({
                sum: 200, currency: "USD", category: "Food",
                description: "Milk 3%"
            }));

            withDate(2025, 9, 18, () => database.addCost({
                sum: 120, currency: "GBP", category: "Education",
                description: "Zoom License"
            }));

            equal(database.getReport("USD", 2025, 9), {
                year: 2025,
                month: 9,
                costs: [
                    {
                        sum: 200, currency: "USD", category: "Food",
                        description: "Milk 3%", date: { day: 12 }
                    },
                    {
                        sum: 120, currency: "GBP", category: "Education",
                        description: "Zoom License", date: { day: 18 }
                    }
                ],
                total: { currency: "USD", sum: 440 }
            });

            equal(database.getReport("ILS", 2025, 9).total.sum, 1760);
        });

        await test("An empty month returns zero and no costs", () => {
            equal(database.getReport("USD", 2025, 10), {
                year: 2025,
                month: 10,
                costs: [],
                total: { currency: "USD", sum: 0 }
            });
        });

        await test("Pie chart groups converted costs by category", () => {
            withDate(2025, 9, 20, () => database.addCost({
                sum: 40, currency: "ILS", category: "Food",
                description: "Groceries"
            }));

            equal(database.getCategoryTotals("USD", 2025, 9), [
                { category: "Food", sum: 210 },
                { category: "Education", sum: 240 }
            ]);

            equal(database.getCategoryTotals("GBP", 2025, 10), []);
        });

        await test("Bar chart contains all twelve months in order", () => {
            withDate(2025, 1, 3, () => database.addCost({
                sum: 10, currency: "USD", category: "Other",
                description: "January"
            }));

            withDate(2024, 9, 3, () => database.addCost({
                sum: 999, currency: "USD", category: "Other",
                description: "Different year"
            }));

            const totals = database.getYearlyTotals("USD", 2025);
            equal(totals.length, 12);
            equal(totals[0], { month: 1, sum: 10 });
            equal(totals[8], { month: 9, sum: 450 });
            equal(totals[11], { month: 12, sum: 0 });
            equal(database.getYearlyTotals("ILS", 2025)[8].sum, 1800);
        });

        await test("Invalid data does not enter local storage", () => {
            const count = database.getReport("USD").costs.length;

            throws(() => database.addCost({
                sum: 10, currency: "EUR", category: "Food", description: ""
            }));

            throws(() => database.addCost({
                sum: "10", currency: "USD", category: "Food", description: ""
            }));

            throws(() => database.getReport("USD", 2025, 13));
            equal(database.getReport("USD").costs.length, count);
        });

        await test("A failed Fetch preserves the last valid rates", async () => {
            const previous = database.getRates();
            let caught = false;

            try {
                await database.loadRates("missing-rates.json");
            } catch (error) {
                caught = true;
            }

            assert(caught, "Expected Fetch to reject.");
            equal(database.getRates(), previous);
        });
    } finally {
        window.Date = RealDate;
        localStorage.removeItem(storageKey);
    }

    output.push("", passed + " passed; " + failed + " failed.");
    results.textContent = output.join("\n");
    results.dataset.status = failed === 0 ? "passed" : "failed";
}

runTests();
