# Turn on "Log in to save progress"

Rep keeps working without this. These steps connect it to a free Firebase project of your own, so your workouts also save to an account and come back on a new phone. It takes about 10 minutes, on a computer.

1. **Make the project.** Go to console.firebase.google.com and sign in with your Google account. Choose **Create a project**, name it `Rep`, and turn Google Analytics off (Rep doesn't use it). Firebase will show its terms here; reading and accepting them is yours to do. Stay on the free **Spark** plan. Rep doesn't need the paid plan, so skip any upgrade prompt.

2. **Connect Rep to it.** On the project's home page, press the web icon `</>` to add a web app. Name it `Rep` and leave Firebase Hosting unticked. Firebase then shows a `firebaseConfig = { ... }` block. On GitHub, open `firebase-config.js` in this repo, press the pencil to edit, and replace `null` with that `{ ... }` block (keep the `;` at the end). Commit. These values aren't secret; step 5 is what keeps your data private.

3. **Turn on email sign-in.** In the left menu go to **Build → Authentication → Get started → Sign-in method**. Pick **Email/Password**, switch on the first toggle only, and save.

4. **Make the database.** Go to **Build → Firestore Database → Create database**. Pick a location near you (any US one is fine) and **Start in production mode**.

5. **Lock it to you.** In Firestore, open the **Rules** tab, replace everything with this, and press **Publish**:

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /users/{uid}/{document=**} {
         allow read, write: if request.auth != null && request.auth.uid == uid;
       }
     }
   }
   ```

   This means each account can only read and write its own workouts.

6. **Log in on your phone.** Give GitHub Pages a minute to update, then open Rep from your Home Screen, close it and open it again so it picks up the new version. Tap **Log in to save progress → Create account**. Your iPhone can suggest a strong password and save it in Passwords. Everything already on the phone goes up to your account.

On a new phone, add Rep to the Home Screen, tap **Log in to save progress**, and log in. Your workouts, routines and settings come back.

If you forget the password, tap **Forgot password?** on the log in screen. Firebase emails a reset link, which can land in spam.
