/* ==========================================================================
   COOK_Wan — app.js
   Application state, workflow logic and event listeners.
   All network calls go through api.js; all rendering goes through ui.js.
   ========================================================================== */

/* ---------- Application state ---------- */

const appState = {
  uploadId: null,      // from POST /api/ingredients/upload
  images: [],          // File objects selected via camera or gallery
  ingredients: [],     // working list on the checklist (Step 3)
  mode: "recognition", // "recognition" (has upload_id) | "manual" (no upload_id)
  confirmed: false,    // true after POST /api/ingredients/confirm succeeds
  isLoading: false,    // guards against duplicate API submissions
  recipes: null,       // last recipe payload from POST /api/recipes/generate
  excludedRecipes: [], // previously generated recipe names (regenerate feature)
};

/* ---------- Camera state (kept out of appState: it's device state) ---------- */

let cameraStream = null;
let capturedBlob = null;
const capturedImages = []; // photos taken with the camera this session

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

document.addEventListener("DOMContentLoaded", () => {
  setBackendBanner(false); // hidden by default; re-checked below
  checkBackendHealth();
  wireEvents();
  wireCookingEvents();
  wireDishEvents();
  initDishFeature(); // restores Guest mode or a previous sign-in
  // Welcome is always the first screen; a deep hash link may reopen a page.
  if (location.hash && location.hash !== "#/welcome") {
    ui.handleHashNavigation();
  } else {
    ui.showStep(0);
  }
  window.addEventListener("hashchange", () => ui.handleHashNavigation());
});

async function checkBackendHealth() {
  const result = await apiHealthCheck();
  ui.setBackendBanner(result.ok);
  if (!result.ok && result.status === 0) {
    // network failure — banner already shows; avoid double toasts on load
  }
}

/* ------------------------------------------------------------------ */
/* Event wiring                                                        */
/* ------------------------------------------------------------------ */

