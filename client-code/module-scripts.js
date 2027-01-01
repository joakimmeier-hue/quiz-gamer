import { getFirestore, doc, setDoc, getDoc, collection, query, where, getDocs } from "https://www.gstatic.com/firebasejs/12.15.0/firebase-firestore.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.15.0/firebase-app.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/12.15.0/firebase-functions.js";
import { 
  getAuth, 
  GoogleAuthProvider, 
  OAuthProvider,
  signInWithPopup, 
  sendEmailVerification,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  linkWithCredential,
  onAuthStateChanged, 
  signOut
} from "https://www.gstatic.com/firebasejs/12.15.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyAfZQM3H5XAYkEt2ARInoA1Xs-Qd1DXL_s",
  authDomain: "quizgamer-web-app.firebaseapp.com",
  projectId: "quizgamer-web-app",
  storageBucket: "quizgamer-web-app.firebasestorage.app",
  messagingSenderId: "229730753032",
  appId: "1:229730753032:web:723d0c4334058a47084fbd",
  measurementId: "G-TNBLZFSFG6"
};

// ── INITIALIZE FIREBASE ──
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app);

// ── CALLABLE FUNCTIONS ──
const completeProfileFn = httpsCallable(functions, "completeProfile");
const changeUsernameFn = httpsCallable(functions, "changeUsername");
const getGamesFn = httpsCallable(functions, "getGames");
const getSeasonFn = httpsCallable(functions, "getSeason");
const getGameInfoFn = httpsCallable(functions, "getGameInfo");
const startGameFn = httpsCallable(functions, "startGame");
const gradeGameFn = httpsCallable(functions, "gradeGame");
const getLeaderboardsFn = httpsCallable(functions, "getLeaderboards");
const getReviewFn = httpsCallable(functions, 'getReview');
const payForReviewFn = httpsCallable(functions, "payForReview");

// ── SETUP PROVIDERS ──
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

const microsoftProvider = new OAuthProvider('microsoft.com');
microsoftProvider.setCustomParameters({ prompt: 'select_account' });

async function sendAccountVerificationEmail(user) {
  try {
    await sendEmailVerification(user, {
      url: `${window.location.origin}/?emailVerified=1`,
    });
    return false;
  } catch (error) {
    if (error.code !== 'auth/unauthorized-continue-uri') throw error;

    console.warn(
      'Email verification return domain is not authorized; sending a standard Firebase verification link instead.'
    );
    await sendEmailVerification(user);
    return true;
  }
}

let currentUser = null;
let pendingAction = null; 
let isAuthenticating = false; // NYTT: skydd mot dubbla samtidiga inloggningsförsök
let profileCompleteResolver = null;
let emailVerificationAuthTransition = false;


// ── DOM ELEMENTS ──
const loginModal = document.getElementById('login-modal');
const googleLoginBtn = document.getElementById('google-login-btn');
const microsoftLoginBtn = document.getElementById('microsoft-login-btn'); // Fixed variable name
const userDisplayName = document.getElementById('user-display-name');
const userLevelEl = document.getElementById('user-level');
const levelBarEl = document.querySelector('.level-bar');
const userScoreEl = document.getElementById('user-total-score');
const userRankEl = document.getElementById('user-rank');

// ───── Make number separator like 1,000 ─────
function fmtNum(n) {
  return new Intl.NumberFormat('en-US').format(Number(n));
}

// Ensure currentSlug exists for routing (must be defined before routeGuard runs)
if (typeof currentSlug === 'undefined') {
  let derived = (window.location.pathname || '/').replace(/^\/+|\/+$/g, '');
  if (!derived) {
    // default for root
    derived = 'lobby';
  } else {
    // take the last path segment and strip .html if present
    derived = derived.split('/').pop().replace(/\.html$/i, '');
  }
  // expose as globals so existing code that uses `currentSlug` works
  window.currentSlug = derived;
  currentSlug = derived;
}

// Expose callable Start Game trigger to global scope
window.triggerStartGame = async function(topic, tierLevel) {
  try {
    const result = await startGameFn({ topic, level: tierLevel });
    return result.data; // Returns { sessionId }
  } catch (err) {
    console.error("Start Game Error:", err);

    // If client was modified in DevTools and server rejected request, display server message
    if (typeof showGlobalInfo === 'function') {
      showGlobalInfo(err.message || "Failed to start game session.");
    }
    throw err;
  }
};

function updateAuthUI(user) {
  if (user) {
    // ANVÄNDARE ÄR INLOGGAD
    document.body.classList.add("user-logged-in");
    if (userDisplayName) userDisplayName.textContent = user.displayName || user.email;
    
  } else {
    // ANVÄNDARE ÄR UTLOGGAD
    document.body.classList.remove("user-logged-in");
    
    // 🆕 Reset avatar on logout
    const defaultAvatar = "https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a43d799e6705e122388ffdc_ppic0.svg";
    const currentAvatars = document.querySelectorAll('.current-profile-pic');
    currentAvatars.forEach(img => img.src = defaultAvatar);

    // Close the inventory if it happens to be open when logging out
    closeInventory();
  }
}

function showLoginModal() {
  window.selectedOnboardingAvatar = null;  // 🆕 Reset avatar
  if (currentUser) return; // NYTT: redan inloggad - visa aldrig login-modalen igen
  if (loginModal) {
    loginModal.style.display = 'flex';
    loginModal.style.opacity = '0';
    loginModal.style.transition = 'opacity 250ms ease-out';
    
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        loginModal.style.opacity = '1';
      });
    });
  }
}

function hideLoginModal() {
  if (loginModal) {
    loginModal.style.transition = 'opacity 250ms ease-out';
    loginModal.style.opacity = '0';
    
    setTimeout(() => {
      if (loginModal.style.opacity === '0') {
        loginModal.style.display = 'none';
      }
    }, 250);
  }
}

// ———————————————————————— LOGIN. AUTH. MERGE EMAIL ————————————————————————
// ── EMAIL AUTH MODAL -- ISOLATE FROM GLOBAL SHORTCUTS (.email-auth-modal) ──
window.addEventListener('keydown', function(e) {
  const modal = document.getElementById('email-auth-modal');
  const emailAuthSubmit = document.getElementById('email-auth-submit');
  if (window.getOpenGlobalInfo?.()) return; // a global info popup is open: it handles its own keys
  
  // Check if modal exists and is currently displayed
  if (!modal || modal.style.display === 'none' || getComputedStyle(modal).display === 'none') {
    return; // Modal closed: do nothing, let all other page shortcuts run normal
  }

  // GUARD: Prevent crash if e.key is undefined (browser autofill / IME inputs)
  if (!e.key) return;

  const isInsideModal = e.target.closest('#email-auth-modal');

  // 1. Completely hijack the Enter key
  if (e.key === 'Enter') {
    e.preventDefault();
    e.stopPropagation(); // CRITICAL: Completely kills the event so it never reaches the game

    // Only click if submit button has your valid 'is-active' class
    if (emailAuthSubmit && emailAuthSubmit.classList.contains('is-active')) {
      emailAuthSubmit.click();
    }
    return;
  }

  // 2. Close modal on Escape key press
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation(); // Kill the event here too just in case
    document.getElementById('email-auth-cancel-btn')?.click();
    return;
  }

  // 3. Allow standard typing keys and Tabbing ONLY inside the modal fields
  if (isInsideModal) {
    // Let standard text editing, navigation, and Tab work normally
    if (e.key === 'Tab' || e.key === 'Backspace' || e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key.length === 1) {
      e.stopPropagation(); // Stops external game/page shortcuts from capturing keystrokes
      return;
    }
  }

  // 4. Block all other global keys (spacebars, game hotkeys, page scrolling) while modal is open
  e.preventDefault();
  e.stopPropagation();
}, true); // 'true' = Capture phase (intercepts keys before any other listeners)

// ── CLOSE MODAL ON OUTSIDE CLICK ──
document.getElementById('email-auth-modal')?.addEventListener('click', function(e) {
  // If the click happened on the modal background, but NOT inside the .cp-container1 box
  if (!e.target.closest('.cp-container1')) {
    e.preventDefault(); // Stop any rogue clicks
    
    // Trigger the cancel button exactly like the Escape key does
    const cancelBtn = document.getElementById('email-auth-cancel-btn');
    if (cancelBtn) {
      cancelBtn.click();
    }
  }
});


// ———————————— EMAIL AUTH MODAL POPUP ————————————
const emailAuthModal = document.getElementById('email-auth-modal');
const emailAuthEmail = document.getElementById('email-auth-email');
const emailAuthPassword = document.getElementById('email-auth-password');
const emailAuthSubmit = document.getElementById('email-auth-submit');
const emailAuthTitle = document.getElementById('email-auth-title');
const emailAuthToggleText = document.getElementById('email-auth-toggle-text');
const emailAuthToggleLink = document.getElementById('email-auth-toggle-link');
const emailAuthCancelBtn = document.getElementById('email-auth-cancel-btn');
const emailAuthError = document.getElementById('email-auth-error');

let emailAuthMode = 'signin'; // or 'create'

// ──── 1. HELPER FUNCTIONS (Safe top-level declarations) ────
function validateEmailAuthInputs() {
  if (!emailAuthEmail || !emailAuthPassword) return;

  const email = emailAuthEmail.value.trim();
  const password = emailAuthPassword.value;

  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const isPasswordValid = password.length >= 10;
  const isValid = isEmailValid && isPasswordValid;

  if (emailAuthSubmit) {
    emailAuthSubmit.classList.toggle('is-active', isValid);
    emailAuthSubmit.disabled = !isValid; 
  }
}

function updateEmailAuthUI() {
  if (!emailAuthTitle || !emailAuthSubmit || !emailAuthToggleText || !emailAuthToggleLink) return;

  if (emailAuthMode === 'signin') {
    emailAuthTitle.textContent = 'Sign in with Email';
    emailAuthSubmit.value = 'Sign In';
    emailAuthToggleText.textContent = 'New here?';
    emailAuthToggleLink.textContent = 'Create an account';
  } else {
    emailAuthTitle.textContent = 'Create your account';
    emailAuthSubmit.value = 'Create Account';
    emailAuthToggleText.textContent = 'Already have an account?';
    emailAuthToggleLink.textContent = 'Sign in instead';
  }
}

function showEmailAuthModal() {
  if (!emailAuthModal) return;

  emailAuthMode = 'signin';
  updateEmailAuthUI();

  if (emailAuthEmail) emailAuthEmail.value = '';
  if (emailAuthPassword) emailAuthPassword.value = '';
  if (emailAuthError) emailAuthError.style.display = 'none';

  validateEmailAuthInputs();

  emailAuthModal.style.display = 'flex';

  requestAnimationFrame(() => {
    if (emailAuthEmail) emailAuthEmail.focus();
  });
}

// ──── 2. LAUNCHER LISTENER ────
document.getElementById('email-login-btn')?.addEventListener('click', showEmailAuthModal);

// ──── 3. INPUT & MODAL LISTENERS (Safe initialization) ────
if (emailAuthModal) {
  emailAuthEmail?.addEventListener('input', validateEmailAuthInputs);
  emailAuthPassword?.addEventListener('input', validateEmailAuthInputs);

  emailAuthToggleLink?.addEventListener('click', (e) => {
    e.preventDefault();
    emailAuthMode = emailAuthMode === 'signin' ? 'create' : 'signin';
    updateEmailAuthUI();
    if (emailAuthError) emailAuthError.style.display = 'none';
  });

  emailAuthCancelBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    emailAuthModal.style.display = 'none';
  });

  emailAuthSubmit?.addEventListener('click', async (e) => {
    e.preventDefault();
    if (!emailAuthEmail || !emailAuthPassword) return;

    const email = emailAuthEmail.value.trim();
    const password = emailAuthPassword.value;
    if (emailAuthError) emailAuthError.style.display = 'none';

    if (!email || !password) {
      if (emailAuthError) {
        emailAuthError.textContent = 'Please fill in both fields.';
        emailAuthError.style.display = 'block';
      }
      return;
    }

    emailAuthSubmit.value = emailAuthMode === 'signin' ? 'Signing in...' : 'Creating...';
    emailAuthSubmit.disabled = true;

// ──────── 4. VERIFICATION EMAIL AND LINK ──────────
    let emailAuthUser = null;
    let sendingVerificationEmail = false;
    let usedDefaultVerificationHandler = false;
    const verificationSentMessage = (email, usedDefault) =>
    `A verification link has been sent to ${email}. ` +
    (usedDefault
      ? 'Verify your email, return to this site, then sign in to play.'
      : 'Verify your email, then sign in to play. Good luck!') +
      '\n\nNo email? Check your spam or junk folder.';

    try {
      if (emailAuthMode === 'signin') {
        emailVerificationAuthTransition = true;
        const credential = await signInWithEmailAndPassword(auth, email, password);
        emailAuthUser = credential.user;
        if (!emailAuthUser.emailVerified) {
          sendingVerificationEmail = true;
          usedDefaultVerificationHandler = await sendAccountVerificationEmail(emailAuthUser);
          sendingVerificationEmail = false;
          await signOut(auth);
          emailAuthMode = 'signin';
          updateEmailAuthUI();
          emailAuthSubmit.value = 'Sign In';
          emailAuthSubmit.disabled = false;
            if (typeof window.showGlobalInfo === 'function') {
              window.showGlobalInfo(verificationSentMessage(email, usedDefaultVerificationHandler));
            }
          
          return;
        }
      } else {
        emailVerificationAuthTransition = true;
        const credential = await createUserWithEmailAndPassword(auth, email, password);
        emailAuthUser = credential.user;
        sendingVerificationEmail = true;
        usedDefaultVerificationHandler = await sendAccountVerificationEmail(emailAuthUser);
        sendingVerificationEmail = false;
        await signOut(auth);
        emailAuthMode = 'signin';
        updateEmailAuthUI();
        emailAuthSubmit.value = 'Sign In';
        emailAuthSubmit.disabled = false;
          if (typeof window.showGlobalInfo === 'function') {
            window.showGlobalInfo(verificationSentMessage(email, usedDefaultVerificationHandler));
          }
        return;
      }
      emailAuthModal.style.display = 'none';
      if (typeof hideLoginModal === 'function') hideLoginModal();

    } catch (error) {
      console.error("Email auth error:", error);
      if (emailAuthUser && !emailAuthUser.emailVerified && auth.currentUser) {
        try {
          await signOut(auth);
        } catch (signOutError) {
          console.error("Could not sign out the unverified email account:", signOutError);
        }
      }
      if (emailAuthError) {
        if (error.code === 'auth/unauthorized-continue-uri') {
          emailAuthError.textContent = 'Your account was created, but this site domain is not approved for verification links. Please contact support.';
        } else if (sendingVerificationEmail) {
          emailAuthMode = 'signin';
          updateEmailAuthUI();
          emailAuthError.textContent = 'Your account exists, but we could not send the verification email. Please sign in to try again.';
        } else if (error.code === 'auth/email-already-in-use') {
          emailAuthError.textContent = 'This email already has an account. Switch to Sign In; unverified accounts will be sent a verification link.';
        } else if (error.code === 'auth/invalid-credential' || error.code === 'auth/wrong-password') {
          emailAuthError.textContent = 'Could not sign in. Check your password, or try continuing with Google or Microsoft if that is how you signed up.';
        } else if (error.code === 'auth/weak-password') {
          emailAuthError.textContent = 'Password must be at least 10 characters.';
        } else if (error.code === 'auth/invalid-email') {
          emailAuthError.textContent = 'Please enter a valid email address.';
        } else {
          emailAuthError.textContent = 'Something went wrong. Please try again.';
        }
        emailAuthError.style.display = 'block';
      }
      emailAuthSubmit.value = emailAuthMode === 'signin' ? 'Sign In' : 'Create Account';
      emailAuthSubmit.disabled = false;
    } finally {
      emailVerificationAuthTransition = false;
    }
  });
}

// Message on the old tab after verifying from the email inbox
const authChannel = (() => { try { return new BroadcastChannel('qg-auth'); } catch (e) { return null; } })();
if (authChannel) {
  authChannel.onmessage = (ev) => {
    if (!currentUser && ev.data && ev.data.type === 'email-verified' && typeof window.showGlobalInfo === 'function') {
        window.showGlobalInfo('Email verified! You can sign in here, or continue in the other tab.');
    }
  };
  
}

if (new URLSearchParams(window.location.search).get('emailVerified') === '1') {
  const cleanUrl = new URL(window.location.href);
  cleanUrl.searchParams.delete('emailVerified');
  window.history.replaceState(null, '', cleanUrl);
  const showVerifiedNotice = () => {
    if (typeof window.showGlobalInfo === 'function') {
      window.showGlobalInfo('Email verified! Sign in to Quiz Gamer to continue. Good luck!');
    }
  };
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', showVerifiedNotice, { once: true });
  } else {
    showVerifiedNotice();
  }
  authChannel?.postMessage({ type: 'email-verified' });
}


