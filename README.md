# Hedge Outlook

A site that helps students pick an options hedge for a stock position. It ranks a portfolio by hedging opportunity, compares put, collar and covered call cases by scenario, and gives a suggestion for each option.

Live site: https://simonstimacss-gif.github.io/HedgeOutlook/

- Plain HTML, CSS and JavaScript, served by GitHub Pages.
- Google sign-in and shared portfolios use Firebase. `firestore.rules` holds the access rules, and changes there need publishing in the Firebase console.
- `prices.js` and `headlines.js` are replaced after each trading day.
- For learning only. It isn't investment advice.