function wireEvents() {
  /* Step 1 — upload */
  onElement("openCameraBtn", "click", openCamera);
  onElement("closeCameraBtn", "click", closeCamera);
  onElement("captureBtn", "click", capturePhoto);
  onElement("retakeBtn", "click", retakePhoto);
  onElement("usePhotoBtn", "click", useCapturedPhoto);

  onElement("openGalleryBtn", "click", () => {
    stopCameraIfRunning();
    document.getElementById("fileInput").click();
  });

  const dropZone = document.getElementById("dropZone");
  dropZone.addEventListener("click", () => {
    stopCameraIfRunning();
    document.getElementById("fileInput").click();
  });
  dropZone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      document.getElementById("fileInput").click();
    }
  });
  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("drag-over");
  });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag-over"));
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("drag-over");
    stopCameraIfRunning();
    addFiles(Array.from(e.dataTransfer.files || []));
  });

  onElement("fileInput", "change", (e) => {
    addFiles(Array.from(e.target.files || []));
    e.target.value = ""; // allow re-selecting the same file
  });

  onElement("previewRow", "click", (e) => {
    const btn = e.target.closest(".preview-remove");
    if (btn) removeFile(Number(btn.dataset.index));
  });
  onElement("clearAllBtn", "click", () => {
    appState.images = [];
    refreshUploadUi();
  });

  onElement("uploadBtn", "click", onUploadSubmit);

  /* Step 2 — recognition */
  onElement("retryRecognizeBtn", "click", runRecognition);
  onElement("manualEntryBtn", "click", enterManualMode);
  onElement("reuploadPhotoBtn", "click", reuploadPhoto);
  onElement("noIngredientsManualBtn", "click", enterManualMode);

  /* Step 3 — ingredients */
  onElement("addIngredientForm", "submit", (e) => {
    e.preventDefault();
    addIngredient();
  });
  // Chip actions live inside the fridge shelf (chips are re-rendered, so delegate)
  onElement("chipsBox", "click", (e) => {
    const removeBtn = e.target.closest("[data-remove]");
    if (removeBtn) {
      appState.ingredients.splice(Number(removeBtn.dataset.remove), 1);
      ui.renderChips(appState.ingredients, appState.mode);
      return;
    }
    const nameSpan = e.target.closest(".chip-name");
    if (nameSpan) editIngredient(Number(nameSpan.dataset.index));
  });
  // Navigate back to the upload page without wiping the session.
  onElement("backToUploadBtn", "click", () => ui.showStep(1));
  onElement("confirmBtn", "click", onConfirmSubmit);
  onElement("generateFromListBtn", "click", onGenerateFromList);

  /* Step 4 — confirmation */
  onElement("generateBtn", "click", onGenerateFromUpload);
  onElement("editIngredientsBtn", "click", () => {
    appState.confirmed = false;
    ui.renderChips(appState.ingredients, appState.mode);
    ui.showStep(3);
  });
  onElement("startOverBtn", "click", startOver);

  /* Step 5 — results */
  onElement("chooseRecipeBtn", "click", () => {
    const recipe = appState.recipes || loadLastRecipe();
    if (!recipe) {
      // Deep-linked/reloaded page with no recipe in memory — send the user
      // back to generate one instead of failing silently.
      ui.showToast(
        "No recipe is loaded in this session yet — generate one first.",
        "info",
        6000
      );
      ui.showStep(3);
      return;
    }
    appState.recipes = recipe; // restore in-memory state if it was lost
    if (typeof (window.cooking && window.cooking.openCookingMode) === "function") {
      window.cooking.openCookingMode(recipe);
    } else if (typeof cooking !== "undefined" &&
               typeof cooking.openCookingMode === "function") {
      cooking.openCookingMode(recipe);
    } else {
      // cooking.js failed to load — tell the user instead of throwing.
      ui.showToast(
        "The cooking guide failed to load. Please refresh the page and try again.",
        "error",
        7000
      );
    }
  });
  onElement("cookAnotherBtn", "click", startOver);
  onElement("regenerateBtn", "click", onRegenerateRecipe);
  onElement("backToIngredientsBtn", "click", () => {
    appState.confirmed = false;
    ui.renderChips(appState.ingredients, appState.mode);
    ui.showStep(3);
  });

  /* Navbar */
  onElement("brandLink", "click", (e) => {
    e.preventDefault();
    startOver();
  });

  /* Welcome panel: two simple text buttons, illustration left / text right */
  onElement("heroGetStartedBtn", "click", () => ui.showStep(1));
  onElement("authNavBtnWelcome", "click", () => {
    setAuthMode("login");
    openAuthModal();
  });
  onElement("authBackToHomeBtn", "click", () => {
    const authModalInstance = bootstrap.Modal.getInstance(document.getElementById("authModal"));
    if (authModalInstance) authModalInstance.hide();
    ui.showStep(0);
  });
  onElement("uploadManualEntryBtn", "click", enterManualMode);
  onElement("backToWelcomeBtn", "click", () => ui.showStep(0));
}

/* ------------------------------------------------------------------ */
/* Feature 1 — Camera                                                  */
/* ------------------------------------------------------------------ */

function openCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    ui.showToast(
      "Camera is not supported by this browser. Use “Upload from Gallery” instead.",
      "error",
      7000
    );
    return;
  }

  document.getElementById("cameraSection").classList.remove("d-none");
  document.getElementById("capturedPreviewWrap").classList.add("d-none");

  // Prefer the rear camera on mobile; fall back to any camera.
  const constraints = { video: { facingMode: { ideal: "environment" } }, audio: false };

  navigator.mediaDevices
    .getUserMedia(constraints)
    .then((stream) => {
      cameraStream = stream;
      document.getElementById("cameraVideo").srcObject = stream;
    })
    .catch((err) => {
      closeCamera();
      const message =
        err && err.name === "NotAllowedError"
          ? "Camera permission was denied. Allow camera access in your browser, or use “Upload from Gallery”."
          : "Camera is unavailable on this device. Use “Upload from Gallery” instead.";
      ui.showToast(message, "error", 7000);
    });
}