// ── LOGIN HANDLER (Popup-Blocker Safe) ──
async function handleLogin(provider) {
  if (isAuthenticating) return;
  isAuthenticating = true;
  
  try {
    const result = await signInWithPopup(auth, provider);
    if (typeof hideLoginModal === 'function') hideLoginModal();
        
  } catch (error) {
    console.error("Login error object:", error);

    // ── COLLISION DETECTED ──
    if (error.code === 'auth/account-exists-with-different-credential') {
      const email = error.customData?.email;
      const pendingCred = OAuthProvider.credentialFromError(error) || GoogleAuthProvider.credentialFromError(error);
      const verifyingMicrosoft = provider.providerId === 'google.com';
      const verificationProvider = verifyingMicrosoft ? microsoftProvider : googleProvider;
      const verificationName = verifyingMicrosoft ? 'Microsoft' : 'Google';
      const verificationButtonId = 'merge-verify-btn';

      if (email && pendingCred) {
        const mergeDiv = document.createElement('div');
        mergeDiv.style.cssText = 'position:fixed; top:0; left:0; width:100vw; height:100vh; background:rgba(0,0,0,0.85); display:flex; justify-content:center; align-items:center; z-index:99999; backdrop-filter: blur(4px);';
        
        mergeDiv.innerHTML = `
          <div style="padding: 2rem 4rem; text-align:center; max-width:25rem; color:white; border-right: var(--stroke) solid var(--grey-stroke); border-left: var(--stroke) solid var(--grey-stroke);">
            <h2 style="margin-top:0; margin-bottom: 1rem; font-size: 1.3rem;">Account Already Exists</h2>
            <p style="margin-bottom:1rem; font-size: 0.9rem; line-height: 1.4;">The email <b>${email}</b> is already registered with another provider.</p>
            <p style="margin-bottom: 2rem; font-size: 0.9rem; line-height: 1.4;">Please verify your identity with ${verificationName} to link your accounts.</p>
            
            <button id="${verificationButtonId}" class="merge-verify-btn" style="background:white; color:var(--dark-grey); padding:0.8rem 1rem; border:none; cursor:pointer; width:13rem; font-family: inherit; font-size: 1rem; font-weight: 400;">
              Verify with ${verificationName}
            </button>
            
            <button id="cancel-merge-btn" class="cancel-merge-btn" style="background:transparent; color:#fff; padding:0.8rem; border:none; cursor:pointer; margin-top:0.8rem; width:100%; font-family: inherit; font-size: 0.9rem;">
              Cancel
            </button>
          </div>
        `;
        document.body.appendChild(mergeDiv);

        if (typeof initHoverScale === 'function') initHoverScale([verificationButtonId, 'cancel-merge-btn'], 'js-hover-scale');
        if (typeof initPressScale === 'function') initPressScale([verificationButtonId, 'cancel-merge-btn'], 'js-press-scale');

        // Verify the existing account, then link the provider the user just tried.
        document.getElementById(verificationButtonId)?.addEventListener('click', async () => {
          const btn = document.getElementById(verificationButtonId);
          if (btn) btn.innerText = "Verifying...";
          
          try {
            const verifyResult = await signInWithPopup(auth, verificationProvider);
            await linkWithCredential(verifyResult.user, pendingCred);
            
            document.body.removeChild(mergeDiv);
            if (typeof hideLoginModal === 'function') hideLoginModal();
            
            if (typeof window.resolvePendingAction === 'function') {
              window.resolvePendingAction();
            }
          } catch (mergeError) {
            console.error("Merge error:", mergeError);
            if (mergeError.code !== 'auth/popup-closed-by-user') {
              alert("Account linking failed: " + mergeError.message);
            }
            if (btn) btn.innerText = `Verify with ${verificationName}`;
          }
        });

        // Handle Cancel
        document.getElementById('cancel-merge-btn')?.addEventListener('click', () => {
          document.body.removeChild(mergeDiv);
        });

      } else {
        alert("Could not extract linking data. Please log in with your original method.");
      }
    } else if (error.code !== 'auth/popup-closed-by-user') {
      alert("Login failed: " + error.message);
    }
  } finally {
    isAuthenticating = false;
  }
}

// ── ATTACH EVENT LISTENERS ──
if (typeof googleLoginBtn !== 'undefined' && googleLoginBtn) {
  googleLoginBtn.addEventListener('click', () => handleLogin(googleProvider));
}
if (typeof microsoftLoginBtn !== 'undefined' && microsoftLoginBtn) {
  microsoftLoginBtn.addEventListener('click', () => handleLogin(microsoftProvider));
}

// ── CREATE PROFILE (First-time users) ──
function showCreateProfile() {
  const createProfileEl = document.getElementById('create-profile') || document.querySelector('.create-profile');
  if (createProfileEl) {
    createProfileEl.style.display = 'flex';
    createProfileEl.style.opacity = '0';
    createProfileEl.style.transition = 'opacity 250ms ease-out';

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        createProfileEl.style.opacity = '1';

        setTimeout(() => {
          try {
            if (typeof createUsernameInput !== 'undefined' && createUsernameInput) {
              createUsernameInput.blur();
            }
          } catch (err) { /* non-fatal */ }
        }, 0);

      });
    });
  }
}


function hideCreateProfile() {
  const createProfileEl = document.getElementById('create-profile') || document.querySelector('.create-profile');
  if (createProfileEl) {
    createProfileEl.style.transition = 'opacity 250ms ease-out';
    createProfileEl.style.opacity = '0';
    
    setTimeout(() => {
      if (createProfileEl.style.opacity === '0') {
        createProfileEl.style.display = 'none';

        window.selectedOnboardingAvatar = null;
        const defaultAvatar = "https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a43d799e6705e122388ffdc_ppic0.svg";
        // 🔧 scoped to the modal only — not the whole page
        const modalAvatars = createProfileEl.querySelectorAll('.current-profile-pic');
        modalAvatars.forEach(img => img.src = defaultAvatar);

       // Återställ fältet till placeholder för nästa användare
       if (typeof createUsernameInput !== 'undefined' && createUsernameInput) {
           createUsernameInput.value = "";
        }
        if (typeof createProfileSubmitBtn !== 'undefined' && createProfileSubmitBtn) {
            createProfileSubmitBtn.classList.remove('is-active');
            createProfileSubmitBtn.style.pointerEvents = 'none';
        }
        if (typeof errorMsgEl !== 'undefined' && errorMsgEl) {
            errorMsgEl.style.display = 'none';
            errorMsgEl.innerHTML = "";
        }
      }
    }, 250);
  }
}
 
// Görs tillgänglig globalt så att create-profile-flödets "klar/spara"-knapp
// (var den nu ligger) kan anropa hideCreateProfile() + resolvePendingAction()
// när användaren är klar med sin profil.
window.hideCreateProfile = hideCreateProfile;
window.resolvePendingAction = resolvePendingAction;

// ==========================================
// ── 2. CREATE PROFILE LOGIC ──
// ==========================================
const createProfileSubmitBtn = document.getElementById('cp-create-btn'); 
const createUsernameInput = document.getElementById('cp-username-input'); 
const errorMsgEl = document.getElementById('cp-error-msg');
const createDefaultPlaceholder = "Mr Smart";
// Make sure the create input is focusable (fallback if Webflow didn't add tabindex)
if (typeof createUsernameInput !== 'undefined' && createUsernameInput && !createUsernameInput.hasAttribute('tabindex')) {
  createUsernameInput.setAttribute('tabindex', '0');
}

if (createProfileSubmitBtn && createUsernameInput) {
  
  // 1. Koppla fältet till vår nya gemensamma funktion
  setupUsernameInput(createUsernameInput, createProfileSubmitBtn, createDefaultPlaceholder);

// 2. Klick på Create
// ── GATE for waiting on profile completion ──

// ── UPDATE THE CREATE PROFILE SUBMIT HANDLER ──
createProfileSubmitBtn.addEventListener('click', async (e) => {
  e.preventDefault();
  
  if (errorMsgEl) {
    errorMsgEl.style.display = 'none';
    errorMsgEl.innerHTML = "";
  }
  let errors = [];

    // NEW: Safety check - ensure user is authenticated
    if (!currentUser || !currentUser.uid) {
        console.error("❌ User not authenticated!");
        if (errorMsgEl) {
            errorMsgEl.innerHTML = "■ Authentication error. Please log in again.";
            errorMsgEl.style.display = 'block';
        }
        return;
    }

    // -- PROFILBILDS-KOLL --
    const currentAvatarSrc = document.querySelector('.current-profile-pic')?.src || "";
    const defaultAvatarUrl = "https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a43d799e6705e122388ffdc_ppic0.svg";
    if (currentAvatarSrc.includes("ppic0.svg") || currentAvatarSrc === defaultAvatarUrl || currentAvatarSrc === "") {
        errors.push("Please select a profile picture");
    }

    const rawName = createUsernameInput.value.replace(/\u00A0/g, ' ').normalize('NFC').trim();
    
    // -- KÖR DELAD VALIDERING --
    errors = errors.concat(validateUsernameRules(rawName));

    // -- VISA FELMEDDELANDEN (client-side instant feedback) --
    if (errors.length > 0) {
       if (errorMsgEl) {
         errorMsgEl.innerHTML = "■ " + errors.join("<br>■ ");
         errorMsgEl.style.display = 'block';
       }
       return; 
    }

    // -- ALLT GODKÄNT - SPARA (server-side via Cloud Function) --
try {
  createProfileSubmitBtn.textContent = "Saving...";
  createProfileSubmitBtn.style.pointerEvents = 'none';

  console.log("DEBUG: About to call completeProfileFn with:", { username: rawName, profilePicUrl: currentAvatarSrc });
  const result = await completeProfileFn({
    username: rawName,
    profilePicUrl: currentAvatarSrc
  });
  console.log("DEBUG: completeProfileFn returned:", result);

    // After Cloud Function returns successfully
console.log("Cloud function succeeded. Waiting for Firestore sync...");

// Force a Firestore read to ensure data is there
const freshUserDoc = await getDoc(doc(db, "users", currentUser.uid));
console.log("Fresh user doc exists:", freshUserDoc.exists());

if (typeof loadUserData === 'function' && currentUser) {
  await loadUserData(currentUser.uid);
}

    // Update UI after profile is confirmed complete
    if (typeof loadUserData === 'function' && currentUser) {
      await loadUserData(currentUser.uid);
    }

  createProfileSubmitBtn.textContent = "Create";
  createProfileSubmitBtn.style.pointerEvents = 'auto';
  
  const savedName = result.data.username;
  const uiNameElements = document.querySelectorAll('.player-info.username');
  uiNameElements.forEach(el => el.textContent = savedName);
  if (typeof userDisplayName !== 'undefined' && userDisplayName) userDisplayName.textContent = savedName;
  
/*   // Save avatar to Firestore BEFORE closing the modal
  if (typeof saveUserAvatar === 'function') {
    const currentAvatarSrc = document.querySelector('.current-profile-pic')?.src || "";
    await saveUserAvatar(currentAvatarSrc);
    console.log("Avatar saved to Firestore, waiting before reload...");
  }
  
 // NOW load fresh data from Firestore
  if (typeof loadUserData === 'function' && currentUser) {
    await loadUserData(currentUser.uid);
    console.log("User data reloaded after avatar save");
  } */

  if (typeof hideCreateProfile === 'function') hideCreateProfile();
  // ✅ NOW safe to resolve — profile definitely exists in Firestore
  if (typeof resolvePendingAction === 'function') resolvePendingAction();
    
    } catch (error) {
      console.error("Gick inte att spara profilen:", error.message);
      if (errorMsgEl) {
         errorMsgEl.innerHTML = "■ " + (error.message || "Database error. Please try again.");
         errorMsgEl.style.display = 'block';
      }
      createProfileSubmitBtn.textContent = "Create";
      createProfileSubmitBtn.style.pointerEvents = 'auto';
    }
  });
}

// ==========================================
// ── 3. CHANGE USERNAME LOGIC ──
// ==========================================
const changeProfileSubmitBtn = document.getElementById('cp-change-btn'); 
const changeUsernameInput = document.getElementById('change-username-input'); 
const changeErrorMsgEl = document.getElementById('cp-error-msg-change');
const changeInfoText = document.getElementById('cp-change-info'); 
const changeDefaultPlaceholder = "New username";

function lockOutNameChangeUI() {
    if (changeUsernameInput) {
        changeUsernameInput.value = "";
        changeUsernameInput.disabled = true;
        changeUsernameInput.dataset.locked = 'true';
    }
    if (changeProfileSubmitBtn) {
        changeProfileSubmitBtn.textContent = "Change";
        changeProfileSubmitBtn.classList.remove('is-active');
        changeProfileSubmitBtn.style.pointerEvents = 'none';
    }
}

if (changeProfileSubmitBtn && changeUsernameInput) {
  
  // 1. Koppla fältet till vår nya gemensamma funktion (samma som för Create!)
  setupUsernameInput(changeUsernameInput, changeProfileSubmitBtn, changeDefaultPlaceholder);

  // 2. Klick på Change
  changeProfileSubmitBtn.addEventListener('click', async (e) => {
    e.preventDefault();
    
    if (changeErrorMsgEl) {
        changeErrorMsgEl.style.display = 'none';
        changeErrorMsgEl.innerHTML = "";
    }

    const rawName = changeUsernameInput.value.replace(/\u00A0/g, ' ').normalize('NFC').trim();
    
    // -- KÖR DELAD VALIDERING (client-side instant feedback) --
    let errors = validateUsernameRules(rawName);

    // -- VISA FELMEDDELANDEN --
    if (errors.length > 0) {
       if (changeErrorMsgEl) {
         changeErrorMsgEl.innerHTML = "■ " + errors.join("<br>■ ");
         changeErrorMsgEl.style.display = 'block';
       }
       return; 
    }

    // -- ALLT GODKÄNT - SPARA (server-side via Cloud Function) --
    try {
      changeProfileSubmitBtn.textContent = "Saving...";
      changeProfileSubmitBtn.style.pointerEvents = 'none';

      const result = await changeUsernameFn({ username: rawName });

      lockOutNameChangeUI();

      setTimeout(() => {
        const changeModal = document.querySelector('.change-username');
        if (changeModal) {
            changeModal.style.transition = 'opacity 200ms ease';
            changeModal.style.opacity = '0';
            setTimeout(() => {
                changeModal.style.display = 'none';
            }, 200);
        }
        const savedName = result.data.username;
        const uiNameElements = document.querySelectorAll('.player-info.username');
        uiNameElements.forEach(el => el.textContent = savedName);
        if (typeof userDisplayName !== 'undefined' && userDisplayName) userDisplayName.textContent = savedName;
      }, 1000);

    } catch (error) {
      console.error("Gick inte att spara nya namnet:", error.message);
      if (changeErrorMsgEl) {
         changeErrorMsgEl.innerHTML = "■ " + (error.message || "Database error. Please try again.");
         changeErrorMsgEl.style.display = 'block';
      }
      changeProfileSubmitBtn.textContent = "Change";
      changeProfileSubmitBtn.style.pointerEvents = 'auto';
    }
  });
}

// ── LÖS DET SOM ANVÄNDAREN FÖRSÖKTE GÖRA INNAN INLOGGNING KRÄVDES ──
function resolvePendingAction() {
  console.log("resolvePendingAction() utlöst. Aktiv handling:", pendingAction);
  if (!pendingAction) {
    console.log("Ingen handling låg i kö.");
    return;
  }

  if (pendingAction === 'INVENTORY') {
    openInventory();
  } else if (pendingAction === 'GMA_PASSWORD') {
    // login done: open the password box by clicking the link again (now logged in)
    setTimeout(() => {
      const pwLink = document.querySelector('.games-link-block.is-password-gma');
      if (pwLink) pwLink.click();
    }, 350);   // let the login modal fade out first
  } else {
    // pendingAction är en URL (spel-länk)
    console.log("Navigerar vidare till spel-länk:", pendingAction);

    // Klistra in detta: Sätt rätt navFrom i sessionStorage så Route Guarden godkänner spelet direkt
    const gameMatch = pendingAction.match(/([a-z]+)-game-\d+/);
    if (gameMatch) {
      const theme = gameMatch[1];
      sessionStorage.setItem('navFrom', `${theme}-start`);
    }

    if (typeof window.triggerPageExit === 'function') {
      window.triggerPageExit(pendingAction);
    } else {
      window.location.href = pendingAction;
    }
  }

  pendingAction = null;
}

// Close the avatar picker (.pp-grid-wrapper) if it's open: presses its own closer, so the
// Webflow interaction "pp hide" runs its fade. Last resort if the closer is missing: hide it directly.
function hidePPDropdown() {
  const grid = [...document.querySelectorAll('.pp-grid-wrapper')]
    .find(el => getComputedStyle(el).display !== 'none' && el.getClientRects().length);
  if (!grid || grid.dataset.closing === 'true') return;
  grid.dataset.closing = 'true'; // one close per opening (Esc spam, double clicks)
  setTimeout(() => { delete grid.dataset.closing; }, 600);
  const closer = grid.querySelector('.pp-dropdown-closer') || document.querySelector('.pp-dropdown-closer');
  if (closer) closer.click();
  else grid.style.display = 'none';
}

// ── INVENTORY: one side panel on every page ──
// The slide in/out is the Webflow interaction on the panel's own buttons: .i-btn-arrow opens,
// .i-btn-cross closes (and is only displayed while open). The code just presses those buttons,
// so the keyboard, the navbar button and the panel's tab all run the same animation.
window.isGameInvAnimating = false;
const invBtn = (cls) => document.querySelector(cls);
function isInventoryOpen() {
  const cross = invBtn('.i-btn-cross');
  return !!cross && getComputedStyle(cross).display !== 'none';
}
window.isInventoryOpen = isInventoryOpen; // global-scripts' Esc handling leaves the key to the inventory
function pressInvButton(btn) {
  if (!btn || window.isGameInvAnimating) return;
  window.isGameInvAnimating = true; // blocks spamming while the slide starts
  btn.click();
  setTimeout(() => { window.isGameInvAnimating = false; }, 150);
}
function openInventory() {
  if (isInventoryOpen()) return;
  if (document.body.dataset.page !== 'game') hidePPDropdown(); // open in a clean state (lobby avatar picker)
  pressInvButton(invBtn('.i-btn-arrow'));
}
function closeInventory() {
  if (!isInventoryOpen()) return;
  if (document.body.dataset.page !== 'game') hidePPDropdown();
  pressInvButton(invBtn('.i-btn-cross'));
}

// The panel's own tab (.i-btn-arrow): login first where it's needed, and start at the top on every open.
// Window capture runs before the Webflow interaction, so a blocked click never opens the panel.
window.addEventListener('click', (e) => {
  if (!e.target.closest || !e.target.closest('.i-btn-arrow')) return;
  if (!currentUser && document.body.dataset.page !== 'game') {
    e.preventDefault();
    e.stopImmediatePropagation();
    pendingAction = 'INVENTORY';
    showLoginModal();
    return;
  }
  const content = document.querySelector('.inventory-content');
  if (content) content.scrollTop = 0;
}, true);

