/* ==========================================================================
   COOK_Wan — my-dishes.js
   Dual-mode saved dishes: Guest (localStorage, default) + optional account
   sync (backend API). All rendering through ui-style helpers; network calls
   through api.js.
   ========================================================================== */

/* ---------- State ---------- */

const dishState = {
  token: null,       // backend session token; null = Guest mode
  username: null,    // signed-in account name; null = Guest mode
  dishes: [],        // dishes currently shown in the My Dishes tab
  pendingDish: null, // recipe + compressed photo waiting to be saved
};

const GUEST_DISHES_KEY = "cookwan_guest_dishes";
const AUTH_KEY = "cookwan_auth"; // { token, username } persisted locally

/* ---------- Guest storage (localStorage) ---------- */

function loadGuestDishes() {
  try {
    const raw = safeLocalGet(GUEST_DISHES_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (err) {
    return [];
  }
}

function saveGuestDishes(dishes) {
  // safeLocalSet never throws; it returns false when storage is blocked or
  // full (quota — photos are big) and shows its own warning toast.
  return safeLocalSet(GUEST_DISHES_KEY, JSON.stringify(dishes));
}

function addGuestDish(dish) {
  const dishes = loadGuestDishes();
  dishes.unshift({
    id: `guest-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: dish.name,
    instructions: dish.instructions,
    required_ingredients: dish.required_ingredients || [],
    photo: dish.photo || null,
    note: dish.note || null,
    saved_date: Date.now() / 1000,
  });
  return saveGuestDishes(dishes);
}

function deleteGuestDish(id) {
  const dishes = loadGuestDishes().filter((d) => d.id !== id);
  return saveGuestDishes(dishes);
}

/* ---------- Auth persistence ---------- */

function loadAuth() {
  try {
    const raw = safeLocalGet(AUTH_KEY);
    const auth = raw ? JSON.parse(raw) : null;
    return auth && auth.token && auth.username ? auth : null;
  } catch (err) {
    return null;
  }
}

function persistAuth(auth) {
  try {
    if (auth) {
      safeLocalSet(AUTH_KEY, JSON.stringify(auth));
    } else {
      safeLocalRemove(AUTH_KEY);
    }
  } catch (err) {
    /* non-fatal */
  }
}

/* ---------- Photo compression (HTML5 Canvas, max 600px JPEG) ---------- */

const MAX_PHOTO_DIMENSION = 500;

function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(
        1,
        MAX_PHOTO_DIMENSION / Math.max(img.width, img.height)
      );
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.75)); // JPEG data URL
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read the image file."));
    };
    img.src = url;
  });
}

/* ---------- Auth API wrappers ---------- */

async function apiRegister(username, password) {
  return apiPostJson("/api/auth/register", { username, password });
}

async function apiLogin(username, password) {
  return apiPostJson("/api/auth/login", { username, password });
}

async function apiLogout(token) {
  return apiPostJson("/api/auth/logout", { token });
}

async function apiMergeDishes(token, dishes) {
  return apiPostJson("/api/auth/merge_dishes", { token, dishes });
}

async function apiListDishes(token) {
  return apiRequest("/api/dishes", {
    method: "GET",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
}

async function apiSaveDish(token, dish) {
  return apiPostJson("/api/dishes", { token, dish });
}

async function apiDeleteDish(token, id) {
  return apiRequest(`/api/dishes/${id}`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
}

/* ---------- Boot / mode switching ---------- */

async function initDishFeature() {
  const auth = loadAuth();
  if (auth) {
    // Check the token is still valid on the backend (restarts clear sessions).
    const result = await apiPostJson("/api/auth/me", { token: auth.token });
    if (result.ok) {
      dishState.token = auth.token;
      dishState.username = result.data.username;
    } else {
      persistAuth(null); // expired — fall back to Guest mode silently
    }
  }
  updateAuthUi();
  renderDishBadge();
}

function isSignedIn() {
  return Boolean(dishState.token);
}

function updateAuthUi() {
  const signedIn = isSignedIn();

  // Top bar: Guest mode shows journal + sign-in buttons; logged-in mode
  // swaps them for a single username dropdown badge.
  const guestControls = [
    document.getElementById("authNavBtn"),
    document.getElementById("myDishesNavBtn"),
    document.getElementById("authNavBtnWelcome"),
  ];
  guestControls.forEach((el) => {
    if (el) el.classList.toggle("d-none", signedIn);
  });
  const dropdownWrap = document.getElementById("userDropdownWrap");
  if (dropdownWrap) {
    dropdownWrap.classList.toggle("d-none", !signedIn);
    if (signedIn) {
      const display = `@${dishState.username}`;
      const label = document.getElementById("userDropdownLabel");
      const name = document.getElementById("userDropdownName");
      if (label) label.textContent = display;
      if (name) name.textContent = display;
      // Never leave the menu open across mode changes.
      const menu = document.getElementById("userDropdownMenu");
      const instance = menu && bootstrap.Dropdown.getInstance(menu);
      if (instance) instance.hide();
    }
  }

  // Legacy single-button auth label (kept in sync for safety).
  const btn = document.getElementById("authNavBtn");
  const label = document.getElementById("authNavLabel");
  btn.classList.toggle("signed-in", signedIn);
  label.textContent = signedIn ? dishState.username : "Sign In / Sync";

  // My Dishes heading badge
  const badge = document.getElementById("dishModeBadge");
  badge.textContent = signedIn
    ? `Synced to Account · ${dishState.username}`
    : "Saved on This Device (Guest)";
  badge.classList.toggle("synced", signedIn);

  // Guest-only vs account-only controls
  document.getElementById("guestHint").classList.toggle("d-none", signedIn);
  document.getElementById("syncNowBtn").classList.toggle("d-none", !signedIn);
  document.getElementById("logoutBtn").classList.toggle("d-none", !signedIn);
}

function renderDishBadge() {
  const count = document.getElementById("dishCountBadge");
  count.textContent = dishState.dishes.length;
}

/* ---------- Auth actions (modal) ---------- */

function openAuthModal() {
  const modalEl = document.getElementById("authModal");
  bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

function setAuthMode(mode) {
  // mode: "login" | "register"
  const isRegister = mode === "register";
  document.getElementById("authTitle").textContent = isRegister
    ? "Create Account" : "Sign In";
  document.getElementById("authSubmitBtn").textContent = isRegister
    ? "Register & Sign In" : "Sign In";
  document.getElementById("showRegisterBtn").classList.toggle("d-none", isRegister);
  document.getElementById("showLoginBtn").classList.toggle("d-none", !isRegister);
  document.getElementById("authError").classList.add("d-none");
}

async function submitAuth(mode) {
  const username = document.getElementById("authUsername").value.trim();
  const password = document.getElementById("authPassword").value;
  const errorBox = document.getElementById("authError");

  if (!username || !password) {
    errorBox.textContent = "Enter a username/email and a password.";
    errorBox.classList.remove("d-none");
    return;
  }

  const btn = document.getElementById("authSubmitBtn");
  btn.disabled = true;
  const result = mode === "register"
    ? await apiRegister(username, password)
    : await apiLogin(username, password);
  btn.disabled = false;

  if (!result.ok) {
    errorBox.textContent = (result.data && result.data.error) || "Sign in failed.";
    errorBox.classList.remove("d-none");
    return;
  }

  const wasGuest = !isSignedIn();
  dishState.token = result.data.token;
  dishState.username = result.data.username;
  persistAuth({ token: result.data.token, username: result.data.username });
  bootstrap.Modal.getInstance(document.getElementById("authModal")).hide();
  document.getElementById("authPassword").value = "";
  ui.showToast(`Signed in as ${result.data.username}.`, "success");

  // Migrate local guest dishes into the account (keep local copies too).
  if (wasGuest) {
    const guestDishes = loadGuestDishes();
    if (guestDishes.length) {
      const merge = await apiMergeDishes(result.data.token, guestDishes);
      if (merge.ok) {
        const n = merge.data.imported;
        ui.showToast(
          n > 0
            ? `Synced ${n} saved dish${n === 1 ? "" : "es"} to your account.`
            : "Your saved dishes are already in your account.",
          "info"
        );
      }
    }
  }
  updateAuthUi();
  await refreshDishes();
}

async function signOut() {
  if (dishState.token) {
    await apiLogout(dishState.token);
  }
  dishState.token = null;
  dishState.username = null;
  persistAuth(null);
  updateAuthUi();
  await refreshDishes();
  ui.showToast("Signed out — continuing as Guest. New dishes save on this device only.", "info");
}

/* ---------- My Dishes tab ---------- */

function openMyDishes() {
  refreshDishes().then(() => ui.showStep(6));
}

async function refreshDishes() {
  if (isSignedIn()) {
    const result = await apiListDishes(dishState.token);
    if (result.ok) {
      dishState.dishes = result.data.dishes || [];
      renderDishBadge();
      ui.renderDishList(dishState.dishes, isSignedIn());
      return;
    }
    if (result.status === 401) {
      // Session expired server-side (e.g. backend restart). Drop back to
      // Guest mode but TELL the user — silently swapping to a (usually
      // empty) guest list looked like "saved dishes disappeared".
      dishState.token = null;
      dishState.username = null;
      persistAuth(null);
      updateAuthUi();
      ui.showToast(
        "Your session expired. Sign in again to see your synced dishes; " +
        "your guest dishes below are still saved on this device.",
        "info",
        8000
      );
    } else {
      ui.showToast(
        "Couldn't load your saved dishes from the account — showing this " +
        "device's dishes instead.",
        "error"
      );
    }
  }
  dishState.dishes = loadGuestDishes();
  renderDishBadge();
  ui.renderDishList(dishState.dishes, isSignedIn());
}

async function onDeleteDish(id) {
  if (isSignedIn()) {
    const result = await apiDeleteDish(dishState.token, id);
    if (!result.ok && result.status !== 404) return;
  } else {
    deleteGuestDish(id);
  }
  await refreshDishes();
  ui.showToast("Dish removed.", "info", 2500);
}

/* ---------- Save dish (used by the Cooking Completed view) ---------- */

/**
 * Persist a dish ({name, instructions, required_ingredients, photo}) to the
 * account when signed in, otherwise to guest localStorage. Shows toasts and
 * refreshes the journal. Returns true only on real success.
 */
async function saveDish(dish) {
  if (dishState.pendingSaved) return false; // guard double clicks
  dishState.pendingSaved = true;

  let ok;
  let savedTo = null; // "account" | "guest" — drives the success message
  if (isSignedIn()) {
    const result = await apiSaveDish(dishState.token, dish);
    if (result.ok) {
      ok = true;
      savedTo = "account";
    } else if (result.status === 401) {
      // Session expired server-side mid-flow — never lose the dish: save it
      // on this device instead and tell the user what happened.
      ok = addGuestDish(dish);
      savedTo = ok ? "guest-expired" : null;
    } else {
      ok = false;
      ui.showToast(
        (result.data && result.data.error) ||
        "We couldn't save your dish. Please try again.",
        "error"
      );
    }
  } else {
    ok = addGuestDish(dish);
    savedTo = ok ? "guest" : null;
  }

  dishState.pendingSaved = false;

  if (ok) {
    const messages = {
      "account": "Your dish has been saved to your account!",
      "guest": "Your dish has been saved! (Guest mode — sign in to sync across devices.)",
      "guest-expired":
        "Your session had expired, so the dish was saved on this device " +
        "instead of your account. Sign in again to re-sync it.",
    };
    ui.showToast(messages[savedTo] || "Your dish has been saved!", "success");
    await refreshDishes();
  }
  return ok;
}