function capturePhoto() {
  const video = document.getElementById("cameraVideo");
  if (!cameraStream || !video.videoWidth) {
    ui.showToast("Camera is not ready yet — try again in a moment.", "info");
    return;
  }

  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d").drawImage(video, 0, 0);
  canvas.toBlob(
    (blob) => {
      capturedBlob = blob;
      document.getElementById("capturedImg").src = URL.createObjectURL(blob);
      document.getElementById("capturedPreviewWrap").classList.remove("d-none");
      document.getElementById("cameraVideo").classList.add("d-none");
    },
    "image/png"
  );
}

function retakePhoto() {
  capturedBlob = null;
  document.getElementById("capturedPreviewWrap").classList.add("d-none");
  document.getElementById("cameraVideo").classList.remove("d-none");
}

async function useCapturedPhoto() {
  if (!capturedBlob) return;
  const file = await blobToFile(capturedBlob, `camera-${Date.now()}.png`);
  capturedImages.push(file);
  addFiles([file]);
  closeCamera();
}

function closeCamera() {
  stopCameraIfRunning();
  document.getElementById("cameraSection").classList.add("d-none");
  document.getElementById("capturedPreviewWrap").classList.add("d-none");
  capturedBlob = null;
}

function stopCameraIfRunning() {
  if (cameraStream) {
    cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
    const video = document.getElementById("cameraVideo");
    video.srcObject = null;
    video.classList.remove("d-none");
  }
}

/* ------------------------------------------------------------------ */
/* Feature 2/3 — Gallery selection, previews, upload                   */
/* ------------------------------------------------------------------ */

/** Client-side validation mirroring backend limits, then preview update. */
function addFiles(incoming) {
  const valid = [];
  for (const file of incoming) {
    if (!ui.isValidImageFile(file)) {
      ui.showToast(`"${file.name}" has an unsupported type. Allowed: ${ALLOWED_EXTENSIONS.join(", ")}.`, "error");
      continue;
    }
    valid.push(file);
  }
  if (valid.length) appState.images.push(...valid);
  refreshUploadUi();
}

function removeFile(index) {
  appState.images.splice(index, 1);
  refreshUploadUi();
}

function refreshUploadUi() {
  ui.renderPreviews(appState.images);
  ui.updateUploadControls(appState.images);
}

async function onUploadSubmit() {
  if (appState.isLoading || appState.images.length === 0) return;

  // Client-side size guard (backend returns 413 beyond MAX_CONTENT_LENGTH).
  const totalSize = appState.images.reduce((sum, f) => sum + f.size, 0);
  if (totalSize > MAX_CONTENT_LENGTH_BYTES) {
    ui.showToast(
      `Total upload size is too large (max ${MAX_CONTENT_LENGTH_BYTES / (1024 * 1024)} MB). Remove some photos.`,
      "error"
    );
    return;
  }

  setBusy(true);
  ui.setButtonLoading(document.getElementById("uploadBtn"), "uploadSpinner", ".upload-btn-icon", true);

  const result = await apiUploadImages(appState.images);

  setBusy(false);
  ui.setButtonLoading(document.getElementById("uploadBtn"), "uploadSpinner", ".upload-btn-icon", false);

  if (!result.ok) {
    handleApiError(result);
    return;
  }

  // Backend contract: { upload_id, images: [...] }
  appState.uploadId = result.data.upload_id;
  appState.mode = "recognition";
  appState.confirmed = false;
  ui.showToast("Photos uploaded successfully!", "success");
  runRecognition();
}

/* ------------------------------------------------------------------ */
/* Feature 4 — Recognition                                             */
/* ------------------------------------------------------------------ */

async function runRecognition() {
  if (appState.isLoading || !appState.uploadId) return;

  appState.ingredients = [];
  ui.showRecognizePanel();

  setBusy(true);
  const result = await apiRecognize(appState.uploadId);
  setBusy(false);

  if (result.ok) {
    // Backend contract: { upload_id, ingredients: [...] }
    const detected = result.data.ingredients || [];
    // Guard: only advance to the ingredients/confirm step when the AI
    // actually found something edible. An empty or invalid list means the
    // photo was probably wrong — stay on the recognition state instead.
    if (!Array.isArray(detected) || detected.length === 0) {
      ui.showNoIngredientsDetected();
      ui.showToast(
        "No ingredients were detected in your photo. Was the wrong photo uploaded? " +
        "Try re-uploading a clearer photo of your food or ingredients.",
        "error",
        7000
      );
      return;
    }
    appState.ingredients = detected;
    appState.mode = "recognition";
    ui.renderChips(appState.ingredients, appState.mode);
    ui.showStep(3);
    return;
  }

  // Any recognition error keeps the user here — never advance to Confirm.
  if (result.status === 501) {
    // AI recognition not implemented yet — designed-for state, not a crash.
    ui.showRecognitionFallback();
    return;
  }

  ui.showRecognitionFallback(); // show options instead of a dead panel
  handleApiError(result);
  if (result.status === 404) {
    // Unknown upload_id (e.g. backend restarted) — restart the flow.
    ui.showToast("Your session expired. Please upload your photos again.", "info");
    setTimeout(startOver, 1500);
  }
}