// ── TANGENTBORDS-LYSSNARE (I, TAB, ESC) ──
document.addEventListener('keydown', (e) => {
  if (e.repeat) return; // Stoppar buggar om man håller inne knappen
  const key = (e.key || '').toLowerCase();
  const createProfileOpen = Array.from(document.querySelectorAll('#create-profile, .create-profile')).some((modal) => {
    const style = window.getComputedStyle(modal);
    return style.display !== 'none' && style.visibility !== 'hidden' && modal.getClientRects().length > 0;
  });
  if (createProfileOpen) return;  

  // --- 1) PP-GRID-WRAPPER PRIORITY: ESC should close any open pp-grid-wrapper first ---
  if (key === 'escape') {
    const openGrid = Array.from(document.querySelectorAll('.pp-grid-wrapper')).find(el => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && (rect.width > 0 || rect.height > 0);
    });
    if (openGrid) {
      e.preventDefault();
      e.stopImmediatePropagation();
      hidePPDropdown();
      return; // stop further handling — pp-grid-wrapper closed
    }
  }
  // Allow ESC to operate even if user is typing
  if (key !== 'escape' && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
  // --- BRILJANT SPÄRR: Kolla om någon modal/overlay ligger i vägen ---
  const blockingSelectors = [
    '.login-modal-wrapper',
    '.create-profile',
    '.change-username',
    '.intro-overlay-grp'
  ];
  let visibleModal = null;
  for (let selector of blockingSelectors) {
    const el = document.querySelector(selector);
    if (el && window.getComputedStyle(el).display !== 'none') {
      visibleModal = el;
      break;
    }
  }
  if (visibleModal) {
    if (key === 'escape' && visibleModal.classList.contains('change-username')) {
      visibleModal.click();
    }
    if (key === 'escape' && visibleModal.classList.contains('login-modal-wrapper')) {
      hideLoginModal();
    }
    return;
  }
  // I / Tab toggle the inventory, Esc closes it. Same on every page.
  if (key === 'i' || key === 'tab') {
    e.preventDefault();
    // Lobby: log in first. (Game pages always have a user; auth may just not have loaded yet.)
    if (!currentUser && document.body.dataset.page !== 'game') {
      pendingAction = 'INVENTORY';
      showLoginModal();
      return;
    }
    if (isInventoryOpen()) closeInventory();
    else openInventory();
    return;
  }
  if (key === 'escape' && isInventoryOpen()) {
    e.preventDefault();
    e.stopImmediatePropagation();
    closeInventory();
  }
}, true);

  // ── CHANGE USERNAME MODAL: lives "inside" the inventory, so it closes first ──
  // The modal is moved to the end of <body> and placed above the inventory, so it can't end up
  // behind the panel (or trapped by the sliding panel's transform).
  function raiseChangeModal(modal) {
    if (modal.parentElement !== document.body) document.body.appendChild(modal);
    const inv = document.querySelector('.inventory-overlay');
    const invZ = inv ? parseInt(getComputedStyle(inv).zIndex, 10) || 0 : 0;
    modal.style.zIndex = String(Math.max(invZ + 1, 1000));
  }
  function closeChangeModal(modal) {
    if (modal.dataset.closing === 'true') return;
    modal.dataset.closing = 'true';
    modal.style.transition = 'opacity 200ms ease';
    modal.style.opacity = '0';
    setTimeout(() => {
      delete modal.dataset.closing;
      modal.style.display = 'none';
      // Reset the field when the modal closes (unless permanently locked)
      if (changeUsernameInput && !changeUsernameInput.disabled) {
        changeUsernameInput.value = "";
        if (changeProfileSubmitBtn) {
          changeProfileSubmitBtn.classList.remove('is-active');
          changeProfileSubmitBtn.style.pointerEvents = 'none';
        }
        if (changeErrorMsgEl) {
          changeErrorMsgEl.style.display = 'none';
          changeErrorMsgEl.innerHTML = "";
        }
      }
    }, 200);
  }
  // While the modal is open, a click closes ONLY the modal when it lands on its backdrop (also what Esc
  // clicks), on an .exit-cross inside it, or anywhere outside it (inventory, its cross, the dark area).
  // Window capture runs before everything else, including the Webflow interactions, and the click is
  // stopped there, so the inventory stays open. Clicks inside the modal's content work as normal.
  window.addEventListener('click', (e) => {
    const modal = [...document.querySelectorAll('.change-username')]
      .find(m => getComputedStyle(m).display !== 'none' && m.dataset.closing !== 'true');
    if (!modal) return;
    const inside = modal.contains(e.target);
    if (inside && e.target !== modal && !e.target.closest('.exit-cross')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    closeChangeModal(modal);
  }, true);

  // ── GLOBAL KLICKLYSSNARE ──
  document.addEventListener('click', async (e) => {
    const isGameSide = document.body.dataset.page === 'game';
   
    // -- OPEN CHANGE USERNAME MODAL (on top of the inventory) --
    const usernameLabel = e.target.closest('.player-info.username');
    if (usernameLabel) {
        const changeModal = document.querySelector('.change-username');
        if (changeModal) {
            raiseChangeModal(changeModal);
            delete changeModal.dataset.closing;
            changeModal.style.display = 'flex';
            changeModal.style.opacity = '0';
            if (changeUsernameInput?.dataset.locked === 'true' && changeInfoText) {
                changeInfoText.textContent = "Username already changed once, sorry!";
            }
            // Small delay so display:flex is applied before the opacity animates
            setTimeout(() => {
              changeModal.style.transition = 'opacity 200ms ease';
              changeModal.style.opacity = '1';
          }, 10);
        }
        return;
    }
        // 0. LOG IN (navbar menu: .burger-links.login, shown only when logged out)
    if (e.target.closest('.burger-links.login')) {
      e.preventDefault();
      if (typeof window.closeNavMenu === 'function') window.closeNavMenu();
      if (!currentUser) showLoginModal();
      return;
    }
        // 1. LOG OUT (navbar menu: .burger-links.logout)
    const logoutBtn = e.target.closest('.burger-links.logout');
    if (logoutBtn) {
      e.preventDefault();
      try {
        await signOut(auth);
        if (typeof window.closeNavMenu === 'function') window.closeNavMenu(); // only after a successful logout
      } catch (error) {
        console.error("Logout failed:", error);
      }
      return; 
    }

// 3. BYT PROFILBILD (Uppdaterad för att vara kraschsäker)
const option = e.target.closest('.profile-pic-option');
if (option && !isGameSide) {
  const selectedSrc = option.src;
  const currentAvatars = document.querySelectorAll('.current-profile-pic');

  if (window.__syntheticClickRunning) {
    console.log('pp-option: ignoring click because synthetic click is running');
    return;
  }
  if (event && (event._synthetic || event.isTrusted === false)) {
    console.log('pp-option: ignoring synthetic/untrusted event', event);
    return;
  }

  if (selectedSrc && currentAvatars.length > 0) {
    // Uppdatera ALLA profilbilder i UI direkt (Lobby, dropdown, etc.)
    currentAvatars.forEach(img => img.src = selectedSrc);

    // --- KRASCHSÄKER KONTROLL ---
    // BYT UT '.put-your-real-class-here' MOT KLASSEN PÅ DIN SKAPA PROFIL-MODAL
    const profileModal = document.querySelector('.create-profile');
    
    // Om modalen finns OCH den är synlig, är det en ny användare. Annars false.
    const isNewUser = profileModal ? getComputedStyle(profileModal).display !== 'none' : false;
    
    if (!isNewUser) {
      // User is fully registered, safe to update DB directly
      saveUserAvatar(selectedSrc).catch(err => console.error("Unable to save avatar:", err));
    } else {
      // User is in onboarding. Save it to a global variable so your completeProfile function can use it.
      window.selectedOnboardingAvatar = selectedSrc;
      console.log("Avatar selected for new profile, waiting for form submit...");
    }

    // Close the avatar picker if still open
    if (typeof hidePPDropdown === 'function') hidePPDropdown();
  }

  // Stop further click handling for this event
  return;
}

    // 4. GATEKEEPER FÖR SPEL-LÄNKAR
    // OBS: .games-link-block är nu undantagen i global-scripts.js:s egna
    // länk/transition-hanterare, så ALL navigation för dessa länkar sköts härifrån.
    const gameBtn = e.target.closest('.games-link-block');
    if (gameBtn) {
      e.preventDefault();
      e.stopPropagation();

      if (!currentUser) {
        pendingAction = gameBtn.href;
        showLoginModal();
      } else if (gameBtn.classList.contains('is-password-gma')) {
        // password overlay is opened by the Webflow interaction, nothing to navigate to
      } else {
        if (typeof window.triggerPageExit === 'function') {
          window.triggerPageExit(gameBtn.href);
        } else {
          window.location.href = gameBtn.href;
        }
      }
      return;
    }

    // GMA password link: not logged in -> login popup first (same flow as the other game links)
    document.addEventListener('click', (e) => {
      const pwLink = e.target.closest('.games-link-block.is-password-gma');
      if (!pwLink || currentUser) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      pendingAction = 'GMA_PASSWORD';
      showLoginModal();
    }, true);

    // 5. NAVBAR INVENTORY BUTTON: login first, then the same slide-in as the panel's tab
    if (e.target.closest('#lobby-inventory-btn')) {
      e.preventDefault();
      e.stopPropagation();
      if (!currentUser) {
        pendingAction = 'INVENTORY';
        showLoginModal();
      } else {
        openInventory();
      }
      return;
    }

    // 5b. Extra close buttons inside the panel, if any are left
    if (e.target.closest('#i-lobby-back, #exit-cross-inv')) {
      e.preventDefault();
      e.stopPropagation();
      closeInventory();
      return;
    }
  }); 


// HÄMTA DATA (BILD + STATS)
async function loadUserData(uid) {
   const currentAvatars = document.querySelectorAll('.current-profile-pic');
   const defaultAvatar = "https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a43d799e6705e122388ffdc_ppic0.svg";
   
   // 🆕 Paint instantly from cache, before the network call even starts
  const cached = localStorage.getItem('cachedAvatar_' + uid);
  if (cached && currentAvatars.length > 0) {
    currentAvatars.forEach(img => img.src = cached);
  }

   try {
    const userDocRef = doc(db, "users", uid);
    const userDoc = await getDoc(userDocRef);
    if (userDoc.exists()) {
      const data = userDoc.data();
      if (currentAvatars.length > 0) {
        const finalSrc = data.profilePicUrl || defaultAvatar;
        currentAvatars.forEach(img => img.src = finalSrc);
        if (data.profilePicUrl) localStorage.setItem('cachedAvatar_' + uid, data.profilePicUrl); // keep cache fresh
        }
       
       // Uppdatera resten av UI med sparad data
       if (userLevelEl) userLevelEl.textContent = "Level " + (data.level || 1);
       if (levelBarEl) levelBarEl.style.width = ((data.levelProgress || 0) * 100) + "%";
       if (userScoreEl) userScoreEl.textContent = fmtNum(data.totalScore || 0);
       if (userRankEl) userRankEl.textContent = fmtNum(data.rank || 0);
       if (userDisplayName) userDisplayName.textContent = data.username || "Player";
       // NYTT: Tvinga ut namnet till alla UI-element när sidan laddas
        const uiNameElements = document.querySelectorAll('.player-info.username');
        uiNameElements.forEach(el => {
            el.textContent = data.username || "Player";
        });
       

       // NYTT: Kolla om användaren redan bytt namn en gång
       if (data.hasChangedUsername) {
           lockOutNameChangeUI(); // Låser UI:t (funktionen skapar vi längre ner)
       }

    } else {
      // 2. HELT NY SPELARE
      if (currentAvatars.length > 0) {
      currentAvatars.forEach(img => img.src = defaultAvatar);
      }
      
      if (userLevelEl) userLevelEl.textContent = "Level 1";
      if (levelBarEl) levelBarEl.style.width = "0%";
      if (userScoreEl) userScoreEl.textContent = "0";
      if (userRankEl) userRankEl.textContent = "0";
      
      if (userDisplayName) userDisplayName.textContent = "New Player";
      
      console.log("Ny användare detekterad. Vänter på profilskapare...");
    }
   } catch (error) {
     console.error("Failed to load user data:", error);
   }
}

// SAVE PROFILE PICTURE
  async function saveUserAvatar(avatarUrl) {
    
  if (!currentUser) return;
  try {
    const userDocRef = doc(db, "users", currentUser.uid);
    await setDoc(userDocRef, { profilePicUrl: avatarUrl, isBot: false, updatedAt: new Date() }, { merge: true });
    localStorage.setItem('cachedAvatar_' + currentUser.uid, avatarUrl); // 🆕
    console.log("Profile picture successfully saved!");
  } catch (error) {
    console.error("Failed to save profile picture to database:", error);
  }
}
window.saveUserAvatar = saveUserAvatar;  // remove later

// ── GLOBAL STATE FOR UI SCRIPTS ──
window.currentUserData = null; // <-- ADDED 1: Initialize global variable

// ── FIREBASE AUTH OBSERVER ── & ── INCOMPLETE ACCOUNT RECOVERY ──
// ── UPDATE onAuthStateChanged to RESOLVE when profile is complete ──
  let lastLbUid;   // once, above onAuthStateChanged
  onAuthStateChanged(auth, async (user) => {
  const isUnverifiedEmailAccount = user &&
    user.providerData.some((provider) => provider.providerId === 'password') &&
    !user.emailVerified;
  if (isUnverifiedEmailAccount) {
    currentUser = null;
    window.currentUserData = null;
    updateAuthUI(null);
    updateTierLocks(1);
    if (!emailVerificationAuthTransition) {
      try {
        await signOut(auth);
      } catch (error) {
        console.error("Could not sign out the unverified email account:", error);
      }
    }
    return;
  }

  currentUser = user;
  updateAuthUI(user);

  const lbUid = user ? user.uid : null;
  if (lbUid !== lastLbUid) {
    lastLbUid = lbUid;
    window.lbResetIdentity?.();
  }
  // 1. LOGGED OUT STATE
  if (!user) {
    window.currentUserData = null;
    updateTierLocks(1); // <-- Resets lock icons to default (locked) for guests
    routeGuard(false);
    return;
  }

  try {
    const userDocRef = doc(db, "users", user.uid);
    const userDoc = await getUserDocWithRetry(userDocRef);
    if (auth.currentUser?.uid !== user.uid) return; // signed out or switched while waiting

    if (!userDoc.exists()) {
      console.log("🔴 NEW USER - Showing create profile");
      hideLoginModal();
      showCreateProfile();
      updateTierLocks(1); // New user has no doc yet -> fallback to level 1
      routeGuard(false);
      return;
    }

    const userData = userDoc.data();
    window.currentUserData = userData;

    // 2. LOGGED IN STATE - Unlock tiers based on actual level from Firestore
    updateTierLocks(userData?.level || 1); // <-- PLACED HERE (after userData is loaded)

    const hasUsername = userData.username && userData.username.trim() !== "";
    const hasProfilePic = userData.profilePicUrl && userData.profilePicUrl !== "";

    if (!hasUsername || !hasProfilePic) {
      console.log("🟡 INCOMPLETE PROFILE - Forcing create profile");
      hideLoginModal();
      showCreateProfile();
      routeGuard(false);
      return;
    }

    // ✅ User is complete!
    hideLoginModal();
    loadUserData(user.uid);
    routeGuard(true);
    
    // ✅ RESOLVE the pending action gate if waiting
    if (profileCompleteResolver) {
      profileCompleteResolver();
      profileCompleteResolver = null;
    }

    // Existing user: safe to resolve their pending action immediately
    if (typeof window.resolvePendingAction === 'function') {
      window.resolvePendingAction();
    }
    
  } catch (err) {
    // Could not read the user doc (offline, waking tab, network hiccup). That says nothing
    // about whether the profile exists, so never show Create profile here: an existing user
    // would be asked to make a profile they already have. Tell them, and reload once back online.
    console.warn("Firestore error (user doc):", err.message || err);
    window.showGlobalInfo?.("Connection problem. Check your internet, or reload the page.");
    window.addEventListener("online", () => location.reload(), { once: true });
  }
});

// Read the user doc, retrying a few times: right after a phone wakes a sleeping tab,
// the first reads often fail ("client is offline") before the network is back.
async function getUserDocWithRetry(ref, delays = [800, 2000, 4000]) {
  for (let i = 0; ; i++) {
    try {
      return await getDoc(ref);
    } catch (err) {
      if (i >= delays.length) throw err;
      await new Promise((r) => setTimeout(r, delays[i]));
    }
  }
}

// ── ROUTE GUARD SYSTEM ──────────────────────────────────────────────
let routeGuardHasRun = false;

function routeGuard(isLoggedIn) {
    if (routeGuardHasRun) return;

    const PUBLIC_PAGES = ['lobby', 'terms', 'privacy', 'scorecard']; // scorecard: shared result, opened by anyone with the link
    if (!isLoggedIn && !PUBLIC_PAGES.includes(currentSlug)) {
        window.location.replace('/');
        return;
    }
    if (!isLoggedIn) return;

    routeGuardHasRun = true;

    const cameFrom = sessionStorage.getItem('navFrom');
    sessionStorage.removeItem('navFrom');
    if (currentSlug === 'score') {
    const authorized = sessionStorage.getItem('scoreAuthorized') === 'true';
    sessionStorage.removeItem('scoreAuthorized');
    if (!authorized && cameFrom !== 'score-review') {
        window.location.replace('/');
        return;
    }
}
if (currentSlug === 'score-review' && cameFrom !== 'score') {
        window.location.replace('/');
        return;
    }
if (currentSlug === 'gma-start') {
    if (sessionStorage.getItem('gmaAuthorized') !== 'true') {
        window.location.replace('/');
        return;
    }
}
      if (currentSlug === 'quiz-game' || currentSlug === 'gma-game' || isSeasonTopic(currentSlug.replace(/-game$/, ''))) {
      const topic = sessionStorage.getItem('activeTopic');
      // Allowed: from the start page, or a Replay from score/score-review (launchGame just made a fresh session)
      const isReplay = (cameFrom === 'score' || cameFrom === 'score-review') && !!sessionStorage.getItem('activeSessionId');
      if (!topic || (cameFrom !== `${topic}-start` && !isReplay)) {
        window.location.replace(topic ? '/' + topic + '-start' : '/');
        return;
      }
    }
}

// ==========================================
// ── 1. SHARED COMPONENT FOR TEXT FIELD ── cp at least
// ==========================================
// Denna funktion fungerar som en komponent. Den ger båda fälten exakt samma beteende.
function setupUsernameInput(inputEl, btnEl, defaultPlaceholder) {
    if (!inputEl || !btnEl) return;
    inputEl.placeholder = defaultPlaceholder;
    inputEl.maxLength = 28;

    // -- BLUR --
    inputEl.addEventListener('blur', () => {
        inputEl.value = inputEl.value.trim();
    });
    // -- TANGENTTRYCK (Enter, Mellanslag, Max 14) --
    inputEl.addEventListener('keydown', (e) => {
        e.stopPropagation();
        const allowedKeys = ['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Tab'];
        const currentText = inputEl.value;
        
        // ENTER: Hindra radbyte och klicka på fältets tillhörande knapp
        if (e.key === 'Enter') { 
            e.preventDefault(); 
            const btnStyle = window.getComputedStyle(btnEl);    
            if (btnStyle.pointerEvents !== 'none') {
                btnEl.click(); 
            }
            return; 
        }
        // MELLANSLAG: Stoppa endast om det är det allra första tecknet. 
        if (e.key === ' ' && currentText.length === 0) {
            e.preventDefault(); 
            return; 
        }
        
        if ([...e.key].length === 1 && !allowedKeys.includes(e.key) && !e.ctrlKey && !e.metaKey) {
            const nextText = currentText.slice(0, inputEl.selectionStart) + e.key + currentText.slice(inputEl.selectionEnd);
            if ([...nextText.normalize('NFC')].length > 14) e.preventDefault();
        }
    });
    // -- KLISTRA IN (Tvätta bort radbrytningar) --
    inputEl.addEventListener('paste', (e) => {
        e.preventDefault();
        const pasteText = e.clipboardData.getData('text').replace(/[\r\n]+/g, '');
        const start = inputEl.selectionStart;
        const end = inputEl.selectionEnd;
        const remainingText = (inputEl.value.slice(0, start) + inputEl.value.slice(end)).normalize('NFC');
        const available = Math.max(0, 14 - [...remainingText].length);
        const limitedPaste = [...pasteText.normalize('NFC')].slice(0, available).join('');
        inputEl.setRangeText(limitedPaste, start, end, 'end');
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // -- VÄCK KNAPPEN NÄR MAN SKRIVER --
    inputEl.addEventListener('input', () => {
    if (inputEl.value.trim().length > 0) {
        btnEl.classList.add('is-active');
        btnEl.style.pointerEvents = 'auto';
    } else {
        btnEl.classList.remove('is-active');
        btnEl.style.pointerEvents = 'none';
    }
  });
}
// -- DELAD VALIDERINGS-KOMPONENT --
function validateUsernameRules(rawName) {
    let errors = [];
    const letterCount = (rawName.match(/\p{L}/gu) || []).length;
    if (rawName.length < 1 || letterCount < 1) {
        errors.push("Minimum 1 letter");
    }
    if ([...rawName].length > 14) errors.push("Maximum 14 characters");
    if (/ {2,}/.test(rawName)) errors.push("Only single spaces between words");
    const invalidCharRegex = /[^\p{L}\p{M}0-9\-_. ]|(?:^|[^\p{L}\p{M}])\p{M}/u;
    const repeatedSeparatorRegex = /([_.-])\1/;
    if (invalidCharRegex.test(rawName)) errors.push("Oops, invalid character");
    if (repeatedSeparatorRegex.test(rawName)) {
        errors.push("Oops, don't repeat ., _, or - in a row");
    }
    return errors;
}

// ────────────────────────────────────────────────── GAME START ──────────────────────────────────────────────────────────────
// ── GAME INFO PANEL ───
let gameInfoLoadId = 0;
window.loadGameInfo = async function(topic, level) {
  window.applyGameConfig(topic, level); 
  if (!currentUser) return;
  
  const myLoad = ++gameInfoLoadId;
  setGameInfoLoading(true);

  const gameId = `${topic}-l${level}`;

  let preAttempts = 0;
  let highscore = 0;
  let lbHighscore = 0;

  // 1. Fetch User Stats
  try {
    const attemptRef = doc(db, "users", currentUser.uid, "attempts", gameId);
    const attemptSnap = await getDoc(attemptRef);
    if (attemptSnap.exists()) {
      preAttempts = attemptSnap.data().attemptCount || 0;
      highscore = attemptSnap.data().bestScore || 0;
    }
  } catch (err) {
    console.error("Failed to load attempt data:", err.message);
  }

  // 2. Fetch Leaderboard Stats
  try {
    const result = await getGameInfoFn({ topic, level: parseInt(level, 10) });
    lbHighscore = result.data.lbHighscore || 0;
  } catch (err) {
    console.error("Failed to load leaderboard highscore:", err.message);
  }

  // a newer tier was selected while we were waiting: drop this result
  if (myLoad !== gameInfoLoadId) return;

  // 3. Format numbers with fmtNum and update the DOM
  const preAttemptsEl = document.getElementById('pre-attempts');
  const highscoreEl = document.getElementById('highscore');
  const lbHighscoreEl = document.getElementById('lb-highscore');

  if (preAttemptsEl) preAttemptsEl.textContent = fmtNum(preAttempts);
  if (highscoreEl) highscoreEl.textContent = fmtNum(highscore);
  if (lbHighscoreEl) lbHighscoreEl.textContent = fmtNum(lbHighscore);
  setGameInfoLoading(false);
};

// GMA start page is hardcoded in Webflow: only fill in the player's own numbers
async function loadGmaPanel() {
  try {
    const snap = await getDoc(doc(db, "users", currentUser.uid, "attempts", "gma-l1"));
    if (!snap.exists()) return;
    const preAttemptsEl = document.getElementById('pre-attempts');
    const highscoreEl = document.getElementById('highscore');
    if (preAttemptsEl) preAttemptsEl.textContent = fmtNum(snap.data().attemptCount || 0);
    if (highscoreEl) highscoreEl.textContent = fmtNum(snap.data().bestScore || 0);
  } catch (err) {
    console.error("Failed to load GMA stats:", err.message);
  }
}

// ── Initial Page Load Trigger (Defaults to Level 1) ───
(function initGameInfoPanel() {
  const gameMatch = currentSlug.match(/^([a-z0-9-]+)-start$/i);
  if (!gameMatch) return;
  const topic = gameMatch[1];

  const tryInitialLoad = () => {
    if (!currentUser) {
      setTimeout(tryInitialLoad, 200);
      return;
    }
    loadGames();
    [1, 2, 3, 4, 5].forEach(getRatingData);
    window.resetGameInfoPanel();

      if (topic === "gma") loadGmaPanel();
      if (isSeasonTopic(topic)) window.loadGameInfo(topic, SEASON_TIER);
    };
  tryInitialLoad();
})();


// ───────────────── DYNAMIC GAME RATING SYSTEM (DIFF & timePenalty LOTTIES) ──────────────────────────────
const RATING_URLS = { // ── RATINGS DATA ─────────────────────────────────────
  1: "https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/69f24a3a01ff91c4daae84ea_8e887747e3ba33e13abe0f0ecf20f8c3_game-rating-1.json",
  2: "https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/69f24a3aacb1ae9005246beb_fb961f804f2fdd5ce30bc34154460c81_game-rating-2.json",
  3: "https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/69f24a3a01ff91c4daae84ef_39c3184c88a5b2c7eb7af0f7fe28db82_game-rating-3.json",
  4: "https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/69f24a3a18793645ec4b0cf8_1e2abae4f6446cc2b1ff8fa10aae3b2d_game-rating-4.json",
  5: "https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/69f24a3a729f5fafbcaa9390_1e843ebf46507e94a1d413a8073bb7d5_game-rating-5.json",
 };

let GAME_CONFIG = {};
let gamesReady = null;
function loadGames() {
  if (!gamesReady) {
    gamesReady = getGamesFn()
      .then((r) => { GAME_CONFIG = r.data; })
      .catch((e) => { gamesReady = null; console.error("getGames failed:", e.message); });
  }
  return gamesReady;
}

var Webflow = window.Webflow || [];
Webflow.push(function () {
  const link = document.getElementById('season-game');
  if (!link) return;
  // Set the link right away from the month (Swedish time, same table as the server),
  // so it works even before getSeason answers. The server answer then wins (SEASON_OVERRIDE).
  const SEASON_BY_MONTH = ['winter','winter','spring','spring','spring','summer','summer','summer','autumn','autumn','autumn','winter'];
  const month = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Stockholm', month: 'numeric' }).format(new Date()));
  link.setAttribute('href', `/${SEASON_BY_MONTH[month - 1]}-start`);
  getSeasonFn()
    .then((r) => link.setAttribute('href', `/${r.data.season}-start`))
    .catch((e) => console.error('getSeason failed:', e.message));
});

const TIMEPENALTY_DELAY_MS = 800;
const ratingCache = {};
const ratingTokens = new Map();
let timePenaltyTimer = null;
let lottiePromise = null;

function getLottieLib() {
  const wf = window.Webflow?.require?.("lottie")?.lottie;
  if (wf) return Promise.resolve(wf);
  if (!lottiePromise) {
    lottiePromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/bodymovin/5.12.2/lottie.min.js";
      s.onload = () => resolve(window.lottie);
      s.onerror = () => reject(new Error("lottie-web failed to load"));
      document.head.appendChild(s);
    });
  }
  return lottiePromise;
}

function getRatingData(n) {
  if (!ratingCache[n]) {
    ratingCache[n] = fetch(RATING_URLS[n]).then((r) => r.json());
  }
  return ratingCache[n];
}

const ratingState = { diff: 0, timePenalty: 0 };   // what should be shown (final state)
const RATING_SELECTORS = { diff: ".game-rating-diff", timePenalty: ".game-rating-timepenalty" };

// stop Webflow from (re)initialising this element on its own
function neutralize(el) {
  ["data-animation-type", "data-src", "data-loading", "data-autoplay"]
    .forEach((a) => el.removeAttribute(a));
}

// mode: "play" | "empty" | "final"
async function renderRating(el, n, mode) {
  const token = (ratingTokens.get(el) || 0) + 1;
  ratingTokens.set(el, token);

  neutralize(el);
  el.replaceChildren();

  const lottie = await getLottieLib();
  const data = await getRatingData(RATING_URLS[n] ? n : 1);
  if (!el.isConnected || ratingTokens.get(el) !== token) return;

  neutralize(el);
  lottie.getRegisteredAnimations().forEach((a) => {
    if (a.wrapper === el) a.destroy();
  });
  el.innerHTML = "";

  const hasRating = !!RATING_URLS[n];
  const anim = lottie.loadAnimation({
    container: el,
    renderer: "svg",
    loop: false,
    autoplay: mode === "play" && hasRating,
    animationData: structuredClone(data),
  });
  if (mode === "empty" || !hasRating) anim.goToAndStop(0, true);
  else if (mode === "final") anim.goToAndStop(anim.totalFrames - 1, true);
}

// real elements only
function playRating(key, n, mode = "play") {
  const el = document.querySelector(RATING_SELECTORS[key]);
  if (el) renderRating(el, n, mode);
  else console.warn("no rating element for", key);
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

// Loading lottie
function setGameInfoLoading(on) {
const el = document.querySelector(".loading-gi");
if (el) el.style.display = on ? "flex" : "none";
}

window.resetGameInfoPanel = function () {
  setText("questions-qty", "-");
  setText("time-limit", "-");
  setGameInfoLoading(false);
  ratingState.diff = 0;
  ratingState.timePenalty = 0;
  playRating("diff", 0, "empty");
  playRating("timePenalty", 0, "empty");
};

window.applyGameConfig = async function (topic, level) {
  await loadGames();
  const cfg = GAME_CONFIG[`${topic}-l${level}`] || {};
  setText("questions-qty", cfg.questions ?? "-");
  // timeLimit is seconds (e.g. 120 -> "2:00 min"); null = no limit
  const tl = cfg.timeLimit;
  setText("time-limit", typeof tl === "number" && tl > 0
    ? `${Math.floor(tl / 60)}:${String(tl % 60).padStart(2, "0")} min`
    : (cfg.questions != null ? "None" : "-"));

  ratingState.diff = cfg.diff || 0;
  ratingState.timePenalty = cfg.penaltyStep  || 0;

  playRating("diff", ratingState.diff);
  clearTimeout(timePenaltyTimer);
  playRating("timePenalty", 0, "empty");   // empty boxes during the delay
  timePenaltyTimer = setTimeout(
    () => playRating("timePenalty", ratingState.timePenalty),
    TIMEPENALTY_DELAY_MS
  );
};



// ────────────────────────────────────── GAME RUNNING ──────────────────────────────────────
// 3. FETCH AND SEED QUESTIONS RANDOMLY
var Webflow = window.Webflow || [];
Webflow.push(async function() {
  if (currentSlug !== 'quiz-game' && currentSlug !== 'gma-game' && !isSeasonTopic(currentSlug.replace(/-game$/, ''))) return;
  const cards = document.querySelectorAll('.question-card');
  if (!cards || cards.length === 0) return;

  const ctx = getGameContext();
  if (!ctx) { window.location.replace('/'); return; }
  const { topic, level } = ctx;

  try {
        const gameKey = `${topic}-${level}`;
    let sessionId = (sessionStorage.getItem('activeSessionGame') === gameKey)
      ? sessionStorage.getItem('activeSessionId')
      : null;
    let serverQuestions = null;

    if (sessionId) {
      // Start button already created the session, reuse its question set
      try { serverQuestions = JSON.parse(sessionStorage.getItem('activeQuestions') || 'null'); } catch (e) {}
    } else {
      // Player arrived without the start button (typed URL etc.): start a session now
      try {
        const startResp = await startGameFn({ topic, level });
        sessionId = startResp?.data?.sessionId || null;
        serverQuestions = startResp?.data?.questions || null;
        if (sessionId) {
          sessionStorage.setItem('activeSessionId', sessionId);
          sessionStorage.setItem('activeSessionGame', gameKey);
          sessionStorage.setItem('activeQuestions', JSON.stringify(serverQuestions || []));
          sessionStorage.setItem('activeTimeLimit', String(startResp?.data?.timeLimit || 0));
        }
      } catch (err) {
        console.warn('Failed to start game session:', err);
      }
    }
    if (sessionId) window.currentSession = sessionId;

    let shuffledDocs; // plain objects: { id, text, alternatives, ... }
    if (Array.isArray(serverQuestions) && serverQuestions.length > 0) {
      shuffledDocs = serverQuestions.slice(0, cards.length);   // server's set, in server's order
    } else {
      // Game without a server-picked set (e.g. GMA): old behaviour
      const q = query(
        collection(db, "questions"),
        where("topic", "==", topic),
        where("level", "==", level)
      );
      const snapshot = await getDocs(q);
      shuffledDocs = snapshot.docs
        .sort(() => 0.5 - Math.random())
        .slice(0, cards.length)
        .map((d) => ({ id: d.id, ...d.data() }));
    }

    // FIX 1: If nothing was found, dispatch event so overlay unlocks cleanly
    if (shuffledDocs.length === 0) {
      console.warn(`No questions found for topic: ${topic}, level: ${level}`);
      document.dispatchEvent(new CustomEvent('questionsLoaded'));
      return;
    }

    // FIX 2: Loop through ALL DOM cards to either populate or hide excess ones
    cards.forEach((card, index) => {
      const docSnap = shuffledDocs[index];

      // If Firestore returned fewer questions than DOM cards, hide the extra cards
      if (!docSnap) {
        card.style.display = 'none';
        return;
      }

      card.style.display = ''; // Ensure card is visible wrapper
      const data = docSnap;
      const titleEl = card.querySelector('.q-title');
      if (titleEl) titleEl.textContent = `Question ${index + 1}`;
      card.setAttribute('data-question-id', docSnap.id);
      
      // Elite questions. Attach the icon to question
      const eliteEl = card.querySelector('.q-elite');
      if (eliteEl) eliteEl.style.display = data.tag === 'elite' ? '' : 'none';

      const textEl = card.querySelector('.q-text');
      if (textEl && data.text) textEl.textContent = data.text;
      for (let i = 1; i <= 4; i++) {
        const row = card.querySelector(`[data-choice="${i}"]`);
        
        if (row) {
          const altTextEl = row.querySelector('.qalt-text');
          const rawAlt = data.alternatives ? data.alternatives[i] : null;
          const altText = typeof rawAlt === 'string' ? rawAlt.trim() : '';
          const isValidAlt = altText !== '' && altText !== '...';

          if (isValidAlt) {
            if (altTextEl) altTextEl.textContent = altText;
            row.style.display = ''; 
          } else {
            if (altTextEl) altTextEl.textContent = ''; 
            row.style.display = 'none'; 
          }
        }
      }
    });

     // 1. Reveal populated cards in DOM
    cards.forEach((card, index) => {
      // Only animate cards that have actual data
      if (index < shuffledDocs.length) {
        card.style.transition = 'opacity 0.1s ease';
        card.style.opacity = '1';
      }
    });
    if (shuffledDocs.length > 0) {
      document.dispatchEvent(new CustomEvent('questionsLoaded'));
    }

   } catch (error) {
    console.error("Error fetching/seeding questions:", error);
    document.dispatchEvent(new CustomEvent('questionsLoaded'));
  }
});

// ──────────── COLLECT USER ANSWERS ────────────
window.collectUserAnswers = function collectUserAnswers() {
  const cards = document.querySelectorAll('.question-card');
  const answers = [];
  cards.forEach(card => {
    const qid = card.getAttribute('data-question-id');
    if (!qid) return;
    const activeCheckbox = card.querySelector('.checkbox.is-active');
    let choice = null;
    if (activeCheckbox) {
      const row = activeCheckbox.closest('[data-choice]');
      if (row) {
        const c = parseInt(row.getAttribute('data-choice'), 10);
        if (!isNaN(c)) choice = c;
      }
    }
    answers.push({ questionId: qid, choice: choice });
  });
  return answers;
};

// ────────────── FINISH BUTTON INTERCEPTOR & CALCULATOR ──────────────────────────
document.addEventListener('click', async function(e) {
  const finishBtn = e.target.closest('.finish-btn');
  if (!finishBtn) return;
  e.preventDefault();

  const ctx = getGameContext();
  if (!ctx) { window.location.replace('/'); return; }
  const { topic, level } = ctx;

  const textEl = finishBtn.querySelector('.finish-btn-text1') || finishBtn.querySelector('div') || finishBtn;
  const originalStyles = {
    width: finishBtn.style.width,
    boxSizing: finishBtn.style.boxSizing,
    justifyContent: finishBtn.style.justifyContent,
    textDisplay: textEl.style.display,
    textPosition: textEl.style.position,
    textWidth: textEl.style.width,
    textAlign: textEl.style.textAlign,
  };
  finishBtn.style.boxSizing = 'border-box';
  finishBtn.style.width = `${finishBtn.offsetWidth}px`; // offsetWidth ignores the press-scale (1.17 on touch); getBoundingClientRect would lock in the scaled width
  finishBtn.style.justifyContent = 'center';
  if (textEl !== finishBtn) {
    textEl.style.display = 'inline-block';
    textEl.style.position = 'relative';
    textEl.style.width = 'auto';
  }
  textEl.textContent = 'Calculating';
  const dotsEl = document.createElement('span');
  dotsEl.setAttribute('aria-hidden', 'true');
  dotsEl.style.position = 'absolute';
  dotsEl.style.left = '100%';
  dotsEl.style.top = '0';
  dotsEl.textContent = '';
  textEl.appendChild(dotsEl);

  const restoreButtonStyles = () => {
    textEl.textContent = 'Finish!';
    finishBtn.style.width = originalStyles.width;
    finishBtn.style.boxSizing = originalStyles.boxSizing;
    finishBtn.style.justifyContent = originalStyles.justifyContent;
    textEl.style.display = originalStyles.textDisplay;
    textEl.style.position = originalStyles.textPosition;
    textEl.style.width = originalStyles.textWidth;
    textEl.style.textAlign = originalStyles.textAlign;
  };

  // 1. Update UI text to "Calculating..."
  let dotCount = 0;
  const calculatingTimer = setInterval(() => {
    dotCount = (dotCount + 1) % 4;
    dotsEl.textContent = '.'.repeat(dotCount);
  }, 400);
  finishBtn.style.pointerEvents = 'none';

  try {
    // 2. Gather user answers from page (with validation)
    const answers = (typeof window.collectUserAnswers === 'function') ? window.collectUserAnswers() : [];
    const sessionId = window.currentSession || sessionStorage.getItem('activeSessionId') || null;

    // Client-side validation before calling gradeGame
    if (!Array.isArray(answers) || answers.length === 0) {
      console.error('Cannot grade: answers missing or not an array', answers);
      alert('No answers found. Please answer at least one question before finishing.');
      clearInterval(calculatingTimer);
      restoreButtonStyles();
      finishBtn.style.pointerEvents = 'auto';
      return;
    }
    if (typeof sessionId !== 'string' || sessionId.trim() === '') {
      console.error('Cannot grade: sessionId missing', sessionId);
      alert('Session id missing — the game was not started properly. Please restart the game.');
      clearInterval(calculatingTimer);
      restoreButtonStyles();
      finishBtn.style.pointerEvents = 'auto';
      return;
    }

    // 3. Send topic, level, sessionId, answers, AND visual timer to gradeGame
    const response = await gradeGameFn({
      topic: topic,
      level: level,
      sessionId: sessionId,
      answers: answers,
      clientTimeSecs: window.FinalTimeSecs || 1 // 👈 Passed directly to server
    });
    clearInterval(calculatingTimer);

    // 4. Save response for the score card
    sessionStorage.setItem('lastGameResult', JSON.stringify(response.data));
    sessionStorage.setItem('scoreAuthorized', 'true');
        // Session is used up, don't let it be reused
    sessionStorage.removeItem('activeSessionId');
    sessionStorage.removeItem('activeQuestions');
    window.currentSession = null;

    // Time limit hit: let the "timeisup" animation play at least 2.1s (counted from time-up, not added on top)
    if (window.timeUpAt) {
      const waitMs = 2100 - (Date.now() - window.timeUpAt);
      if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
    }

    // 5. Exit page transition
    if (window.triggerPageExit) {
      window.triggerPageExit('/score', true);
    } else {
      setTimeout(() => { window.location.href = '/score'; }, 2000);
    }
  } catch (err) {
    clearInterval(calculatingTimer);
    console.error("Failed to grade game:", err);
    alert("Error calculating score. Please try again.");
    finishBtn.style.pointerEvents = 'auto';
    restoreButtonStyles();
    // let the player edit answers and retry
    document.body.classList.remove('game-finished');
    sessionStorage.removeItem('gameFinished');
  }
});

// ──────────── SCORE PAGE: DISPLAY RESULTS + LEVEL UP ────────────

// Scorecard topic icons (score page + /scorecard landing page).
// Key = topic as stored in the result (lowercase). Paste the Webflow CDN URL for each.
// A topic missing here (or left empty) falls back to "default".
const SCORECARD_TOPIC_ICONS = {
  default: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c9f34122eecf3060d6149_default-topic2.svg',
  science: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bb1ad8ee8096ae83c30_science.svg',
  history: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bb335603f05ed4debed_f3417ad781f8c5a291ab97aeffad2483_history.svg',
  movies: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bb34da00a44b47d9ebc_bc2246bf429caaec228c21c07c9882f1_movies.svg',
  puzzle: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bae90ac3e7836540833_55055892fcacd963aee6a744cb015d7e_puzzle.svg',
  spring: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bb093c7aac00319fb43_42dd46f3dfb8df50f1275b71e65f71d5_spring.svg',
  summer: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bac9febe63301a358c3_d996a0530ad83662529cb6e3b6d846b4_summer.svg',
  autumn: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bb2e4a46792798ac80c_dc4295510b2d1b05e0d48b3c3142c763_autumn.svg',
  winter: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bb19ab7e8ea6729da76_winter.svg',
  geoandtravel: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bb25dec1073d6d918af_b2e4720b5cc90a5558e4ecadb38e7e2a_geo%26travel.svg',
  music: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bb44bbd03a0fc878ee3_7dd5ceb9baafc83ae2fbf9dfc427cefb_music.svg',
  animals: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bb050339443cf8c4d9d_933056ce04d17a7a92dd2ce7393727c4_animals.svg',
  pattern: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bae581e4b854276be7d_8c7a875ef8c090734a7ee3351ccf512c_pattern.svg',
  maze: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bae581e4b854276be7d_8c7a875ef8c090734a7ee3351ccf512c_pattern.svg',
  food: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bb3f2d53263f7a4ea9c_62f8e219b5445187ea836cc1ba6fcf97_food.svg',
  biology: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bb25e3203951af5cceb_biology.svg',
  math: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bb3746b52a7e786f1a0_fee5d11b114bb095e07a1c82060ad35a_math.svg',
  sports: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bae7b298c4912e81d34_a8c1064c2f5f7b772a1070eb67bffacc_sports.svg',
  cars: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bb2919a335fbf434044_cca413852e61d79ba970dddd332a328a_cars.svg',
  litterature: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c8bb4919a335fbf4340a0_700adba72c60807fcc951245c265568b_literature.svg',
  gma: 'https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6b1c9b09952e90c049d692bc_7851ec261c6fe25f01aabc26dea3da6b_GMA.svg',
};

window.getScorecardIcon = (topic) =>
  SCORECARD_TOPIC_ICONS[String(topic || '').toLowerCase()] || SCORECARD_TOPIC_ICONS.default;

// Game name, as on the score page and the scorecard: "Science Tier 1", "Season Winter", "GMA"
function getGameLabel(topic, tier) {
  if (!topic) return '';
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  if (topic === 'gma') return 'GMA';                                  // GMA: no tiers
  if (isSeasonTopic(topic)) return `Season ${cap(topic)}`;            // season specials: no tiers
  return cap(topic) + (tier ? ` Tier ${tier}` : '');
}

// Share links go through Firebase Hosting on this host: /c/{id} (link with the card's own preview)
// and /card/{id}.jpg (the server-made card image). See sharePage / cardImage in the functions.
const SHARE_HOST = 'https://quizgamer-web-app.web.app';

// Load every image of the card now, full size. The card is often off-screen or below the fold, where
// Webflow's lazy images never start loading. Gives up waiting on a single image after 6 s.
async function loadCardImages(card) {
  const imgs = [...card.querySelectorAll('img')];
  imgs.forEach((img) => {
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
    img.loading = 'eager';
  });
  await document.fonts.ready;
  await Promise.all(imgs.map((img) => (img.complete && img.naturalWidth) ? null : Promise.race([
    new Promise((r) => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); }),
    new Promise((r) => setTimeout(r, 6000)),
  ])));
}

