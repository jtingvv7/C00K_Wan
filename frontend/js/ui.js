/* ==========================================================================
   COOK_Wan — ui.js
   Rendering and visual interaction only. No fetch calls and no workflow
   state live here; all functions take data as arguments and emit user
   events that app.js listens to.
   ========================================================================== */

/* ---------- Step navigation (hash-based routing) ---------- */

const STEP_NAMES = ["Upload", "Recognize", "Ingredients", "Confirm", "Recipe"];

/* Hash routes for browser Back/Forward support. */
const STEP_ROUTES = {
  0: "welcome",
  1: "upload",
  2: "recognizing",
  3: "ingredients",
  4: "confirm",
  5: "recipe",
  6: "journal",
  7: "cooking",
  8: "completed",
};
const ROUTE_STEPS = Object.fromEntries(
  Object.entries(STEP_ROUTES).map(([step, route]) => [route, Number(step)])
);

function showStep(n) {
  const maxPanel = 8;
  for (let i = 0; i <= maxPanel; i++) {
    const el = document.getElementById(`panel-${i}`);
    if (el) el.classList.toggle("d-none", i !== n);
  }
  // Subtle page-level flow indicator only during the cooking flow (steps 1-5).
  if (n >= 1 && n <= 5) {
    updateFlowIndicator(n);
  } else {
    document.getElementById("flowIndicator").classList.add("d-none");
    document.getElementById("mobileStepPill").classList.add("d-none");
  }
  // Push a history entry per page so browser Back/Forward walk the journey;
  // the hashchange handler applies the change without re-pushing.
  const route = STEP_ROUTES[n];
  const targetHash = route ? `#/${route}` : "";
  if (targetHash && location.hash !== targetHash) {
    history.pushState(null, "", targetHash);
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/** Browser Back/Forward: map the hash back to a panel without re-triggering. */
function handleHashNavigation() {
  const route = location.hash.replace(/^#\//, "") || "welcome";
  const step = ROUTE_STEPS[route];
  if (step === undefined) return;
  const visiblePanel = document.querySelector(".panel:not(.d-none)");
  const current = Number(
    ((visiblePanel && visiblePanel.id) || "panel-0").split("-")[1]
  );
  if (step === current) return;
  // Navigate panels directly; going back cancels in-flight generation guards.
  appState.isLoading = false;
  showStep(step);
}

/** Subtle page-level indicator: "Step N of 5 — Name" plus a thin progress line. */
function updateFlowIndicator(current) {
  const desktop = document.getElementById("flowIndicator");
  const pill = document.getElementById("mobileStepPill");
  const label = `Step ${current} of 5 · ${STEP_NAMES[current - 1]}`;
  desktop.textContent = label;
  desktop.classList.remove("d-none");
  pill.textContent = label;
  pill.classList.remove("d-none");
}

/* ---------- Toasts / banners / spinners ---------- */

function showToast(message, variant = "error", delay = 5000) {
  const container = document.getElementById("toastContainer");
  const el = document.createElement("div");
  el.className = `toast app-toast toast-${variant}`;
  el.setAttribute("role", "alert");
  el.innerHTML = `
    <div class="toast-body d-flex align-items-start gap-2">
      <i class="bi ${variant === "error" ? "bi-exclamation-triangle" : variant === "success" ? "bi-check-circle" : "bi-info-circle"}"></i>
      <div class="flex-grow-1">${escapeHtml(message)}</div>
      <button type="button" class="btn-close" data-bs-dismiss="toast"></button>
    </div>`;
  container.appendChild(el);
  const toast = new bootstrap.Toast(el, { delay });
  el.addEventListener("hidden.bs.toast", () => el.remove());
  toast.show();
}

function setBackendBanner(isOnline) {
  document.getElementById("backendBanner").classList.toggle("d-none", isOnline);
  document.getElementById("backendUrlLabel").textContent = API_BASE_URL;
}

function setButtonLoading(btn, spinnerId, iconSelector, loading) {
  const spinner = document.getElementById(spinnerId);
  spinner.classList.toggle("d-none", !loading);
  btn.disabled = loading;
  const icon = btn.querySelector(iconSelector);
  if (icon) icon.classList.toggle("d-none", loading);
}

/* ---------- Upload panel ---------- */

function renderPreviews(files) {
  const wrap = document.getElementById("previewWrap");
  const row = document.getElementById("previewRow");
  const badge = document.getElementById("imageCountBadge");
  row.innerHTML = "";

  files.forEach((file, index) => {
    const col = document.createElement("div");
    col.className = "col-4 col-md-3 col-lg-2";
    const url = URL.createObjectURL(file);
    col.innerHTML = `
      <div class="preview-card">
        <img src="${url}" class="preview-thumb" alt="Preview of ${escapeHtml(file.name)}">
        <button type="button" class="preview-remove" data-index="${index}" aria-label="Remove ${escapeHtml(file.name)}">
          <i class="bi bi-x-lg"></i>
        </button>
      </div>`;
    row.appendChild(col);
  });

  badge.textContent = files.length;
  wrap.classList.toggle("d-none", files.length === 0);
  document.getElementById("reviewLabel").classList.toggle("d-none", files.length === 0);
}

function updateUploadControls(files) {
  const btn = document.getElementById("uploadBtn");
  const hint = document.getElementById("uploadHint");
  btn.disabled = files.length === 0;
  hint.textContent =
    files.length === 0
      ? "Select at least one photo to continue."
      : `${files.length} photo${files.length > 1 ? "s" : ""} ready — click "Upload Ingredients".`;
}

function resetUploadPanel() {
  document.getElementById("previewRow").innerHTML = "";
  document.getElementById("previewWrap").classList.add("d-none");
  document.getElementById("reviewLabel").classList.add("d-none");
  document.getElementById("imageCountBadge").textContent = "0";
  document.getElementById("fileInput").value = "";
  document.getElementById("cameraSection").classList.add("d-none");
  document.getElementById("capturedPreviewWrap").classList.add("d-none");
  document.getElementById("uploadSpinner").classList.add("d-none");
  const btn = document.getElementById("uploadBtn");
  btn.disabled = true;
  btn.querySelector(".upload-btn-icon").classList.remove("d-none");
  updateUploadControls([]);
}

/* ---------- Recognize panel ---------- */

function showRecognizeLoading(show) {
  document.getElementById("recognizeLoading").classList.toggle("d-none", !show);
  document.getElementById("recognizeFallback").classList.toggle("d-none", show);
  if (show) {
    document.getElementById("recognizeNoIngredients").classList.add("d-none");
  }
}

function showRecognitionFallback() {
  showRecognizeLoading(false);
  document.getElementById("recognizeNoIngredients").classList.add("d-none");
  document.getElementById("recognizeFallback").classList.remove("d-none");
}

/** Recognition succeeded but found nothing edible — prompt a re-upload. */
function showNoIngredientsDetected() {
  document.getElementById("recognizeLoading").classList.add("d-none");
  document.getElementById("recognizeFallback").classList.add("d-none");
  document.getElementById("recognizeNoIngredients").classList.remove("d-none");
}

function showRecognizePanel() {
  showRecognizeLoading(true);
  showStep(2);
}

/* ---------- Ingredient icons (frontend keyword mapping, neutral fallback) ----------
   The app has no ingredient category data from the backend, so this is a simple
   conservative name→icon mapping. Unknown ingredients get a neutral food icon. */

const INGREDIENT_ICONS = {
  vegetable: `
    <svg viewBox="0 0 24 24" class="ing-icon" aria-hidden="true"><g fill="none" stroke="#49392E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 14 q0 -6 6 -6 q6 0 6 6 q0 5 -6 5 q-6 0 -6 -5z" fill="#89947B"/><path d="M12 8 q-1 -4 2 -5" stroke="#6e7a5e"/></g></svg>`,
  tomato: `
    <svg viewBox="0 0 24 24" class="ing-icon" aria-hidden="true"><g fill="none" stroke="#49392E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="14" r="7" fill="#a85a4a"/><path d="M9 7 q3 -3 6 0" stroke="#6e7a5e"/></g></svg>`,
  carrot: `
    <svg viewBox="0 0 24 24" class="ing-icon" aria-hidden="true"><g fill="none" stroke="#49392E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 20 L8 8 l6 -2 z" fill="#A88968" transform="rotate(20 12 12)"/><path d="M8 6 q-2 -3 0 -4 M11 5 q0 -3 2 -3" stroke="#6e7a5e"/></g></svg>`,
  mushroom: `
    <svg viewBox="0 0 24 24" class="ing-icon" aria-hidden="true"><g fill="none" stroke="#49392E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12 q0 -7 8 -7 q8 0 8 7 q-8 3 -16 0z" fill="#D8C3A5"/><path d="M9 13 v6 q0 2 3 2 q3 0 3 -2 v-6" fill="#EEE6D8"/></g></svg>`,
  meat: `
    <svg viewBox="0 0 24 24" class="ing-icon" aria-hidden="true"><g fill="none" stroke="#49392E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 15 q-2 -6 5 -8 q8 -2 10 3 q1 4 -5 6 q-7 2 -10 -1z" fill="#a85a4a"/><path d="M9 17 q-2 3 -4 3" stroke="#A88968"/></g></svg>`,
  chicken: `
    <svg viewBox="0 0 24 24" class="ing-icon" aria-hidden="true"><g fill="none" stroke="#49392E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16 q-1 -7 6 -8 q7 -1 7 4 q0 5 -6 5 q-5 0 -7 -1z" fill="#D8C3A5"/><path d="M8 18 l-2 3 M12 18 l0 3" stroke="#A88968"/></g></svg>`,
  fish: `
    <svg viewBox="0 0 24 24" class="ing-icon" aria-hidden="true"><g fill="none" stroke="#49392E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12 q6 -7 13 -3 q3 2 3 3 q0 1 -3 3 q-7 4 -13 -3z" fill="#89947B"/><path d="M20 12 l3 -4 v8 z" fill="#89947B"/><circle cx="9" cy="11" r="1" fill="#49392E"/></g></svg>`,
  egg: `
    <svg viewBox="0 0 24 24" class="ing-icon" aria-hidden="true"><g fill="none" stroke="#49392E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4 q6 3 6 10 a6 7 0 0 1 -12 0 q0 -7 6 -10z" fill="#FFFFFF"/></g></svg>`,
  dairy: `
    <svg viewBox="0 0 24 24" class="ing-icon" aria-hidden="true"><g fill="none" stroke="#49392E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4 h6 v4 l2 3 v9 h-10 v-9 l2 -3 z" fill="#FFFFFF"/><path d="M9 13 h6" stroke="#89947B"/></g></svg>`,
  fruit: `
    <svg viewBox="0 0 24 24" class="ing-icon" aria-hidden="true"><g fill="none" stroke="#49392E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="14" r="7" fill="#A88968"/><path d="M12 7 q0 -4 3 -4" stroke="#6e7a5e"/><path d="M12 7 q-4 -1 -5 2 q3 1 5 -2z" fill="#89947B"/></g></svg>`,
  neutral: `
    <svg viewBox="0 0 24 24" class="ing-icon" aria-hidden="true"><g fill="none" stroke="#49392E" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 14 q0 -6 7 -6 q7 0 7 6 q0 4 -7 4 q-7 0 -7 -4z" fill="#D8C3A5"/><path d="M10 8 v-3 h4 v3" stroke="#A88968"/></g></svg>`,
};

/* Conservative keyword mapping. First match wins; anything unmatched is neutral. */
const INGREDIENT_ICON_KEYWORDS = [
  [/tomato/, "tomato"],
  [/(carrot)/, "carrot"],
  [/(mushroom|shiitake)/, "mushroom"],
  [/(chicken|poultry|duck|turkey)/, "chicken"],
  [/(beef|pork|meat|lamb|steak|bacon|sausage)/, "meat"],
  [/(fish|salmon|tuna|seafood|shrimp|prawn|squid|crab)/, "fish"],
  [/(egg)/, "egg"],
  [/(milk|cheese|butter|yogurt|cream|dairy)/, "dairy"],
  [/(apple|banana|orange|lemon|fruit|berry|strawberr|grape|mango|peach|pineapple|melon)/, "fruit"],
  [/(lettuce|cabbage|spinach|broccoli|onion|garlic|pepper|cucumber|potato|pumpkin|zucchini|eggplant|celery|kale|vegetable|herb|basil|parsley|mint|bean|pea|corn|sprout|leek|radish|turnip|asparagus|artichoke|avocado)/, "vegetable"],
];

function ingredientIcon(name) {
  const n = String(name).toLowerCase();
  for (const [pattern, icon] of INGREDIENT_ICON_KEYWORDS) {
    if (pattern.test(n)) return INGREDIENT_ICONS[icon];
  }
  return INGREDIENT_ICONS.neutral;
}

/**
 * Render the open-refrigerator interior: user's actual ingredients as
 * hand-drawn-style icons with readable names, distributed across 3 shelf
 * rows. Empty state shows the empty shelves with the waiting message.
 */
function renderIngredientShelf(ingredients) {
  const rows = document.querySelectorAll("#fridgeInterior .fridge-shelf-row");
  const empty = document.getElementById("fridgeEmptyState");
  rows.forEach((row) => (row.innerHTML = ""));

  const hasIngredients = ingredients.length > 0;
  empty.classList.toggle("d-none", hasIngredients);
  document.getElementById("fridgeInterior").classList.toggle("fridge-interior-empty", !hasIngredients);

  ingredients.forEach((name, index) => {
    const row = rows[index % rows.length];
    const item = document.createElement("span");
    item.className = "fridge-item";
    item.innerHTML = `
      ${ingredientIcon(name)}
      <span class="chip-name" data-index="${index}" title="Click to edit" tabindex="0">${escapeHtml(name)}</span>
      <button type="button" class="chip-btn" data-remove="${index}" aria-label="Remove ${escapeHtml(name)}">
        <i class="bi bi-x-lg"></i>
      </button>`;
    row.appendChild(item);
  });
}

/* ---------- Ingredient chips (Step 3) ---------- */

/**
 * Render editable chips.
 * @param {string[]} ingredients
 * @param {{mode: "recognition"|"manual"}} opts
 */
function renderChips(ingredients, mode) {
  // The open-refrigerator shelf is the single ingredient display.
  renderIngredientShelf(ingredients);
  document.getElementById("chipsEmptyMsg").classList.add("d-none");

  // Mode badge + subtitle + which primary button is visible
  const badge = document.getElementById("modeBadge");
  const subtitle = document.getElementById("ingredientsSubtitle");
  const isManual = mode === "manual";
  badge.textContent = isManual ? "Manual Mode" : "Recognition Mode";
  badge.classList.toggle("manual", isManual);
  subtitle.textContent = isManual
    ? "Enter your ingredients manually — no photos needed."
    : "Detected from your photos — add, edit, or remove anything we got wrong.";
  document.getElementById("generateFromListBtn").classList.toggle("d-none", !isManual);
  document.getElementById("confirmBtn").classList.toggle("d-none", isManual);
}

/* ---------- Confirmation panel (Step 4) ---------- */

function renderConfirmedChips(list) {
  const box = document.getElementById("confirmedChips");
  box.innerHTML = "";
  list.forEach((name) => {
    const chip = document.createElement("span");
    chip.className = "confirmed-chip";
    chip.innerHTML = `<i class="bi bi-check-lg"></i>${escapeHtml(name)}`;
    box.appendChild(chip);
  });
}

/* ---------- Recipe results (Step 5) ---------- */

function renderRecipe(data) {
  // Always clear the loading spinner, even if rendering hits unexpected data
  // (a stuck spinner is worse than a partial render).
  try {
    renderRecipeInner(data);
  } finally {
    document.getElementById("recipeLoading").classList.add("d-none");
    document.getElementById("recipeResults").classList.remove("d-none");
  }
}

function renderRecipeInner(data) {
  const recipe = data.recipe || {};
  const available = data.available_ingredients || [];
  const missing = data.missing_ingredients || [];
  const required = recipe.required_ingredients || [];

  document.getElementById("recipeName").textContent = recipe.name || "Unnamed recipe";

  const meta = `Uses ${available.length} of ${required.length} required ingredient${
    required.length === 1 ? "" : "s"
  }`;
  document.getElementById("recipeMeta").textContent = meta;

  // Cooking time shown only if the backend/AI provides one — never invented.
  const timeWrap = document.getElementById("recipeTime");
  if (recipe.cooking_time || data.cooking_time) {
    document.getElementById("recipeTimeValue").textContent = String(recipe.cooking_time || data.cooking_time);
    timeWrap.classList.remove("d-none");
  } else {
    timeWrap.classList.add("d-none");
  }

  fillIngredientList("requiredList", required, (name) =>
    available.includes(name) ? "ok" : "lacking"
  );
  fillIngredientList("missingList", missing, () => "lacking");
  fillIngredientList("availableList", available, () => "ok");

  // Show ALL cooking steps right on the result screen — only one recipe is
  // generated at a time, so hiding steps behind a preview serves no one.
  // "Choose This Recipe" opens the step-by-step Cooking Mode guide.
  const steps = cooking.parseInstructionSteps(recipe.instructions);
  const previewOl = document.getElementById("instructionsPreview");
  previewOl.innerHTML = "";
  steps.forEach((s) => {
    const li = document.createElement("li");
    li.textContent = s;
    previewOl.appendChild(li);
  });
  const note = document.getElementById("previewMoreNote");
  note.textContent = "";

  showStep(5);
}

function showRecipeLoading() {
  document.getElementById("recipeResults").classList.add("d-none");
  document.getElementById("recipeLoading").classList.remove("d-none");
  showStep(5);
}

/**
 * Fill an ingredient <ul>. `kindFor(name)` returns "ok" or "lacking" to pick
 * the green / red styling.
 */
function fillIngredientList(listId, items, kindFor) {
  const ul = document.getElementById(listId);
  ul.innerHTML = "";
  if (!items.length) {
    ul.innerHTML =
      '<li class="text-muted fw-normal"><i class="bi bi-emoji-smile me-2"></i>Nothing here.</li>';
    return;
  }
  items.forEach((name) => {
    const kind = kindFor(name);
    const icon = kind === "ok" ? "bi-check-circle-fill" : "bi-exclamation-circle-fill";
    const li = document.createElement("li");
    li.className = kind;
    li.innerHTML = `<i class="bi ${icon}"></i>${escapeHtml(name)}`;
    ul.appendChild(li);
  });
}

/* ---------- My Dishes (Step 6 / tab) ---------- */

function renderDishList(dishes, signedIn) {
  const grid = document.getElementById("dishGrid");
  const empty = document.getElementById("dishesEmptyMsg");
  grid.innerHTML = "";
  // An empty .row.g-4 keeps a negative gutter margin, which pulls the
  // empty-state card up over the intro text — hide the grid when unused.
  grid.classList.toggle("d-none", !dishes.length);

  if (!dishes.length) {
    empty.classList.remove("d-none");
    return;
  }
  empty.classList.add("d-none");

  dishes.forEach((dish) => {
    const col = document.createElement("div");
    col.className = "col-12 col-sm-6 col-md-4";
    const date = dish.saved_date
      ? new Date(dish.saved_date * 1000).toLocaleDateString()
      : "";
    const thumb = dish.photo
      ? `<img src="${dish.photo}" class="dish-thumb" alt="Photo of ${escapeHtml(dish.name)}">`
      : `<div class="dish-thumb dish-thumb-empty"><i class="bi bi-egg-fried"></i></div>`;
    col.innerHTML = `
      <div class="card app-card dish-card h-100">
        ${thumb}
        <div class="card-body p-3">
          <h3 class="h6 card-title fw-bold mb-1">${escapeHtml(dish.name)}</h3>
          <p class="text-muted small mb-2">${date ? "Saved " + escapeHtml(date) : ""}</p>
          <div class="d-flex gap-2">
            <button class="btn btn-sm btn-primary" data-open-dish="${dish.id}">
              <i class="bi bi-book me-1"></i>Open
            </button>
            <button class="btn btn-sm btn-outline-danger" data-delete-dish="${dish.id}">
              <i class="bi bi-trash me-1"></i>Delete
            </button>
          </div>
        </div>
      </div>`;
    grid.appendChild(col);
  });
}

/** Full cooking steps inside a modal (works for both saved and live recipes). */
function showDishDetail(dish) {
  document.getElementById("dishDetailTitle").textContent = dish.name || "Unnamed dish";
  const photoWrap = document.getElementById("dishDetailPhotoWrap");
  if (dish.photo) {
    document.getElementById("dishDetailPhoto").src = dish.photo;
    photoWrap.classList.remove("d-none");
  } else {
    photoWrap.classList.add("d-none");
  }
  const required = dish.required_ingredients || [];
  document.getElementById("dishDetailIngredients").innerHTML = required.length
    ? required.map((n) => `<span class="confirmed-chip"><i class="bi bi-egg-fried"></i>${escapeHtml(n)}</span>`).join("")
    : '<span class="text-muted small">No ingredient list saved.</span>';
  const noteWrap = document.getElementById("dishDetailNoteWrap");
  const noteEl = document.getElementById("dishDetailNote");
  if (noteWrap && noteEl) {
    if (dish.note) {
      noteEl.textContent = dish.note;
      noteWrap.classList.remove("d-none");
    } else {
      noteWrap.classList.add("d-none");
    }
  }
  const block = document.getElementById("dishDetailInstructions");
  block.innerHTML = "";
  String(dish.instructions || "")
    .split(/\n+/)
    .filter((line) => line.trim())
    .forEach((line) => {
      const p = document.createElement("p");
      p.textContent = line.replace(/^\s*\d+[.)]\s*/, "");
      block.appendChild(p);
    });
  const modalEl = document.getElementById("dishDetailModal");
  bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

/* ---------- Utilities ---------- */

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = String(text);
  return div.innerHTML;
}

function isValidImageFile(file) {
  const name = file.name || "";
  const dot = name.lastIndexOf(".");
  if (dot === -1) return false;
  return ALLOWED_EXTENSIONS.includes(name.slice(dot + 1).toLowerCase());
}

function clearContainer(id) {
  document.getElementById(id).innerHTML = "";
}

/* --------------------------------------------------------------------------
   UI namespace export.
   ui.js defines plain global functions; app.js calls them through the `ui`
   object (ui.showToast, ui.showStep, ...). Expose them all here.
   Without this, every button handler that touches a ui.* function throws
   "ReferenceError: ui is not defined" and silently does nothing.
   -------------------------------------------------------------------------- */

const ui = {
  showStep,
  updateFlowIndicator,
  handleHashNavigation,
  showToast,
  setBackendBanner,
  setButtonLoading,
  renderPreviews,
  updateUploadControls,
  resetUploadPanel,
  showRecognizeLoading,
  showRecognitionFallback,
  showNoIngredientsDetected,
  showRecognizePanel,
  renderChips,
  renderConfirmedChips,
  renderRecipe,
  showRecipeLoading,
  fillIngredientList,
  escapeHtml,
  isValidImageFile,
  clearContainer,
  renderDishList,
  showDishDetail,
};

window.ui = ui;