/** Leave the recognition screen and go back to the upload panel. */
function reuploadPhoto() {
  appState.uploadId = null; // the old upload is unusable for a fresh try
  appState.images = [];
  appState.confirmed = false;
  ui.resetUploadPanel();
  ui.showStep(1);
}

/** Manual mode: no upload_id exists, so /confirm is never called. */
function enterManualMode() {
  appState.mode = "manual";
  appState.uploadId = null;
  appState.confirmed = false;
  appState.ingredients = [];
  appState.excludedRecipes = []; // new ingredient set — reset exclusions
  ui.renderChips([], "manual");
  ui.showStep(3);
  document.getElementById("ingredientInput").focus();
}

/* ------------------------------------------------------------------ */
/* Feature 5 — Ingredient checklist                                    */
/* ------------------------------------------------------------------ */

function addIngredient() {
  const input = document.getElementById("ingredientInput");
  const value = input.value.trim();
  if (!value) return;
  if (appState.ingredients.some((i) => i.toLowerCase() === value.toLowerCase())) {
    ui.showToast(`"${value}" is already in your list.`, "info");
    input.value = "";
    return;
  }
  appState.ingredients.push(value);
  input.value = "";
  ui.renderChips(appState.ingredients, appState.mode);
}

function editIngredient(index) {
  const current = appState.ingredients[index];
  const newValue = prompt("Edit ingredient:", current);
  if (newValue === null) return;
  const trimmed = newValue.trim();
  if (!trimmed) {
    ui.showToast("Ingredient name cannot be empty.", "error");
    return;
  }
  appState.ingredients[index] = trimmed;
  ui.renderChips(appState.ingredients, appState.mode);
}

/* ------------------------------------------------------------------ */
/* Feature 6 — Confirm (recognition mode only)                         */
/* ------------------------------------------------------------------ */

async function onConfirmSubmit() {
  if (appState.isLoading) return;

  if (appState.mode !== "recognition" || !appState.uploadId) {
    // Manual mode has no upload_id — the confirmation endpoint must not be called.
    ui.showToast("Manual mode does not require confirmation — use “Generate Recipes”.", "info");
    return;
  }
  if (appState.ingredients.length === 0) {
    ui.showToast("Add at least one ingredient before confirming.", "error");
    return;
  }

  setBusy(true);
  ui.setButtonLoading(document.getElementById("confirmBtn"), "confirmSpinner", ".confirm-btn-icon", true);

  // Backend contract: {"upload_id", "ingredients"} -> {"upload_id", "confirmed_ingredients"}
  const result = await apiConfirmIngredients(appState.uploadId, appState.ingredients);

  setBusy(false);
  ui.setButtonLoading(document.getElementById("confirmBtn"), "confirmSpinner", ".confirm-btn-icon", false);

  if (!result.ok) {
    handleApiError(result);
    return;
  }

  appState.confirmed = true;
  // Replace the working list with the backend-normalized (sorted, deduped) list.
  appState.ingredients = result.data.confirmed_ingredients;
  appState.excludedRecipes = []; // ingredient set just changed — reset exclusions
  ui.renderConfirmedChips(appState.ingredients);
  ui.showStep(4);
}

/* ------------------------------------------------------------------ */
/* Feature 7 — Recipe generation (explicit user click only)            */
/* ------------------------------------------------------------------ */