// ───────────── SCORECARD: fill the card from the server's share record ─────────────
// shares/{id} is written only by gradeGame from verified values, and anyone may read it (get only).
// Used on the score page (the card behind the share image) and on /scorecard?id=… (the shared link).
// Every value comes from that record, so nobody can make a card with a score they didn't get.
const SCORECARD_DEFAULT_AVATAR = "https://cdn.prod.website-files.com/693d8d6b18be20357a9cf397/6a43d799e6705e122388ffdc_ppic0.svg";

function setCardImg(id, url) {
  const el = document.getElementById(id);
  const img = el && (el.tagName === 'IMG' ? el : el.querySelector('img'));
  if (!img || !url) return;
  img.removeAttribute('srcset');   // Webflow's responsive sizes would load the placeholder instead
  img.removeAttribute('sizes');
  img.loading = 'eager';           // the card sits off-screen: lazy images would never load for the image export
  img.src = url;
}

async function fillScorecard(shareId) {
  if (!shareId || !document.getElementById('scorecard-score')) return null;   // no card on this page
  let s;
  try {
    const snap = await getDoc(doc(db, 'shares', shareId));
    if (!snap.exists()) { console.warn('scorecard: share record not found', shareId); return null; }
    s = snap.data();
  } catch (err) {
    console.error('scorecard: could not read share record', err);
    return null;
  }
  const put = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  const num = (n) => (typeof n === 'number' ? fmtNum(n) : '–');
  const d = s.createdAt?.toDate ? s.createdAt.toDate() : new Date();

  put('scorecard-date', `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  put('scorecard-name', s.username || 'Player');
  put('scorecard-game', `Game: ${getGameLabel(s.topic, s.tier)}`);
  put('scorecard-time', `Time: ${s.timeStr || '–'}`);
  put('scorecard-result', `Result: ${s.correctCount}/${s.totalQuestions}`);
  put('scorecard-attempt', `Attempts: ${num(s.attemptCount)}`);
  put('scorecard-score', `Final score: ${num(s.finalScore)}`);
  put('scorecard-unlim', `Unlimited score: ${num(s.unlimitedScore)}`);
  put('scorecard-hs', `Highscore: ${num(s.highscore)}${s.newPB ? ' (new!)' : ''}`);
  put('scorecard-lb', `Leaderboard position: ${s.leaderboardPosition ? '#' + fmtNum(s.leaderboardPosition) : '–'}`);
  setCardImg('scorecard-icon', getScorecardIcon(s.topic));
  setCardImg('scorecard-avatar', s.profilePicUrl || SCORECARD_DEFAULT_AVATAR);

  window.currentShare = { id: shareId, ...s };   // for the share buttons (link, text)
  document.dispatchEvent(new CustomEvent('scorecardReady', { detail: window.currentShare }));
  return s;
}

// /scorecard?id=… landing page: fill the card, and shrink it to fit narrow screens (the card is a fixed 540px)
if (currentSlug === 'scorecard') {
  const params = new URLSearchParams(location.search);
  const shareId = params.get('id');
  // ?render=1 = the server's headless browser making the card image (cardImage function):
  // only the card on an empty page, so nothing else (fades, fixed buttons) ends up in the picture.
  const renderMode = params.get('render') === '1';
  fillScorecard(shareId).then(async (s) => {
    if (!s) { document.body.classList.add('scorecard-missing'); return; }   // bad or old link: style this in Webflow if wanted
    const card = document.querySelector('.scorecard');
    if (!card) return;
    if (renderMode) {
      document.body.appendChild(card);
      document.body.classList.add('card-render');
      card.style.zoom = '1';
    }
    await loadCardImages(card);
    if (renderMode) await new Promise((r) => setTimeout(r, 300)); // let the last paint settle
    document.body.dataset.cardReady = '1';   // the server waits for this before taking the picture
  });
  const fitCard = () => {
    const card = document.querySelector('.scorecard');
    if (card && !renderMode) card.style.zoom = Math.min(1, (window.innerWidth - 32) / 540);
  };
  fitCard();
  window.addEventListener('resize', fitCard);
}

// ───────────── SHARE SCORECARD (score page) ─────────────
// .share-score-btn opens .share-sheet (on phones also the device's own share sheet at once): the card image (.share-preview), "More options" (.share-native, the device's
// own share sheet, shown only where the browser has one), the link (.share-copy) + .share-copy-btn,
// and .share-download. Closes with .exit-cross, Esc or a click outside .share-column.
// The image is made in the background as soon as the card is filled, so it's ready when the button is pressed
// (the device's share sheet only opens straight from a tap, so nothing may be slow at that moment).
if (currentSlug === 'score') {
  const SHARE_TEXT = 'Can you beat my score? 🏆';
  let shareFile = null;      // the JPG, for the device's share sheet and Download
  let shareImgUrl = null;    // the same JPG as a local URL, for the preview and Download
  let shareImgPromise = null;

  // The link goes through the share host, so link previews show this card (falls back to the site)
  const shareUrl = () => window.currentShare
    ? `${SHARE_HOST}/c/${window.currentShare.id}`
    : location.origin;

  // Card → JPG at 2x (540×675 → 1080×1350). The card sits off-screen on this page: the style overrides
  // put the copy at 0,0 so the export isn't blank.
  async function makeShareImage() {
    const card = document.querySelector('.scorecard');
    if (!card) return null;
    await loadCardImages(card); // off-screen: lazy images would never load (logo, heading missing)
    const { domToJpeg } = await import('https://cdn.jsdelivr.net/npm/modern-screenshot@4/+esm');
    const dataUrl = await domToJpeg(card, {
      scale: 2, quality: 0.92, backgroundColor: '#000000', width: 540, height: 675,
      style: { position: 'relative', left: '0', top: '0', right: 'auto', bottom: 'auto',
               margin: '0', transform: 'none', translate: 'none', opacity: '1', zoom: '1' },
    });
    return setShareImage(await (await fetch(dataUrl)).blob());
  }

  function setShareImage(blob) {
    shareFile = new File([blob], `quizgamer-score-${window.currentShare?.id || 'card'}.jpg`, { type: 'image/jpeg' });
    if (shareImgUrl) URL.revokeObjectURL(shareImgUrl);
    shareImgUrl = URL.createObjectURL(blob);
    return shareFile;
  }

  // The real card image, made by the server (the same picture the link preview shows). The first request
  // for a card makes it (a few seconds), so it's fetched as soon as the score page has the card.
  async function fetchServerImage() {
    const id = window.currentShare?.id;
    if (!id) throw new Error('no share id');
    const res = await fetch(`${SHARE_HOST}/card/${id}.jpg`);
    if (!res.ok) throw new Error(`server image ${res.status}`);
    const blob = await res.blob();
    if (!blob.type.startsWith('image/')) throw new Error('server image: not an image');
    return setShareImage(blob);
  }
  // Start (or restart after a failure) the image export. Every user of the image goes through this.
  function ensureShareImage() {
    if (shareFile) return Promise.resolve(shareFile);
    if (!shareImgPromise) {
      // Server image first; if the server can't be reached, make it here in the browser
      shareImgPromise = fetchServerImage().catch((err) => {
        console.warn('server card image unavailable, making it in the browser:', err.message);
        return makeShareImage();
      }).catch((err) => {
        console.error('scorecard image failed:', err);
        shareImgPromise = null; // let the next try start over
        return null;
      });
    }
    return shareImgPromise;
  }
  document.addEventListener('scorecardReady', () => { ensureShareImage(); });

  const sheet = () => document.querySelector('.share-sheet');
  const isSheetOpen = () => { const s = sheet(); return !!s && getComputedStyle(s).display !== 'none'; };

  function setPreview() {
    const prev = document.querySelector('.share-preview');
    const img = prev && (prev.tagName === 'IMG' ? prev : prev.querySelector('img'));
    if (!img || !shareImgUrl) return;
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
    img.loading = 'eager';
    img.src = shareImgUrl;
  }

  async function openShareSheet() {
    const s = sheet();
    if (!s) return;
    document.querySelectorAll('.share-copy').forEach((el) => { el.textContent = shareUrl(); });
    // "Share…" only where the browser has a share sheet (phones, Chrome/Edge on Windows, Safari on Mac)
    document.querySelectorAll('.share-native').forEach((el) => { el.style.display = navigator.share ? '' : 'none'; });
    s.style.transition = `opacity ${FADE_MS}ms ease`;
    s.style.opacity = '0';
    s.style.display = 'flex';
    requestAnimationFrame(() => requestAnimationFrame(() => { s.style.opacity = '1'; }));
    s.classList.add('is-open');                       // for your own CSS (slide-in etc.)
    if (!shareFile) await ensureShareImage();   // still being made (or failed earlier): show it when done
    setPreview();
  }

  function closeShareSheet() {
    const s = sheet();
    if (!s || !isSheetOpen()) return;
    s.classList.remove('is-open');
    document.querySelectorAll('.share-preview.is-clicked').forEach((p) => p.classList.remove('is-clicked'));
    s.style.opacity = '0';
    setTimeout(() => { if (!s.classList.contains('is-open')) s.style.display = 'none'; }, FADE_MS);
  }

  async function shareNative() {
    // Image still being made: wait a moment for it (the tap stays valid for a few seconds)
    if (!shareFile) {
      await Promise.race([ensureShareImage(), new Promise((r) => setTimeout(r, 2500))]);
    }
    let data;
    if (shareFile && navigator.canShare?.({ files: [shareFile] })) {
      // Image share: the link goes in the caption. No separate url field, or Android treats the
      // whole thing as a text share ("Sharing text") and some apps drop the image.
      data = { files: [shareFile], title: 'Share scorecard', text: `${SHARE_TEXT} ${shareUrl()}` };
    } else {
      data = { title: 'Share scorecard', text: SHARE_TEXT, url: shareUrl() };   // no image possible: link only
    }
    try { await navigator.share(data); }
    catch (err) { if (err.name !== 'AbortError') console.error('share failed:', err); }   // Abort = closed the sheet
  }

  function writeClipboard(text) {
    const fallback = () => {   // older browsers: copy through a hidden text field
      const ta = Object.assign(document.createElement('textarea'), { value: text });
      ta.style.cssText = 'position:fixed;opacity:0;';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    };
    try { return navigator.clipboard.writeText(text).catch(fallback); }
    catch (e) { fallback(); return Promise.resolve(); }
  }

  async function copyLink(btn) {
    await writeClipboard(shareUrl());
    // Feedback: "Copied!" for 1.5 s (only if the button holds plain text), plus .is-copied for your CSS
    if (!btn.children.length) {
      btn.dataset.label ??= btn.textContent;
      btn.textContent = 'Copied!';
    }
    btn.classList.add('is-copied');
    clearTimeout(btn._copyT);
    btn._copyT = setTimeout(() => {
      btn.classList.remove('is-copied');
      if (btn.dataset.label) btn.textContent = btn.dataset.label;
    }, 1500);
  }

  async function downloadImage() {
    await ensureShareImage();
    if (!shareImgUrl) { console.warn('download: no scorecard image (see "scorecard image failed" above)'); return; }
    // Not added to the page: the global link handler would treat its click as a page change
    const a = document.createElement('a');
    a.href = shareImgUrl;
    a.download = shareFile.name;
    a.click();
  }

  // App buttons (.share-icon, picked by id). Web links can only send text + the link, never the image;
  // where an app has no "prefilled" web address, the link is copied first so the player can paste it.
  function openUrl(url) {
    if (/^https?:/.test(url)) {
      // Copy the share link first (while the click still counts), so a blocked tab never leaves
      // the player empty-handed: they can always paste it themselves.
      writeClipboard(shareUrl());
      const blocked = () => {
        console.warn('share: new tab was blocked', url);
        showShareToast('Nothing opened? A blocker may have stopped it. Link copied — paste it in the app');
      };
      // A tab that really opens takes the focus: this page blurs / gets hidden. If that hasn't
      // happened after 1.5 s, it was blocked: by the pop-up blocker, or an ad blocker that closed
      // the tab at once. (w.closed can't tell: sites like Instagram cut the link to their opener.)
      let left = false;
      const onLeave = () => { left = true; };
      window.addEventListener('blur', onLeave, { once: true });
      document.addEventListener('visibilitychange', onLeave, { once: true });
      const w = window.open(url, '_blank');
      if (w) { try { w.opener = null; } catch (_) {} }
      setTimeout(() => {
        window.removeEventListener('blur', onLeave);
        document.removeEventListener('visibilitychange', onLeave);
        if (!w || !left) blocked();
      }, 1500);
      return;
    }
    const a = document.createElement('a');   // mailto:/sms:/app links, not added to the page (global link handler)
    a.href = url;
    a.click();
  }

  function shareToApp(rawId) {
    const id = rawId.toLowerCase();   // Webflow ids are case-sensitive; "share-WhatsApp" still works
    const url = shareUrl();
    const imgUrl = window.currentShare ? `${SHARE_HOST}/card/${window.currentShare.id}.jpg` : '';
    const text = `${SHARE_TEXT} ${url}`;
    const enc = encodeURIComponent;
    const touch = isTouchDevice();
    const copyThenOpen = (site) => { writeClipboard(url); showShareToast('Link copied — paste it'); openUrl(site); };
    switch (id) {
      case 'share-email':
        return openUrl(`mailto:?subject=${enc('My Quiz Gamer score')}&body=${enc(text)}`);
      case 'share-gmsg':   // phone: its own SMS/Messages app, prefilled. Desktop: Google Messages web has no prefill
        return touch ? openUrl(`sms:?&body=${enc(text)}`) : copyThenOpen('https://messages.google.com/web/conversations/new');
      case 'share-instagram':   // Instagram has no web share address. Phone: the device sheet, with the image
        if (touch && navigator.share) return shareNative();
        return copyThenOpen('https://www.instagram.com/direct/inbox/');
      case 'share-messenger':   // desktop prefill needs a registered Facebook app id, so copy + open
        return touch ? openUrl(`fb-messenger://share/?link=${enc(url)}`) : copyThenOpen('https://www.messenger.com/');
      case 'share-whatsapp':
        return openUrl(`https://wa.me/?text=${enc(text)}`);
      case 'share-facebook':
        return openUrl(`https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`);
      case 'share-x':
        return openUrl(`https://x.com/intent/post?text=${enc(SHARE_TEXT)}&url=${enc(url)}`);
      case 'share-reddit':
        return openUrl(`https://www.reddit.com/submit?url=${enc(url)}&title=${enc(SHARE_TEXT)}`);
      case 'share-linkedin':   // LinkedIn only takes the link; the post shows the card through the link preview
        return openUrl(`https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}`);
      case 'share-pinterest':   // Pinterest pins an image: the server-made card, with the link attached
        return openUrl(`https://www.pinterest.com/pin/create/button/?url=${enc(url)}&media=${enc(imgUrl)}&description=${enc(SHARE_TEXT)}`);
      default:
        console.warn('share: no app for button id', rawId);
    }
  }

  // Short notice at the bottom of the screen (e.g. "Link copied — paste it"). Uses .share-toast if you
  // build one in Webflow (the code only sets its text and fades it); otherwise it makes a plain one.
  function showShareToast(msg) {
    let t = document.querySelector('.share-toast');
    if (!t) {
      t = document.createElement('div');
      t.className = 'share-toast';
      t.style.cssText = 'position:fixed;left:50%;bottom:2rem;transform:translateX(-50%);z-index:2147483000;' +
        'padding:0.6rem 1rem;background:rgba(0,0,0,0.85);color:#fff;border:1px solid rgba(255,255,255,0.3);' +
        'font-size:0.9rem;pointer-events:none;opacity:0;transition:opacity 200ms ease;';
      document.body.appendChild(t);
    }
    // Your Webflow .share-toast: start it at Display None. It's shown as flex, faded in,
    // then faded out and set back to none, so it takes no space while hidden.
    clearTimeout(t._hideT); clearTimeout(t._goneT);
    t.textContent = msg;
    if (!t.style.transition) t.style.transition = 'opacity 200ms ease';
    if (getComputedStyle(t).display === 'none') t.style.opacity = '0';
    t.style.display = 'flex';
    requestAnimationFrame(() => requestAnimationFrame(() => { t.style.opacity = '1'; }));
    t._hideT = setTimeout(() => {
      t.style.opacity = '0';
      t._goneT = setTimeout(() => { t.style.display = 'none'; }, 220);
    }, 3500);
  }

  // Phones/tablets: the main button also opens the device's share sheet right away (it can only open
  // straight from a tap). Desktop: only our sheet; its .share-native button opens the system panel if wanted.
  const isTouchDevice = () => window.matchMedia('(pointer: coarse)').matches;

  document.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('.share-score-btn')) {
      e.preventDefault();
      if (navigator.share && isTouchDevice()) shareNative();   // first, while the tap still counts
      openShareSheet();
      return;
    }
    const s = sheet();
    if (!s || !isSheetOpen()) return;
    // Enlarged preview = the top layer: a click anywhere outside it only shrinks it back
    // (the sheet stays open, and that click does nothing else, e.g. no app button fires)
    const bigPrev = document.querySelector('.share-preview.is-clicked');
    if (bigPrev && !bigPrev.contains(t)) { e.preventDefault(); bigPrev.classList.remove('is-clicked'); return; }
    if (!s.contains(t) || !t.closest('.share-column')) { closeShareSheet(); return; }   // click outside the content
    if (t.closest('.exit-cross')) { e.preventDefault(); closeShareSheet(); return; }
    if (t.closest('.share-native')) { e.preventDefault(); shareNative(); return; }
    const copyBtn = t.closest('.share-copy-btn');
    if (copyBtn) { e.preventDefault(); copyLink(copyBtn); return; }
    if (t.closest('.share-download')) { e.preventDefault(); downloadImage(); return; }
    const prev = t.closest('.share-preview');
    if (prev) { prev.classList.toggle('is-clicked'); return; }   // enlarge / shrink (CSS in global-styles)
    const app = t.closest('[id^="share-"]');
    if (app) { e.preventDefault(); shareToApp(app.id); return; }
  });
  // Esc closes the sheet first, before any other Esc handling on the page (window capture runs first)
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isSheetOpen()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    closeShareSheet();
  }, true);
}
// Move score-title animation helper
const setTitleStart = () => {
  const title = document.querySelector('.scorecard-label');
  if (!title) return;

 // Revisit: show the title at its final position instantly (no fly-in, no scale/fade transition)
  if (isScoreRevisit) {
    title.style.transition = 'none';
    title.style.opacity = '1';
    title.style.transform = 'translate(0px, 0px) scale(1)';
    return;
  }

  // Offset from the title's own position to the screen center
  const rect = title.getBoundingClientRect();
  const startX = window.innerWidth / 2 - (rect.left + rect.width / 2);
  const startY = window.innerHeight / 2 - (rect.top + rect.height / 2) - 120;

  // Only store the values, CSS does the actual animation
  title.style.setProperty('--title-x', startX + 'px');
  title.style.setProperty('--title-y', startY + 'px');
};
// END- Move score-title animation helper

