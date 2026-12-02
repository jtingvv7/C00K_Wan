/* ==========================================================================
   COOK_Wan — ui.js
   Rendering and visual interaction only. No fetch calls and no workflow
   state live here; all functions take data as arguments and emit user
   events that app.js listens to.
   ========================================================================== */

/* ---------- Step navigation ---------- */

const STEP_NAMES = ["Upload", "Recognize", "Ingredients", "Confirm", "Recipe"];

function showStep(n) {
  const maxPanel = 6; // panel-6 = My Dishes tab
  for (let i = 1; i <= maxPanel; i++) {
    document.getElementById(`panel-${i}`).classList.toggle("d-none", i !== n);
  }
  // Stepper only covers the cooking flow (steps 1-5).
  if (n <= 5) updateStepper(n);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function updateStepper(current) {
  const stepper = document.getElementById("stepper");
  stepper.querySelectorAll(".step").forEach((el) => {
    const n = Number(el.dataset.step);
    el.classList.toggle("active", n === current);
    el.classList.toggle("done", n < current);
    const dot = el.querySelector(".step-dot");
    if (n < current) {
      dot.innerHTML = '<i class="bi bi-check-lg"></i>';
    } else {
      // restore the original icon stored at load time
      dot.innerHTML = dot.dataset.originalIcon || dot.innerHTML;
    }
  });

  const pill = document.getElementById("mobileStepPill");
  pill.textContent = `Step ${current} of 5 · ${STEP_NAMES[current - 1]}`;
}

/** Remember each step-dot's original icon so updateStepper can restore it. */
function initStepperIcons() {
  document.querySelectorAll("#stepper .step-dot").forEach((dot) => {
    dot.dataset.originalIcon = dot.innerHTML;
  });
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
}

function showRecognitionFallback() {
  showRecognizeLoading(false);
}

function showRecognizePanel() {
  showRecognizeLoading(true);
  showStep(2);
}

/* ---------- Ingredient chips (Step 3) ---------- */

/**
 * Render editable chips.
 * @param {string[]} ingredients
 * @param {{mode: "recognition"|"manual"}} opts
 */
function renderChips(ingredients, mode) {
  const container = document.getElementById("chipsContainer");
  const emptyMsg = document.getElementById("chipsEmptyMsg");
  container.innerHTML = "";

  ingredients.forEach((name, index) => {
    const chip = document.createElement("span");
    chip.className = "ingredient-chip";
    chip.innerHTML = `
      <i class="bi bi-egg-fried" aria-hidden="true"></i>
      <span class="chip-name" data-index="${index}" title="Click to edit" tabindex="0">${escapeHtml(name)}</span>
      <button type="button" class="chip-btn" data-remove="${index}" aria-label="Remove ${escapeHtml(name)}">
        <i class="bi bi-x-lg"></i>
      </button>`;
    container.appendChild(chip);
  });

  emptyMsg.classList.toggle("d-none", ingredients.length > 0);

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
  const recipe = data.recipe || {};
  const available = data.available_ingredients || [];
  const missing = data.missing_ingredients || [];
  const required = recipe.required_ingredients || [];

  document.getElementById("recipeName").textContent = recipe.name || "Unnamed recipe";

  const meta = `Uses ${available.length} of ${required.length} required ingredient${
    required.length === 1 ? "" : "s"
  }`;
  document.getElementById("recipeMeta").textContent = meta;

  fillIngredientList("requiredList", required, (name) =>
    available.includes(name) ? "ok" : "lacking"
  );
  fillIngredientList("missingList", missing, () => "lacking");
  fillIngredientList("availableList", available, () => "ok");

  // Instructions are plain text from the AI (backend contract: string).
  document.getElementById("instructionsBlock").textContent = recipe.instructions || "";

  document.getElementById("recipeLoading").classList.add("d-none");
  document.getElementById("recipeResults").classList.remove("d-none");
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
          <h3 class="h6 fw-bold mb-1">${escapeHtml(dish.name)}</h3>
          <p class="text-muted small mb-2">Saved ${escapeHtml(date)}</p>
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
  const required = dish.required_ingredients || [];
  document.getElementById("dishDetailIngredients").innerHTML = required.length
    ? required.map((n) => `<span class="confirmed-chip"><i class="bi bi-egg-fried"></i>${escapeHtml(n)}</span>`).join("")
    : '<span class="text-muted small">No ingredient list saved.</span>';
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
  updateStepper,
  initStepperIcons,
  showToast,
  setBackendBanner,
  setButtonLoading,
  renderPreviews,
  updateUploadControls,
  resetUploadPanel,
  showRecognizeLoading,
  showRecognitionFallback,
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