async function onGenerateFromUpload() {
  if (appState.isLoading) return;

  setBusy(true);
  ui.setButtonLoading(document.getElementById("generateBtn"), "genSpinner", ".gen-btn-icon", true);
  ui.showRecipeLoading();

  // Recognition mode: backend contract { upload_id }
  const result = await apiGenerateRecipe({ upload_id: appState.uploadId });

  setBusy(false);
  ui.setButtonLoading(document.getElementById("generateBtn"), "genSpinner", ".gen-btn-icon", false);
  finishGeneration(result);
}

async function onGenerateFromList() {
  if (appState.isLoading) return;

  if (appState.ingredients.length === 0) {
    ui.showToast("Add at least one ingredient first.", "error");
    return;
  }

  setBusy(true);
  ui.setButtonLoading(document.getElementById("generateFromListBtn"), "genListSpinner", ".gen-btn-icon", true);
  ui.showRecipeLoading();

  // Manual mode: backend contract { ingredients: [...] } — no upload_id.
  const result = await apiGenerateRecipe({ ingredients: appState.ingredients });

  setBusy(false);
  ui.setButtonLoading(document.getElementById("generateFromListBtn"), "genListSpinner", ".gen-btn-icon", false);
  finishGeneration(result);
}

function finishGeneration(result) {
  if (!result.ok) {
    // Return to whichever panel the user came from so they can retry.
    ui.showStep(appState.mode === "manual" ? 3 : appState.confirmed ? 4 : 3);
    handleApiError(result);
    return;
  }

  // Remember this recipe so "Try Another Recipe" can exclude it.
  const name = result.data && result.data.recipe && result.data.recipe.name;
  if (name && !appState.excludedRecipes.includes(name)) {
    appState.excludedRecipes.push(name);
  }

  appState.recipes = result.data;
  persistLastRecipe(result.data);
  try {
    ui.renderRecipe(result.data);
  } catch (err) {
    console.error("Recipe render failed:", err);
    ui.showToast(
      "The recipe couldn't be displayed properly — please try generating again.",
      "error",
      7000
    );
  }
}

/* ---------- Last-recipe persistence (sessionStorage) ----------
   Keeps the recipe result screen working after a page reload: the app can
   deep-link to #/recipe, where in-memory state is empty. sessionStorage
   (not localStorage) so closing the tab ends the session cleanly. */

const LAST_RECIPE_KEY = "cookwan_last_recipe";

function persistLastRecipe(recipeData) {
  try {
    safeSessionSet(LAST_RECIPE_KEY, JSON.stringify(recipeData));
  } catch (err) {
    /* non-fatal — the in-memory copy still works */
  }
}

function loadLastRecipe() {
  try {
    const raw = safeSessionGet(LAST_RECIPE_KEY);
    const data = raw ? JSON.parse(raw) : null;
    return data && data.recipe ? data : null;
  } catch (err) {
    return null;
  }
}

function clearLastRecipe() {
  try {
    safeSessionRemove(LAST_RECIPE_KEY);
  } catch (err) {
    /* non-fatal */
  }
}

/* ------------------------------------------------------------------ */
/* Feature 8 — Regenerate an alternative recipe                        */
/* ------------------------------------------------------------------ */

async function onRegenerateRecipe() {
  if (appState.isLoading) return;

  if (appState.mode === "recognition" && !appState.uploadId) {
    ui.showToast("Your session expired. Please upload your photos again.", "error");
    return;
  }
  if (appState.mode === "manual" && appState.ingredients.length === 0) {
    ui.showToast("Add at least one ingredient first.", "error");
    return;
  }

  setBusy(true);
  ui.setButtonLoading(document.getElementById("regenerateBtn"), "regenSpinner", ".regen-btn-icon", true);
  ui.showRecipeLoading();

  // apiGenerateRecipe merges appState.excludedRecipes into the payload.
  const payload = appState.mode === "recognition"
    ? { upload_id: appState.uploadId }
    : { ingredients: appState.ingredients };
  const result = await apiGenerateRecipe(payload);

  setBusy(false);
  ui.setButtonLoading(document.getElementById("regenerateBtn"), "regenSpinner", ".regen-btn-icon", false);
  finishGeneration(result);
}