var Webflow = window.Webflow || [];
let justTriggeredThisLoad = false;
let isScoreRevisit = false;

// Säker formatteringsfunktion om fmtNum saknas i globalt scope
const safeFmtNum = (val) => (typeof fmtNum === 'function' ? fmtNum(val) : val);

function showLevelUpPopup() {
  const remaining = parseInt(sessionStorage.getItem('pendingLevelUps') || '0', 10);
  if (remaining <= 0) return;

  const targetLevel = parseInt(sessionStorage.getItem('pendingLevelUpTarget') || '0', 10);
  const currentLevelShown = targetLevel - remaining + 1;
  const levelTextEl = document.getElementById('lvlup-text');

  if (levelTextEl) {
    levelTextEl.textContent = `Congratulations, you have reached level ${currentLevelShown}!`;
  }

// 1. Återställ båda elementen innan start
  const linesEl = document.querySelector('.lines-radiate');
  if (linesEl) {
    linesEl.classList.remove('animate-radiate');
    linesEl.style.opacity = '0';
  }

  const flashEl = document.querySelector('.level-up .flash');
  if (flashEl) {
    flashEl.classList.remove('animate-screen-flash');
    flashEl.style.opacity = '0';
  }

  // 2. Göm sprinkles direkt innan animationen börjar
  const sprinklesEl = document.querySelector('.square-sprinkles.lvlup');
  if (sprinklesEl) {
    sprinklesEl.style.display = 'none';
  }
    // Trigga Webflow Interaction
  const wfIx = Webflow.require("ix3") || Webflow.require("ix2");
  if (wfIx) wfIx.emit("lvlup");

  // 🔊 SPELA LEVEL UP SFX HÄR (eller inuti setTimeout nedanför)
  playSFX('levelUp');

  // ⚡ TIMING 1: Skärm-flash (efter 100 ms)
  setTimeout(() => {
    if (flashEl) {
      flashEl.classList.add('animate-screen-flash');
    }
  }, 100);

  // 🎆 TIMING 2: Strålande linjer (efter 300 ms)
  setTimeout(() => {
    if (linesEl) {
      linesEl.classList.add('animate-radiate');
    }
  }, 300);

  // ✨ TIMING 3: Sprinkles & Lottie
  setTimeout(() => {
    if (sprinklesEl) {
      sprinklesEl.style.display = 'flex';

      const wfLottie = Webflow.require('lottie');
      if (wfLottie) {
        const anims = wfLottie.getAnim ? wfLottie.getAnim(sprinklesEl) : null;
        if (anims && anims.length > 0) {
          anims[0].goToAndPlay(0, true);
        } else if (typeof wfLottie.init === 'function') {
          wfLottie.init();
        }
      }
    }
  }, 600);
}

