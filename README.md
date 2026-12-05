# debt-tracker

## Balance

A responsive, installable debt tracker for Flex, Lloyd’s, and Klarna. Swipe through your account cards and use the plus button to add a debt or bill with a name and remaining balance. Every account is included in the total, repayments, and borrowing. Set account balances, add borrowing, record repayments, and undo the latest update. Amounts are stored as integer pennies in GBP. No account, bank connection, or API keys are required.

## Run

Requires Python 3 (server) and Node.js 18+ (tests), with no package dependencies.

```sh
npm start
npm test
```

The development server listens on port 3000. Deploy these static files to an HTTPS host to use it on a phone. In Safari use Share → Add to Home Screen; in Chrome use Install app / Add to Home screen. The app caches its files for offline use after the first successful visit. Increment the cache version in `sw.js` when shipping changed assets. Installed apps check for updates on reopening, returning to the foreground, and reconnecting. New releases show an “Update available” prompt; finish any unsaved entry and tap “Update now”. Updating retains balances and activity in local storage and does not require reinstalling. The installation button is hidden in Home Screen mode.

## Your data

Balances and activity live in this browser’s local storage. They do not sync between phones, browsers, or installed apps, and clearing site data removes them. Download a backup regularly; restore it to move devices. Backups contain your balances and activity, so store them privately. This is a manual tracker: it does not make payments or retrieve bank balances. A repayment cannot exceed the current balance.

## Publish to GitHub Pages

1. Add this project to the `main` branch of `gooyerplanners/debt-tracker`, including the hidden `.github` folder and `.nojekyll` file.
2. On GitHub, open **Settings → Pages** and choose **GitHub Actions** as the source.
3. Open **Actions → Publish Balance to GitHub Pages → Run workflow**, selecting `main`. Future pushes to `main` publish automatically, after the tests pass.
4. Wait for the deployment job to succeed. Its deployment URL is the live website. The expected URL is `https://gooyerplanners.github.io/debt-tracker/`, unless a custom domain is configured; it is not live until deployment succeeds.
5. Open the live website on your phone and use **Add to your phone**, or Safari’s Share → Add to Home Screen.

`npm run build` creates the deployable static site in `dist/`. Only application assets are published; tests, repository metadata, and development scripts are excluded. All application paths are relative, including the manifest and service worker, to support GitHub Pages’ `/debt-tracker/` path. You can also upload `dist/` to another static HTTPS host. Publishing the cloud development environment is separate from deploying this website.

## Spending allocations

The spending section starts empty, ready for your own allocations. Tap an allocation to add money or remove spending; add more named allocations with the Add button. The bar shows remaining money against the total allocated, without percentages. Top-ups increase both remaining and allocated amounts. Spending is separate from debt totals, and allocations are included in device storage and downloaded backups. Older debt-only backups still restore normally. Tap an allocation to edit its name and emoji or delete it with confirmation. Enter any single emoji using your phone’s emoji keyboard when creating or editing; there is no preset icon list. Recent activity shows four updates initially, with See more to show all updates and See less to collapse them.

Open a spending allocation and use **Add sub-budget** to set aside some of its remaining money. Spending from a sub-budget also reduces the main budget. **Allocate more** moves money from the main budget’s unassigned funds into that sub-budget. Deleting a sub-budget makes its remaining money available to assign again. Use **Transfer** to move available money to another allocation. A transfer between sub-budgets in the same main budget leaves its balance unchanged. Sub-budget bars show the remaining balance against the larger of the starting amount and current allocation. The starting amount stays visible when the allocation changes. For older sub-budgets, the starting reference is the saved allocated amount at the first change. The **Left to spend** total counts each main budget once.

## Payment calendar

Open **Bills** from the homepage. **Upcoming Bills** shows the current Saturday–Friday week and lets you browse forward one week at a time. Paid bills stay visible and count toward the scheduled total and category totals. The still-to-pay amount tracks unpaid bills. The category breakdown covers the whole displayed week even when a date is selected. Swipe the seven-day row or use the arrows to browse later weeks. Tap a date to filter that week’s list, and tap it again to see the full list. **All Bills** has the month calendar, overdue bills, and Saturday–Friday payday totals for the selected date’s week. Both calendars mark bill dates with emojis. Tap a bill’s emoji to change it and choose **Done** to update every bill with the same name, including recurring dates. Tap the bill name to change its schedule, type an optional category, or mark that date paid or unpaid. The category appears below the amount. Tap its amount to change it for just that date. Monthly schedules use the last day of shorter months and return to the original day in longer months.

To load a private Balance payment schedule JSON, open **Bills → Import payment schedule** and choose a JSON file on your device or paste the schedule JSON into the form. The import adds new schedules alongside your existing data. Importing the same file again skips schedules already present. Payment schedules, statuses, and amount overrides are included in **Download backup**. Restoring a backup replaces the saved data on this device.
