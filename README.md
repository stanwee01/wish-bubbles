# Wish Bubbles

Jot down things you might need, see them as floating balloons, and search them on Shopee or Lazada later.

- `index.html` is the app, with its own sign-in screen (email + password).
- `api/auth.js` handles sign up, log in and log out; passwords are stored as scrypt hashes and sessions as hashed tokens, in Neon Postgres (`lib/db.js` creates the tables on first use).
- `api/items.js` keeps each person's list in Neon; each device also keeps a copy so it works offline.
- The first account ever created inherits the old shared list from the Vercel Blob store.
- On Android Chrome: menu ▸ **Add to Home screen** to install it like an app (you can then Share text to it).

Deploy: import this repo in Vercel (no build settings needed — Framework Preset: Other).

## Password reset emails
`lib/mail.js` sends reset links through Gmail. In Vercel ▸ Settings ▸ Environment Variables add:
- `GMAIL_USER` = the Gmail address that sends the emails
- `GMAIL_APP_PASSWORD` = a Google app password for that account (myaccount.google.com/apppasswords)
Then redeploy. Until they're set, "Forgot password?" explains that email reset isn't switched on yet.