// Just a screen flash + the flash sound (used with the New Highscore popup).
// Reuses the score page's own .flash (fixed, full screen); the CSS class .hs-flash blinks it once.
function flashScreenOnly() {
  const flash = document.querySelector('.wrapper-score .flash');
  if (!flash) return;
  flash.classList.remove('hs-flash');
  void flash.offsetWidth;               // restart the animation if it ran before
  flash.classList.add('hs-flash');
  playSFX('scoreFlash');
  setTimeout(() => flash.classList.remove('hs-flash'), 400);
}

function tryShowLevelUpPopup(attempts = 0, maxAttempts = 8) {
  showLevelUpPopup();
  setTimeout(() => {
    const levelUpEl = document.querySelector('.level-up');
    const isOpen = levelUpEl && window.getComputedStyle(levelUpEl).display !== 'none';
    const stillPending = parseInt(sessionStorage.getItem('pendingLevelUps') || '0', 10) > 0;
    if (isOpen || !stillPending || attempts >= maxAttempts) return;
    tryShowLevelUpPopup(attempts + 1, maxAttempts);
  }, 500);
}

// Exponera för test i DevTools-konsolen
window.showLevelUpPopup = showLevelUpPopup;
window.tryShowLevelUpPopup = tryShowLevelUpPopup;

// ────────────────── READ AND SHOW GAME RESULT ──────────────────────
Webflow.push(function() {
  // Fresh result from a just-finished game, or a saved copy when coming back from the review page
  const isFreshResult = !!sessionStorage.getItem('lastGameResult');
      // Revisit = back from the review page (link flag or browser back/forward), never for a fresh result
  const navType = performance.getEntriesByType('navigation')[0]?.type;
  isScoreRevisit = !isFreshResult &&
    (sessionStorage.getItem('scoreRevisit') === 'true' || navType === 'back_forward');
  sessionStorage.removeItem('scoreRevisit');
    // New game result: the review of this game has not been paid for yet
  if (isFreshResult) sessionStorage.removeItem('reviewPaid');

  const resultDataRaw = sessionStorage.getItem('lastGameResult')
                     || sessionStorage.getItem('lastGameResultView');
  if (!resultDataRaw) return;

  let data;
  try {
    data = JSON.parse(resultDataRaw);
  } catch (err) {
    console.error("Couldn't interpret the game result:", err);
    return;
  }

  const setText = (id, value) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = typeof value === 'number' ? safeFmtNum(value) : value;
  };

  setText('list-game', getGameLabel(data.topic, data.tier));
  // Scorecard (share image): filled from the server's share record, never from this page's data
  if (data.shareId) fillScorecard(data.shareId);
  setText('list-result', `${data.correctCount}/${data.totalQuestions}`);
  setText('list-elites', Number.isInteger(data.eliteCorrectCount) && Number.isInteger(data.eliteTotalCount)
    ? `${data.eliteCorrectCount}/${data.eliteTotalCount}`
    : '–');
  setText('list-time', data.timeStr);
  setText('list-tier-bonus', `Tier bonus: ${Number(data.tierMultiplier).toFixed(1)}x`);
  setText('list-attempts', data.attemptCount);   // total, this game included ("Attempts: 4" = 4th try)
  setText('list-lb-position', data.leaderboardPosition ? `#${data.leaderboardPosition}` : '–');
  // New personal best for this game: "(new!)" + yellow highscore row, and (fresh result only) the popup.
  // Older server responses have no newPB; a position is only sent on a new best, so use that instead.
  // The leaderboard row's label is static in Webflow (only #list-lb-position is filled in).
  const isNewPB = data.newPB ?? !!data.leaderboardPosition;
  const showHighscore = isNewPB && isFreshResult && typeof window.showGlobalInfo === 'function'; // popup: see bottom
  // yellow row: right away when revisiting, otherwise in the middle of the highscore flash (see bottom)
  const hsRow = document.getElementById('list-highscore')?.closest('.sub-result-1');
  hsRow?.classList.toggle('yellow', isNewPB && !showHighscore);
  // Best score for this game (new or old). Older server responses lack it: a new PB is this score, else unknown.
  const highscore = data.highscore ?? (isNewPB ? data.finalScore : null);
  setText('list-highscore', highscore != null
    ? `${safeFmtNum(highscore)} ${isNewPB ? '(new!)' : '(unchanged)'}`
    : '–');
  setText('list-score', data.finalScore);
  setText('list-unlimited-score', data.unlimitedScore);

  if (isFreshResult && data.topic && data.tier && !data.leaderboardPosition) {
    const boardId = `score-${String(data.topic).toLowerCase()}-l${data.tier}`;
    getLeaderboardsFn({ boardId }).then((res) => {
      const currentRank = res.data.me?.rank;
      if (currentRank > 0) {
        data.leaderboardPosition = currentRank;
        setText('list-lb-position', `#${currentRank}`);
        sessionStorage.setItem('lastGameResultView', JSON.stringify(data));
      }
    }).catch((err) => {
      console.error('Failed to refresh score-page leaderboard position:', err.message);
    });
  }

  const barEl = document.querySelector('.level-bar');
  if (barEl) barEl.style.width = ((data.levelProgress || 0) * 100) + "%";

  // LEVEL-UP POPUP. ONLY FOR A FRESH RESULT, never when the saved copy is shown again
  const levelsGained = isFreshResult ? (data.levelsGained || 0) : 0;
  // Keep a copy so the score page can be shown again from the review page
  sessionStorage.setItem('lastGameResultView', resultDataRaw);
  sessionStorage.removeItem('lastGameResult');

  // POPUP ORDER: when the intro hides .init-lvlup -> New Highscore popup -> (closed + 0.6s) -> Level up.
  // pendingLevelUps is stored right away, so leaving the page early still shows the level up in the lobby.
  const triggerEl = document.querySelector('.sub-result-1.init-lvlup');
  const levelUpEl = document.querySelector('.level-up');

  if (levelsGained > 0) {
    sessionStorage.setItem('pendingLevelUps', levelsGained);
    sessionStorage.setItem('pendingLevelUpTarget', data.newLevel);
    justTriggeredThisLoad = true;
  }
  const doLevelUp = levelsGained > 0 && triggerEl && levelUpEl;

  // runs cb once the intro hides the trigger row (or right away if the row is missing).
  // The row must have been shown first: if it starts hidden, the intro's first style write
  // (still display:none) must not count as "hidden again".
  const whenIntroDone = (cb) => {
    if (!triggerEl) { console.warn('score: .sub-result-1.init-lvlup missing, popups start right away'); return cb(); }
    let done = false;
    let seenVisible = window.getComputedStyle(triggerEl).display !== 'none';
    const fire = () => { if (done) return; done = true; observer.disconnect(); cb(); };
    const observer = new MutationObserver(() => {
      const hidden = window.getComputedStyle(triggerEl).display === 'none';
      if (!hidden) seenVisible = true;
      else if (seenVisible) fire();
    });
    observer.observe(triggerEl, { attributes: true, attributeFilter: ['style', 'class'] });
    // safety net if the row is never hidden. Must stay well after the intro's TRIGGER (12.3s into the "score-page" timeline)
    setTimeout(fire, 15000);
  };
  // runs cb once the global info popup is fully closed
  const whenInfoClosed = (cb) => {
    const gi = window.getGlobalInfo ? window.getGlobalInfo('base') : document.querySelector('.global-info');
    if (!gi) return cb();
    const observer = new MutationObserver(() => {
      if (gi.style.display === 'none') { observer.disconnect(); cb(); }
    });
    observer.observe(gi, { attributes: true, attributeFilter: ['style'] });
  };

  const POPUP_DELAY_MS = 150; // pause after the intro's TRIGGER before the first popup
  if (showHighscore || doLevelUp) {
    whenIntroDone(() => setTimeout(() => {
      if (showHighscore) {
        flashScreenOnly();
        setTimeout(() => hsRow?.classList.add('yellow'), 250); // turns yellow mid-flash
        window.showGlobalInfo(window.INFO_MESSAGES.NEW_HIGHSCORE);
        if (doLevelUp) whenInfoClosed(() => setTimeout(tryShowLevelUpPopup, 650));
      } else {
        tryShowLevelUpPopup();
      }
    }, POPUP_DELAY_MS));
  }
});


