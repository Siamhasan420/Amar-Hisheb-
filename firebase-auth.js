/* Firebase Auth — Google sign-in (Amar Hisheb)
   Config comes from google-services.json (project: amar-hisheb-9c78f).
   NOTE: In Firebase Console, register a Web app to get a web appId
   (1:...:web:...) and replace appId below. Authorized domains must include
   siamhasan420.github.io (Authentication -> Settings -> Authorized domains). */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyCfyoZzlKvd7DSuDXeTGR9w112MzNC-uZs",
  authDomain: "amar-hisheb-9c78f.firebaseapp.com",
  projectId: "amar-hisheb-9c78f",
  storageBucket: "amar-hisheb-9c78f.firebasestorage.app",
  messagingSenderId: "230573264956",
  appId: "1:230573264956:web:4f1012d86e269664747339"
};

try {
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
  provider.addScope("https://www.googleapis.com/auth/drive.appdata");
  provider.setCustomParameters({ prompt: "select_account" });

  window.signInWithGoogleFirebase = async function () {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential && credential.accessToken) {
      window.__amarDriveToken = {
        access_token: credential.accessToken,
        expires_at: Date.now() + 55 * 60 * 1000
      };
      try { localStorage.setItem("amar-hisheb-drive-sync-v1", "1"); } catch (e) { /* ignore */ }
    }
    return {
      email: result.user.email || "",
      name: result.user.displayName || "",
      picture: result.user.photoURL || "",
      uid: result.user.uid || ""
    };
  };

  onAuthStateChanged(auth, (u) => {
    window.__firebaseUser = u ? { email: u.email || "", uid: u.uid || "" } : null;
  });

  window.__firebaseReady = true;
} catch (e) {
  console.error("Firebase init failed", e);
  window.__firebaseReady = false;
}
