# Hedge Outlook

An options hedging tool for student portfolio managers, built by Simon Stimac.

**Live site:** https://simonstimacss-gif.github.io/HedgeOutlook/

## What it does

- Ranks the positions in a portfolio by how much a hedge deserves a closer look.
- Prices puts, collars, covered calls and purchased calls with Black-Scholes, or with real bid and ask prices from a Cboe option chain the user downloads.
- Compares each strategy across five scenarios, and with selling part of the position or not hedging.
- Lets co-chairs and faculty share a portfolio with members by invite link. Members' analysis stays in their own browser.

## How it is built

- Plain HTML, CSS and JavaScript on GitHub Pages, with no build step on the server.
- `hedge.js` holds the pricing and ranking maths. `importer.js` reads broker exports and option chains.
- Google sign-in and shared portfolios use Firebase. `firestore.rules` holds the access rules, which are published separately in the Firebase console.
- `prices.js` and `headlines.js` are refreshed after each trading day.

## Limits

Model prices are estimates, earnings dates are estimated from past SEC filings, and the ranking weights are my own judgment. This is an educational project and not investment advice.