window.Webflow = window.Webflow || [];
window.Webflow.push(setTitleStart);

// ────── TRIGGER SCORE PAGE wfIx (custom event "score-page") ──────
Webflow.push(function() {
  if (currentSlug !== 'score') return;
  const startIntro = () => {
    const wfIx = Webflow.require("ix3") || Webflow.require("ix2");
    if (wfIx) wfIx.emit("score-page");
    // Revisit: let the intro start, then jump the whole GSAP timeline to its end (same trick as SKIP INTRO LOBBY)
    if (isScoreRevisit && window.gsap) {
      setTimeout(() => gsap.globalTimeline.seek(9999, false), 100);
    }
  };
  if (document.readyState === 'complete') startIntro();
  else window.addEventListener('load', startIntro, { once: true });
});

// ── SCORE SFX ──
document.addEventListener('DOMContentLoaded', () => {
  const soundTriggers = [
    // Lyssna BARA på flashen inuti .level-up popupen
    { selector: '.level-up .flash', sfxKey: 'scoreFlash', threshold: 0.9, hasFired: false },
    { selector: '.wrapper-score .flash', sfxKey: 'scoreFlash', threshold: 0.9, hasFired: false },
    { selector: '.final-score', sfxKey: 'finalScore', threshold: 0.1, hasFired: false }
  ];
  soundTriggers.forEach((config) => {
    const targetEl = document.querySelector(config.selector);
    if (!targetEl) return;

    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
          if (mutation.attributeName === 'style' && !isScoreRevisit) {
          const opacity = parseFloat(window.getComputedStyle(targetEl).opacity);
          
          if (opacity >= config.threshold && !config.hasFired) {
            config.hasFired = true;
            playSFX(config.sfxKey);
          } else if (opacity === 0) {
            config.hasFired = false;
          }
        }
      });
    });
    observer.observe(targetEl, { attributes: true });
  });
});

// ── LEVEL UP: DISMISS HANDLER ──
Webflow.push(function() {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.level-up .button');
    if (!btn) return;

    // 1. Clean up radiate animation
    const linesEl = document.querySelector('.lines-radiate');
    if (linesEl) {
      linesEl.classList.remove('animate-flash');
      linesEl.style.opacity = '0';
    }

    // 2. Decrement or clear pending level ups
    const remaining = parseInt(sessionStorage.getItem('pendingLevelUps') || '0', 10) - 1;
    if (remaining > 0) {
      sessionStorage.setItem('pendingLevelUps', remaining);
      setTimeout(() => tryShowLevelUpPopup(), 500);
    } else {
      sessionStorage.removeItem('pendingLevelUps');
      sessionStorage.removeItem('pendingLevelUpTarget');
      
      // Ensure popup hides if Webflow interaction doesn't close it instantly
      const levelUpEl = document.querySelector('.level-up');
      if (levelUpEl) levelUpEl.style.display = 'none';
    }
  });
});

// ── LEVEL UP: RE-SHOW ON LOAD ──
Webflow.push(function() {
  const remaining = parseInt(sessionStorage.getItem('pendingLevelUps') || '0', 10);
  if (justTriggeredThisLoad || remaining <= 0) return;
  tryShowLevelUpPopup();
});

/* ──────────────────────────────── SCORE REVIEW ──────────────────────────────── */
const REVIEW_SLUG = 'score-review';

// Review page theme: elements (or wrappers) with data-theme-show="winter" / "default".
// Season games use their own theme, GMA looks like winter, everything else is default.
function reviewThemeFor(topic) {
  if (topic === 'gma') return 'winter';
  if (isSeasonTopic(topic)) return topic;
  return 'default';
}
function applyReviewTheme(topic) {
  let theme = reviewThemeFor(topic);
  // no elements made for this theme yet (e.g. spring): fall back to default
  if (!document.querySelector(`[data-theme-show="${theme}"]`)) theme = 'default';
  document.body.dataset.reviewTheme = theme;
  document.querySelectorAll('[data-theme-show]').forEach((el) => {
    // hide the others; leave the matching ones alone so Webflow's own display (flex etc.) is kept
    el.style.display = el.dataset.themeShow === theme ? '' : 'none';
  });
  return theme;
}

async function initReviewPage() {
  document.body.classList.add('review-mode');
  if (!document.querySelector('.question-card')) return;

  try {
    const { data } = await getReviewFn({});
    // the server knows which game this was; correct the early guess if needed
    const theme = applyReviewTheme(data.topic);
    // one card instance per theme: clone the visible one, throw the others away
    const template = document.querySelector(`[data-theme-show="${theme}"] .question-card, .question-card[data-theme-show="${theme}"]`)
                  || document.querySelector('.question-card');
    document.querySelectorAll('.question-card').forEach((c) => { if (c !== template) c.remove(); });
    let prev = template;

    const timeEl = document.querySelector('#timer-text, #timer-display'); // whichever element holds the digits
    if (timeEl) timeEl.textContent = data.timeStr;

    data.questions.forEach((q, i) => {    
      const card = template.cloneNode(true);
      card.style.display = '';
      card.style.opacity = '1';
      card.setAttribute('data-question-id', q.id);
      card.querySelector('.q-title').textContent = `Question ${i + 1}`;
      card.querySelector('.q-text').textContent = q.text;
      const eliteEl = card.querySelector('.q-elite');
      if (eliteEl) eliteEl.style.display = q.tag === 'elite' ? '' : 'none';

      for (let c = 1; c <= 4; c++) {
        const row = card.querySelector(`[data-choice="${c}"]`);
        if (!row) continue;
        const raw = q.alternatives ? q.alternatives[c] : null;
        const alt = typeof raw === 'string' ? raw.trim() : '';
        if (!alt || alt === '...') { row.style.display = 'none'; continue; }
        row.style.display = '';
        row.querySelector('.qalt-text').textContent = alt;

        const cb = row.querySelector('.checkbox');
        cb.classList.remove('is-active', 'no-transition');
        if (q.picked === c) cb.classList.add('is-active', 'no-transition');
        row.classList.toggle('is-correct-choice', q.correct === c);
        row.classList.toggle('is-wrong-choice', q.picked === c && q.picked !== q.correct);
      }
      prev.after(card);
      prev = card;
    });

    template.remove();
    freezeTimerLottie();
    document.dispatchEvent(new CustomEvent('questionsLoaded')); // see section 1 first
  } catch (err) {
    console.error('Review failed:', err);
    window.location.replace('/');
  }
}

function freezeTimerLottie(tries = 0) {
  const lot = window.Webflow?.require?.('lottie')?.lottie;
  const anims = lot?.getRegisteredAnimations?.() || [];
  if (!anims.length) { if (tries < 20) setTimeout(() => freezeTimerLottie(tries + 1), 250); return; }
    anims.forEach(a => {
    if (a.wrapper?.closest?.('.timer-wrapper')) a.goToAndStop(Math.floor(Math.random() * a.totalFrames), true);
  });
}

if (currentSlug === REVIEW_SLUG) {
  document.body.classList.add('review-mode');                 // right away, so the CSS (e.g. logo not clickable) applies at once
  applyReviewTheme(sessionStorage.getItem('activeTopic'));   // early guess = no flash of the wrong theme
  Webflow.push(initReviewPage);
    // Back to Score: tell the score page to skip its intro
    // (one Scorecard link per theme now, so bind all of them)
    document.querySelectorAll('a[href="/score"]').forEach((back) => {
      back.addEventListener('click', () => {
        sessionStorage.setItem('scoreRevisit', 'true');
      });
    });
}

// Score page: Review link asks for payment first
let pendingReviewPayment = false;
if (currentSlug === 'score') {
  const reviewLink = document.querySelector('a[href="/' + REVIEW_SLUG + '"]');
  if (reviewLink) reviewLink.addEventListener('click', (e) => {
    // Already paid for this game: let the link work normally
    if (sessionStorage.getItem('reviewPaid') === 'true') return;
    e.preventDefault();
    e.stopPropagation();
    pendingReviewPayment = true;
    showGlobalInfo(INFO_MESSAGES.REVIEW_COST, 'multi');   // Accept / Cancel
  });

  document.addEventListener('click', async (e) => {
    if (!pendingReviewPayment) return;
    if (e.target.closest('.global-info .button.cancel')) { pendingReviewPayment = false; return; }
    if (!e.target.closest('.global-info .button.accept')) return;

        pendingReviewPayment = false;   // also stops double clicks
    if (window.showGameLoadingOverlay) window.showGameLoadingOverlay();   // fade to black right away (sound follows)
    try {
      await payForReviewFn({});     // no amount is sent, the server decides the cost
      sessionStorage.setItem('reviewPaid', 'true');
      if (window.triggerPageExit) window.triggerPageExit('/' + REVIEW_SLUG, true);
      else window.location.href = '/' + REVIEW_SLUG;
    } catch (err) {
      console.error('Review payment failed:', err);
      if (window.hideGameLoadingOverlay) window.hideGameLoadingOverlay();   // payment failed: lift the overlay again
      pendingReviewPayment = true;  // Accept can retry
      showGlobalInfo('Something went wrong. Try again?', 'multi');   // Accept = retry
    }
  });
}

/* ----- Score Page - text link to LB ------ */
// Open the leaderboard overlay when arriving via /lobby#leaderboard
if (location.hash === '#leaderboard') {
  history.replaceState(null, '', location.pathname + location.search);
  window.Webflow = window.Webflow || [];
  window.Webflow.push(() => {
    const ix3 = Webflow.require('ix3');
    let fired = false;
    const openLb = () => {
      if (fired) return;
      fired = true;
      ix3.emit('lb-open');
    };
    ix3.ready().then(() => {
      if (window.lobbySkipDone) openLb();
      else document.addEventListener('lobbySkipDone', openLb, { once: true });
      setTimeout(openLb, 5000); // safety net if the skip never runs on this visit
    });
  });
}


