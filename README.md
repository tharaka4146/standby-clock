# StandBy Clock

An iPhone StandBy-style clock and calendar with real-time synced todos and one-tap workout rest timers.

## Run locally

This is a dependency-free static web app. Serve the project folder over HTTP:

```powershell
python -m http.server 4173
```

Then open `http://localhost:4173`.

## Enable todo sync

1. Create a Firebase project at [Firebase Console](https://console.firebase.google.com/).
2. Add a Web app to the project and copy its configuration into `src/firebase-config.js`.
3. In Authentication, enable the Google provider.
4. Create a Firestore database.
5. Apply the included `firestore.rules` using the Firebase CLI:

   ```powershell
   npx firebase-tools login
   npx firebase-tools use --add
   npx firebase-tools deploy --only firestore:rules
   ```

6. In Firebase Authentication settings, add `<your-github-username>.github.io` as an authorized domain.

Firestore data is isolated under `users/{uid}/todos`; the included rules only let an authenticated user access their own list. Local todos are imported into the signed-in account on first login.

## Deploy

The GitHub Actions workflow in `.github/workflows/pages.yml` deploys the site on every push to `main`. In the repository's Pages settings, choose **GitHub Actions** as the source.

## iPhone use

Open the deployed site in Safari, use **Share → Add to Home Screen**, launch it, rotate to landscape, and tap the fullscreen/audio control once. The app requests a screen wake lock where supported. iOS may suspend web timers if the screen is locked, so keep the StandBy display visible while a timer is active.
