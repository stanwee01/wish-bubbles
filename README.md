# Wish Bubbles

Jot down things you might need, see them as floating balloons, and search them on Shopee or Lazada later.

- `index.html` is the app; `middleware.js` asks for the password once per browser (only a one-way check value is stored in `lib/auth.js`).
- `api/items.js` keeps one shared list in a private Vercel Blob store so every signed-in device sees the same items. Each device also keeps a copy so it works offline.
- On Android Chrome: menu ▸ **Add to Home screen** to install it like an app (you can then Share text to it).

Deploy: import this repo in Vercel (no build settings needed — Framework Preset: Other).