// ────────────────────────────────────── LEADERBOARD lb FILTER ──────────────────────────────────────
// Three chained dropdowns (type → topic → tier) inside .leaderboard-overlay.
// Everything is looked up through the overlay, never through document-wide class names,
// so the game start dropdown on the *-start pages is never touched.
(function initLeaderboardFilters() {
  const LB_TYPES = { 1: 'total', 2: 'score', 3: 'unlim' };  // data-level on the type rows -> board prefix
  const LB_STATE = { type: 'total', topic: null, tier: null }; //and this goes here or over the sync block?
  const LB_SEASON = 'season';                                          // the one topic row that stands for all 4 season games
  const SEASON_BY_ROW = { 1: 'spring', 2: 'summer', 3: 'autumn', 4: 'winter' }; // tier row data-level -> season

  function init() {
    const overlay = document.querySelector('.leaderboard-overlay');
    if (!overlay) return;

    const roots = {};
    overlay.querySelectorAll('[data-lb]').forEach(el => {
      roots[el.getAttribute('data-lb')] = el.closest('.dropdown-gamelevel') || el;
    });
    if (!roots.type || !roots.topic || !roots.tier) {
      console.warn('lb: missing dropdown(s):', Object.keys(roots));
      return;
    }
    // Type rows: labels are set here so the text and the data-level mapping can't drift apart
    const LB_TYPE_LABELS = { 1: 'Total Score', 2: 'Highscore', 3: 'Unlimited' };
    roots.type.querySelectorAll('.game-level-option').forEach(row => {
      const label = row.querySelector('.game-level-text');
      const txt = LB_TYPE_LABELS[row.getAttribute('data-level')];
      if (label && txt) label.textContent = txt;
    });

      // Topic rows are generated from the games list ("science-l1" -> "science")
      const topicList = roots.topic.querySelector('.dropdown-gllist');
      const template = topicList && topicList.querySelector('.game-level-option'); // first row has no lock icon
      const buildTopicRows = () => {
        if (!template) return;
        const allTopics = [...new Set(Object.keys(GAME_CONFIG).map(k => k.replace(/-l\d+$/, '')))];
        if (!allTopics.length) return; // games not loaded: keep the rows from the Designer
        // the 4 season games share one "Season" row; the tier dropdown then lists the seasons
        const topics = allTopics.filter(t => !isSeasonTopic(t));
        if (allTopics.some(isSeasonTopic)) topics.push(LB_SEASON);
        const rows = topics.map(t => {
          const row = template.cloneNode(true);
          row.removeAttribute('data-level');
          row.dataset.topic = t;
          row.classList.remove('is-selected');
          if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
            window.bindHoverScale?.(row, 'js-hover-scale');
          }
          window.bindPressScale?.(row);
          const label = row.querySelector('.game-level-text');
          if (label) label.textContent = t.charAt(0).toUpperCase() + t.slice(1);
          return row;
        });
        topicList.querySelectorAll('.game-level-option').forEach(r => r.remove());
        topicList.prepend(...rows);
        syncDropdownOptions();
      };
      loadGames().then(buildTopicRows);

      const boardId = () => {
        if (LB_STATE.type === 'total') return 'total';
        if (!LB_STATE.type || !LB_STATE.topic || !LB_STATE.tier) return null;
        if (LB_STATE.topic === LB_SEASON) {
          // tier row = which season; season games are always played as SEASON_TIER
          const season = SEASON_BY_ROW[LB_STATE.tier];
          return season ? `${LB_STATE.type}-${season}-l${SEASON_TIER}` : null; // score-winter-l3
        }
        return `${LB_STATE.type}-${LB_STATE.topic}-l${LB_STATE.tier}`; // score-science-l1 / unlim-science-l1
      };

      // Tier rows show "Tier 1-4", or the 4 seasons when the topic is Season.
      const capFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);
      const relabelTierRows = () => {
        const isSeason = LB_STATE.topic === LB_SEASON;
        roots.tier.querySelectorAll('.game-level-option').forEach(row => {
          const label = row.querySelector('.game-level-text');
          if (!label) return;
          if (!row.dataset.tierLabel) row.dataset.tierLabel = label.textContent; // remember the Designer text once
          const season = SEASON_BY_ROW[row.getAttribute('data-level')];
          label.textContent = isSeason && season ? capFirst(season) : row.dataset.tierLabel;
        });
      };
      // switching between Season and a normal topic: the picked tier row means something else now
      const resetTierPick = () => {
        LB_STATE.tier = null;
        roots.tier.classList.remove('is-picked');
        roots.tier.querySelectorAll('.game-level-option').forEach(r => r.classList.remove('is-selected'));
        const defaultText = LB_STATE.topic === LB_SEASON ? 'Select Season' : 'Select Tier';
        roots.tier.querySelectorAll('.gamelvl-title:not(.arrow)').forEach(t => { t.textContent = defaultText; });
      };
      const optionIsSelected = (kind, row) => {
        if (kind === 'type') return LB_TYPES[row.getAttribute('data-level')] === LB_STATE.type;
        if (kind === 'topic') return row.dataset.topic === LB_STATE.topic;
        if (kind === 'tier') return Number(row.getAttribute('data-level')) === LB_STATE.tier;
        return false;
      };
      const syncDropdownOptions = () => {
        Object.entries(roots).forEach(([kind, dd]) => {
          dd.querySelectorAll('.game-level-option').forEach(row => {
            const selected = optionIsSelected(kind, row);
            row.style.display = selected ? 'none' : '';
            if (selected) row.setAttribute('aria-hidden', 'true');
            else row.removeAttribute('aria-hidden');
          });
        });
      };
      const lbCache = new Map(); // boardId -> { t, entries, me }
      const LB_CACHE_MS = 90 * 1000;
      let userPicked = false;
      let myOutside = null; // the player's own entry when not in the top 100
      let activeBoardId = null;
      const pendingBoards = new Set();
      const lbLoading = overlay.querySelector('.loading-squares-lb');
      const setLbLoading = (isLoading) => {
        if (lbLoading) lbLoading.style.display = isLoading ? 'flex' : 'none';
      };
      const boardDataMatches = (a, b) =>
        JSON.stringify(a.entries) === JSON.stringify(b.entries) &&
        JSON.stringify(a.me) === JSON.stringify(b.me);
        const loadBoard = async (id, retry = 0) => {
        if (id === activeBoardId || pendingBoards.has(id)) return;
        pendingBoards.add(id);
        const hit = lbCache.get(id);
        if (hit) {
          renderBoard(hit.entries, hit.me, id);
          if (id === 'total' && Date.now() - hit.t < LB_CACHE_MS) {
            pendingBoards.delete(id);
            setLbLoading(false);
            return;
          }
        } else {
          setLbLoading(true);
        }
        try {
          const res = await getLeaderboardsFn({ boardId: id });
          const fresh = { t: Date.now(), entries: res.data.entries, me: res.data.me || null };
          lbCache.set(id, fresh);
          if (id !== boardId()) return; // the player already picked something else
          if (!hit || !boardDataMatches(hit, fresh)) {
            renderBoard(fresh.entries, fresh.me, id);
          }
        } catch (err) {
          console.error('Failed to load leaderboard:', err.message);
          // retry up to 2 times (the tab may just be waking up from sleep)
          if (retry < 2 && id === boardId()) setTimeout(() => loadBoard(id, retry + 1), 2000 * (retry + 1));
        } finally {
          pendingBoards.delete(id);
          if (id === boardId()) setLbLoading(false);
        }
      };

        // Keep the header fixed; cloned player rows belong in the scroll container.
        const lbWrapper = overlay.querySelector('.lb-wrapper');
        const rowList = lbWrapper && lbWrapper.querySelector('.lb-scroll');
        const trophyRow = overlay.querySelector('.lb-row-1.blur');
        const trophies = trophyRow
          ? trophyRow.querySelectorAll('.trophy')
          : overlay.querySelectorAll('.trophy');
        if (rowList && trophies.length) {
          const updateTrophyVisibility = () => {
            const topThreshold = parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.5;
            const opacity = rowList.scrollTop > topThreshold ? '0' : '1';
            trophies.forEach((trophy) => { trophy.style.opacity = opacity; });
          };
          rowList.addEventListener('scroll', updateTrophyVisibility, { passive: true });
          updateTrophyVisibility();
        }
        const tplRow = rowList && [...rowList.children].find(
          child => child.matches('.lb-column:not(.header)')
        );
        if (!rowList) console.warn('lb: missing .lb-scroll inside .lb-wrapper');
        else if (!tplRow) console.warn('lb: no direct .lb-column row template inside .lb-scroll');
        const rowTemplate = tplRow ? tplRow.cloneNode(true) : null;
        if (tplRow) tplRow.remove();
        
        // SpecialAvatar hover preview
        let avatarPreview = null;
        let previewSource = null;
        let previewHideTimer = null;
        let avatarHoverUnlockPoint = null;
        const hideAvatarPreview = () => {
          previewSource = null;
          clearTimeout(previewHideTimer);
          if (!avatarPreview || avatarPreview.hidden) return;
          avatarPreview.classList.remove('is-visible');
          previewHideTimer = setTimeout(() => {
            if (!previewSource) avatarPreview.hidden = true;
          }, 250);
        };
        const showAvatarPreview = (source) => {
          if (!avatarPreview) {
            avatarPreview = document.createElement('img');
            avatarPreview.className = 'lb-avatar-hover-preview';
            avatarPreview.alt = '';
            avatarPreview.setAttribute('aria-hidden', 'true');
            document.body.appendChild(avatarPreview);
          }
          clearTimeout(previewHideTimer);
          const isNewSource = previewSource !== source;
          previewSource = source;
          const rect = source.getBoundingClientRect();
          if (!rect.width || !rect.height) {
            hideAvatarPreview();
            return;
          }
          const mobileOrigin = window.matchMedia('(max-width: 991px)').matches;
          const originX = mobileOrigin ? 0 : 0.5;
          const originY = mobileOrigin ? 0.8 : 0.5;
          const scale = 4;
          const left = rect.left - rect.width * originX * (scale - 1);
          const top = rect.top - rect.height * originY * (scale - 1);
          avatarPreview.style.left = `${rect.left}px`;
          avatarPreview.style.top = `${rect.top}px`;
          avatarPreview.style.width = `${rect.width}px`;
          avatarPreview.style.height = `${rect.height}px`;
          avatarPreview.style.transformOrigin = `${originX * 100}% ${originY * 100}%`;
          if (isNewSource) {
            const style = getComputedStyle(source);
            avatarPreview.src = source.currentSrc || source.src;
            avatarPreview.style.objectFit = style.objectFit;
            avatarPreview.style.objectPosition = style.objectPosition;
            avatarPreview.style.borderRadius = style.borderRadius;
          }
          avatarPreview.hidden = false;
          if (isNewSource) {
            requestAnimationFrame(() => {
              if (previewSource === source) avatarPreview.classList.add('is-visible');
            });
          }
          return {
            left,
            top,
            right: left + rect.width * scale,
            bottom: top + rect.height * scale,
          };
        };
        if (rowList) {
          rowList.addEventListener('pointerover', (event) => {
            if (event.pointerType === 'touch') return;
            if (avatarHoverUnlockPoint) return;
            const image = event.target.closest('.ppic-lb');
            if (image && rowList.contains(image)) showAvatarPreview(image);
          });
          document.addEventListener('pointerup', (event) => {
            if (event.pointerType !== 'touch') return;
            const image = event.target.closest?.('.ppic-lb');
            if (image && rowList.contains(image)) {
              if (previewSource === image) hideAvatarPreview();
              else showAvatarPreview(image);
            } else {
              hideAvatarPreview();
            }
          });
          document.addEventListener('pointermove', (event) => {
            if (event.pointerType === 'touch') return;
            if (avatarHoverUnlockPoint) {
              const dx = event.clientX - avatarHoverUnlockPoint.x;
              const dy = event.clientY - avatarHoverUnlockPoint.y;
              if (Math.hypot(dx, dy) < 10) return;
              avatarHoverUnlockPoint = null;
            }
            const image = event.target.closest?.('.ppic-lb');
            if (image && rowList.contains(image)) {
              showAvatarPreview(image);
              return;
            }
            if (!previewSource) return;
            const bounds = showAvatarPreview(previewSource);
            if (!bounds || event.clientX < bounds.left || event.clientX > bounds.right ||
                event.clientY < bounds.top || event.clientY > bounds.bottom) {
              hideAvatarPreview();
            }
          });
          rowList.addEventListener('scroll', hideAvatarPreview);
          window.addEventListener('resize', hideAvatarPreview);
          window.addEventListener('blur', hideAvatarPreview);
          document.addEventListener('pointerout', (event) => {
            if (event.pointerType !== 'touch' && !event.relatedTarget) hideAvatarPreview();
          });
        }

      const capitalize = (s) => s ? s.charAt(0).toUpperCase() + s.slice(1) : '-';

      const buildRow = (entry, rank) => {
      const row = rowTemplate.cloneNode(true);
      row.dataset.lbRow = '1';
        if (entry.isMe) {
          row.dataset.me = '1';
          row.classList.add('is-highlight');
        }
      const cells = row.children; // order: # / avatar / player / lvl / score / fav topic
      cells[0].textContent = rank;
      const img = cells[1].tagName === 'IMG' ? cells[1] : cells[1].querySelector('img');
      if (img && entry.profilePicUrl) {
        img.removeAttribute('srcset'); // Webflow srcset would override src
        img.removeAttribute('sizes');
        img.src = entry.profilePicUrl;
        img.loading = 'eager';
        img.alt = entry.username || '';
      }
      cells[2].textContent = entry.username || '-';
      cells[3].textContent = entry.level ?? '-';
      cells[4].textContent = fmtNum(entry.score);
      cells[4].dataset.score = entry.score;
      cells[5].textContent = capitalize(entry.favTopic);
      return row;
    };

      // Intro/default heading row fades out once a board has loaded
      const introRow = overlay.querySelector('.lb-row-1.hide');
        const hideIntro = () => {
        if (!introRow || introRow.dataset.gone) return;
        introRow.dataset.gone = '1';
        introRow.style.height = introRow.offsetHeight + 'px';   // lock current height
        introRow.offsetHeight;                                  // force a reflow
        introRow.style.transition = 'opacity 0.4s ease, transform 0.4s ease, height 0.4s ease, padding 0.4s ease, margin 0.4s ease';
        introRow.style.opacity = '0';
        introRow.style.transform = 'translateY(-10px)';
        introRow.style.height = '1.5rem';    // <-- ÄNDRA HÄR FRÅN '0' TILL '1.5rem'
        introRow.style.paddingTop = '0';
        introRow.style.paddingBottom = '0';
        introRow.style.marginTop = '0';
        introRow.style.marginBottom = '0';
        introRow.style.overflow = 'hidden';
        // Ta bort setTimeout med display: none helt, så den stannar kvar på 1.5rem höjd!
      };
      const renderBoard = (entries, me, id) => {
        if (!rowList || !rowTemplate) return;
        const isNewBoard = id !== activeBoardId;
        if (isNewBoard) {
          activeBoardId = id;
          rowList.scrollTop = 0;
        }
        rowList.querySelectorAll('[data-lb-row]').forEach(r => r.remove());
        const sortedEntries = entries
          .filter(e => e.score > 0)
          .sort((a, b) => {
            if (a.score !== b.score) return b.score - a.score;
            const aTime = Number.isFinite(a.timeSecs) ? a.timeSecs : Infinity;
            const bTime = Number.isFinite(b.timeSecs) ? b.timeSecs : Infinity;
            return aTime === bTime ? 0 : aTime - bTime;
          });
        const ownEntry = sortedEntries.find(e => e.isMe);
        const ownIndex = ownEntry ? sortedEntries.indexOf(ownEntry) : -1;
        myOutside = me || (ownEntry ? { ...ownEntry, rank: ownIndex + 1 } : null);
        const frag = document.createDocumentFragment();
          sortedEntries.forEach((e, i) => {
          if (e.isMe && i >= 100) return; // only players at #101+ are lifted out; "Find me!" appends them below
          frag.appendChild(buildRow(e, i + 1));
        });
        rowList.appendChild(frag);
        fitScores();
        requestAnimationFrame(() => { rowList.scrollTop = rowList.scrollTop; });
        if (userPicked) hideIntro();
        // a board nobody has played yet (e.g. a season without questions): tell the player once per pick
        if (userPicked && isNewBoard && !sortedEntries.length && typeof window.showGlobalInfo === 'function') {
          window.showGlobalInfo(window.INFO_MESSAGES.NO_LB_RECORD);
        }
      };

      /* Abbreviate large numbers in Score column */
      const SCORE_STEPS = [Infinity, 1000000, 100000, 10000]; // abbreviate scores >= this   
      const compactFmt = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

      const fitScores = () => {
        if (!lbWrapper) return;
        const cells = lbWrapper.querySelectorAll('[data-lb-row] > :nth-child(5)');
        for (const limit of SCORE_STEPS) {
          cells.forEach(c => {
            if (!c.dataset.score) return;
            const n = Number(c.dataset.score);
            c.textContent = n >= limit ? compactFmt.format(n) : fmtNum(n);
          });
          if (lbWrapper.scrollWidth <= lbWrapper.clientWidth) break;
        }
      };
      window.addEventListener('resize', fitScores);

      // "Find me!" -Handler: highlight and scroll to the player's own row.
      // Rows are re-created on every board change, so the highlight resets itself.
      // Center a row inside .lb-scroll only, so the list scroll and the page scroll can't fight each other
      const centerRowInList = (row, behavior = 'smooth') => {
        const listRect = rowList.getBoundingClientRect();
        const rowRect = row.getBoundingClientRect();
        const delta = (rowRect.top - listRect.top) - (listRect.height - rowRect.height) / 2;
        rowList.scrollTo({ top: rowList.scrollTop + delta, behavior });
      };
      const findMeBtn = overlay.querySelector('.find-me-btn');
      if (findMeBtn) {
        findMeBtn.addEventListener('click', (e) => {
          e.preventDefault();
          if (!currentUser) {
            if (typeof window.showGlobalInfo === 'function') window.showGlobalInfo(window.INFO_MESSAGES.NOT_LOGGED_IN);
            return;
          }
          let myRow = rowList && rowList.querySelector('[data-me]');
          let justCreated = false;
          if (!myRow && myOutside && rowList && rowTemplate) {
            justCreated = true;
            const rank = Number.isInteger(myOutside.rank) && myOutside.rank > 0
              ? myOutside.rank
              : '100+';
            myRow = buildRow({ ...myOutside, isMe: true }, rank);
            if (rank === '100+' || rank > 100) myRow.classList.add('is-outside');
            rowList.appendChild(myRow);
            fitScores();
          }
            if (!myRow) {
            if (typeof window.showGlobalInfo === 'function') window.showGlobalInfo(window.INFO_MESSAGES.NO_LB_RECORD_PLAYER); // not on this board (or outside the top 100)
            return;
          }

          if (typeof playSFX === 'function') playSFX('select');
          myRow.classList.add('is-highlight');
          requestAnimationFrame(() => centerRowInList(myRow));
          if (justCreated) {
            // a freshly added row can shift when the avatar loads, so re-center once it settles
            const img = myRow.querySelector('img');
            if (img && !img.complete) img.addEventListener('load', () => centerRowInList(myRow), { once: true });
            setTimeout(() => centerRowInList(myRow), 400);
          }
        });
      }

      const sync = () => {
      relabelTierRows();
      syncDropdownOptions();
      const showTopic = !!LB_STATE.type && LB_STATE.type !== 'total'; // Total Score needs no topic or tier
      const showTier = showTopic && !!LB_STATE.topic;
      roots.topic.style.display = showTopic ? '' : 'none';
      roots.tier.style.display = showTier ? '' : 'none';
      // NEW: bob every visible dropdown that has not been picked yet
      const visible = { type: true, topic: showTopic, tier: showTier };
      Object.entries(roots).forEach(([k, dd]) => {
        dd.classList.toggle('hint-bob', visible[k] && !dd.classList.contains('is-picked'));
      });
      const id = boardId();
      if (id) loadBoard(id);
      else setLbLoading(false);
    };

    Object.entries(roots).forEach(([kind, dd]) => {
      const toggle = dd.querySelector('.dropdown-toggle-lvl');
      const list = dd.querySelector('.dropdown-gllist');
      if (!toggle || !list) return;
            dd.addEventListener('click', () => dd.classList.remove('hint-bob'));

      toggle.addEventListener('click', () => {
        if (typeof playSFX === 'function') playSFX(toggle.classList.contains('w--open') ? 'back' : 'select');
      });

      // Click handler
      list.addEventListener('click', (e) => {
        const row = e.target.closest('.game-level-option');

        if (!row || !list.contains(row)) return;
        if (optionIsSelected(kind, row)) return;
        e.preventDefault();
        e.stopPropagation();
        if (typeof playSFX === 'function') playSFX('back');
        hideAvatarPreview();
        avatarHoverUnlockPoint = e.detail > 0
          ? { x: e.clientX, y: e.clientY }
          : null;

        list.querySelectorAll('.game-level-option').forEach(r => r.classList.remove('is-selected'));
        row.classList.add('is-selected');
        dd.classList.add('is-picked');

        const labelEl = row.querySelector('.game-level-text');
        const text = (labelEl ? labelEl.textContent : row.textContent).trim();
        dd.querySelectorAll('.gamelvl-title:not(.arrow)').forEach(t => { t.textContent = text; });

        if (kind === 'type') {
          LB_STATE.type = LB_TYPES[row.getAttribute('data-level')] || null;

          // OM ANVÄNDAREN VÄLJER TOTAL SCORE: Nollställ allt efterföljande!
          if (LB_STATE.type === 'total') {
            LB_STATE.topic = null;
            LB_STATE.tier = null;

            // Rensa UI och state för Topic och Tier så de blir "som nya" igen
            ['topic', 'tier'].forEach(k => {
              if (roots[k]) {
                roots[k].classList.remove('is-picked');
                roots[k].querySelectorAll('.game-level-option').forEach(r => r.classList.remove('is-selected'));
                
                // Sätt tillbaka ursprungstexten på knapparna
                const defaultText = k === 'topic' ? 'Select Topic' : 'Select Tier';
                roots[k].querySelectorAll('.gamelvl-title:not(.arrow)').forEach(t => { 
                  t.textContent = defaultText; 
                });
              }
            });
          }
        }
        if (kind === 'topic') {
          const wasSeason = LB_STATE.topic === LB_SEASON;
          LB_STATE.topic = row.dataset.topic || null;
          if (wasSeason !== (LB_STATE.topic === LB_SEASON)) resetTierPick();
        }
        if (kind === 'tier') LB_STATE.tier = parseInt(row.getAttribute('data-level'), 10) || null;

        userPicked = true;
        dd.dispatchEvent(new Event('w-close'));
        sync();
        
      });
    });

    // While any LB dropdown is open, the list / Find me / exit cross ignore clicks (CSS: body.lb-dd-open).
    // Clicks pass through to the overlay behind, so a click outside still closes the dropdown as before.
    const lbLists = Object.values(roots).map(dd => dd.querySelector('.dropdown-gllist')).filter(Boolean);
    const syncDdOpen = () => {
      document.body.classList.toggle('lb-dd-open', lbLists.some(l => l.classList.contains('w--open')));
    };
    const ddObserver = new MutationObserver(syncDdOpen);
    lbLists.forEach(l => ddObserver.observe(l, { attributes: true, attributeFilter: ['class'] }));

    // when the tab wakes up or the network returns, reload if the board is empty
    const reloadIfEmpty = () => {
      if (document.visibilityState === 'hidden') return;
      const id = boardId();
      if (id && rowList && !rowList.querySelector('[data-lb-row]')) {
        activeBoardId = null;
        loadBoard(id);
      }
    };
    document.addEventListener('visibilitychange', reloadIfEmpty);
    window.addEventListener('online', reloadIfEmpty);    
    window.lbResetIdentity = () => {
      lbCache.clear();
      myOutside = null;
      if (rowList) rowList.querySelectorAll('[data-me]').forEach(r => {
        delete r.dataset.me;
        r.classList.remove('is-highlight');
      });
      activeBoardId = null;
      const id = boardId();
      if (id) loadBoard(id);
    };
    sync(); // initial state: only the type dropdown visible, Total Score board loaded
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
