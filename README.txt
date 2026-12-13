MT NEXUS BUSINESS CORE - INSTALLABLE APP (PWA) PACKAGE
=====================================================

Files
- index.html      the app, connected to Supabase (sign-in, shared data, author names)
- manifest.json   app name, colours and icons used when installing
- sw.js           service worker: opens the app offline and caches the PDF libraries
- icons/          app icons

Status
- Connected to Supabase project https://sdntekwhpeucjriqyocy.supabase.co
- Sign-in with email and password; only invited users can sign in.
- Each saved item records who saved it (author name in the database).
- Tested against a mock of Supabase. Not yet tested with the live project.

Before it works
1. Host the folder on HTTPS (required for install and the service worker).
2. Each user must first accept their invitation email and set a password.

Install on a phone
- Android (Chrome): open the address, menu > "Install app" / "Add to Home screen".
- iPhone (Safari): open the address, Share > "Add to Home Screen".
- Laptop (Chrome/Edge): install icon in the address bar.

Not yet built
- Showing "Created by" on documents and lists.
- Role limits in the screens (the database already blocks staff from changing settings,
  banks and users, but the buttons still show).
- Sign-out button.
- Realtime updates: other users' changes appear within about 8 seconds.

Bump the CACHE name in sw.js whenever index.html changes, so users get the update.