/* ------------------------------------------------------------------ */
/* My Dishes + optional account (dual-mode feature)                     */
/* ------------------------------------------------------------------ */

/**
 * Null-safe addEventListener: binds only when the element exists, so a
 * missing element in the current HTML never throws or aborts the rest of
 * the event wiring. Returns the bound element (or null).
 */
function onElement(id, event, handler) {
  const el = document.getElementById(id);
  if (el) el.addEventListener(event, handler);
  return el;
}

function wireDishEvents() {
  // Navbar
  onElement("authNavBtn", "click", openAuthModal);
  onElement("authNavBtnWelcome", "click", openAuthModal);
  onElement("myDishesNavBtn", "click", openMyDishes);

  // Logged-in username dropdown (Bootstrap handles open/close + outside click)
  onElement("userDropdownJournalBtn", "click", () => {
    const menu = document.getElementById("userDropdownMenu");
    const instance = menu && bootstrap.Dropdown.getInstance(menu);
    if (instance) instance.hide();
    openMyDishes();
  });
  onElement("userDropdownLogoutBtn", "click", async () => {
    const menu = document.getElementById("userDropdownMenu");
    const instance = menu && bootstrap.Dropdown.getInstance(menu);
    if (instance) instance.hide();
    await signOut();
  });

  // Auth modal
  onElement("authForm", "submit", (e) => {
    e.preventDefault();
    submitAuth(document.getElementById("authTitle").textContent === "Create Account"
      ? "register" : "login");
  });
  onElement("showRegisterBtn", "click", () => setAuthMode("register"));
  onElement("showLoginBtn", "click", () => setAuthMode("login"));

  // My Dishes tab controls
  onElement("backToCookingBtn", "click", () => {
    // Return to the recipe if one is showing, otherwise restart the flow.
    if (appState.recipes) {
      ui.showStep(5);
    } else {
      startOver();
    }
  });
  onElement("startCookingBtn", "click", startOver);
  onElement("syncNowBtn", "click", (e) => {
    e.preventDefault();
    refreshDishes();
  });
  onElement("logoutBtn", "click", (e) => {
    e.preventDefault();
    signOut();
  });

  // Guest sign-in shortcuts (some links may not exist in every layout)
  for (const id of ["guestSignInLink", "guestSignInLink2"]) {
    onElement(id, "click", (e) => {
      e.preventDefault();
      setAuthMode("login");
      openAuthModal();
    });
  }

  // Dish grid actions (cards are re-rendered, so delegate)
  onElement("dishGrid", "click", (e) => {
    const openBtn = e.target.closest("[data-open-dish]");
    if (openBtn) {
      const dish = dishState.dishes.find(
        (d) => String(d.id) === openBtn.dataset.openDish
      );
      if (dish) ui.showDishDetail(dish);
      return;
    }
    const delBtn = e.target.closest("[data-delete-dish]");
    if (delBtn) onDeleteDish(delBtn.dataset.deleteDish);
  });

}

/* ------------------------------------------------------------------ */
/* Error handling / reset                                              */
/* ------------------------------------------------------------------ */

function handleApiError(result) {
  const status = result.status;
  const message = (result.data && result.data.error) || "Something went wrong.";

  ui.showToast(message, "error", 7000);

  if (status === 404) {
    ui.showToast("Your session expired. Please upload your photos again.", "info");
    setTimeout(startOver, 2000);
  }
  // 400 (bad input) and 501 (AI not implemented) are surfaced via the toast;
  // 501 from /generate keeps the user on their current panel to retry later.
}

function setBusy(busy) {
  appState.isLoading = busy;
}

/** Reset all workflow state and return to Step 1. */
function startOver() {
  stopCameraIfRunning();
  appState.uploadId = null;
  appState.images = [];
  appState.ingredients = [];
  appState.mode = "recognition";
  appState.confirmed = false;
  appState.recipes = null;
  appState.excludedRecipes = []; // new session — reset exclusions
  clearLastRecipe();
  capturedImages.length = 0;

  ui.resetUploadPanel();
  ui.showStep(0);
  ui.showToast("Started a new session.", "info", 2500);
}
