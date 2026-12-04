/* ==========================================================================
   COOK_Wan — cooking.js
   Cooking Mode (one step at a time) + Cooking Completed (photo capture and
   save entry). Pure view logic: recipe data comes from appState via app.js,
   saving goes through my-dishes.js saveDish, no direct fetch calls.
   ========================================================================== */

const cooking = {
  steps: [],        // parsed instruction steps
  current: 0,       // 0-based index into steps
  checked: new Set(), // indices of ticked checklist ingredients
  // completion view
  stream: null,
  blob: null,

  // ui.renderRecipe parses instructions for the preview list, so the
  // parser must live on the same object ui.js references.
  parseInstructionSteps,
};

/* ---------- Instruction parsing ---------- */

/**
 * Split the AI's plain-text instructions into steps. Numbered lines
 * ("1. ...", "1) ...", "Step 1: ...") become individual steps; otherwise
 * each paragraph/line becomes a step. Never invents steps.
 */
function parseInstructionSteps(instructions) {
  // The AI sometimes double-escapes newlines ("step 1.\nstep 2."), turning
  // them into literal backslash-n text; normalize those to real newlines.
  const text = String(instructions || "").replace(/\\n/g, "\n").trim();
  if (!text) return [];
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const numbered = lines.filter((l) => /^\s*(step\s*\d+\s*[:.)]|\d+\s*[.)])\s*/i.test(l));
  if (numbered.length >= 2) {
    return lines
      .filter((l) => /^\s*(step\s*\d+\s*[:.)]|\d+\s*[.)])\s*/i.test(l))
      .map((l) => l.replace(/^\s*(step\s*\d+\s*[:.)]|\d+\s*[.)])\s*/i, ""));
  }
  return lines;
}

/* ---------- Cooking Mode ---------- */

/** Open Cooking Mode for the currently selected recipe (appState.recipes). */
function openCookingMode(recipeData) {
  const recipe = recipeData.recipe || {};
  cooking.steps = parseInstructionSteps(recipe.instructions);
  cooking.checked = new Set();

  document.getElementById("cookingTitle").textContent = recipe.name || "Unnamed recipe";
  renderCookingTime(recipeData, "cookingTime", "cookingTimeValue");
  renderCookingChecklist(recipeData);
  renderCookingMissing(recipeData);
  renderCookingAllSteps();

  // Reset the save section for a fresh cooking session.
  stopCompletionCamera();
  cooking.blob = null;
  document.getElementById("completionPhotoWrap").classList.add("d-none");
  document.getElementById("completionCameraSection").classList.add("d-none");
  const input = document.getElementById("completedPhotoInput");
  if (input) input.value = "";
  const note = document.getElementById("dishNoteInput");
  if (note) note.value = "";
  const saveBtn = document.getElementById("saveCompletedDishBtn");
  if (saveBtn) saveBtn.disabled = true;
  const journalBtn = document.getElementById("viewJournalBtn");
  if (journalBtn) journalBtn.disabled = !dishState.dishes.length;

  ui.showStep(7);
}

/** "You may need to buy" reminder inside Cooking Mode. */
function renderCookingMissing(recipeData) {
  const missing = recipeData.missing_ingredients || [];
  const wrap = document.getElementById("cookingMissingWrap");
  const list = document.getElementById("cookingMissingList");
  if (missing.length) {
    list.textContent = missing.join(", ");
    wrap.classList.remove("d-none");
  } else {
    wrap.classList.add("d-none");
  }
}

/** Render every instruction step in order; the user scrolls through them. */
function renderCookingAllSteps() {
  const ol = document.getElementById("cookingAllSteps");
  const emptyMsg = document.getElementById("cookingStepsEmpty");
  const count = document.getElementById("cookingStepsCount");
  ol.innerHTML = "";
  cooking.steps.forEach((s) => {
    const li = document.createElement("li");
    li.textContent = s;
    ol.appendChild(li);
  });
  if (emptyMsg) emptyMsg.hidden = cooking.steps.length > 0;
  if (count) {
    count.textContent = cooking.steps.length
      ? `${cooking.steps.length} step${cooking.steps.length === 1 ? "" : "s"}`
      : "";
  }
}

function renderCookingTime(recipeData, wrapId, valueId) {
  // Rendered only when the backend/AI provides a time — never invented.
  const time = recipeData && (recipeData.recipe.cooking_time || recipeData.cooking_time);
  const wrap = document.getElementById(wrapId);
  if (time) {
    document.getElementById(valueId).textContent = String(time);
    wrap.classList.remove("d-none");
  } else {
    wrap.classList.add("d-none");
  }
}

function renderCookingChecklist(recipeData) {
  const wrap = document.getElementById("cookingChecklist");
  const required = (recipeData.recipe && recipeData.recipe.required_ingredients) || [];
  wrap.innerHTML = "";
  required.forEach((name, i) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "check-item text-start";
    item.dataset.checkIndex = i;
    item.innerHTML = `<i class="bi bi-circle" aria-hidden="true"></i><span>${escapeHtml(name)}</span>`;
    wrap.appendChild(item);
  });
}

function toggleChecklistItem(index) {
  if (cooking.checked.has(index)) {
    cooking.checked.delete(index);
  } else {
    cooking.checked.add(index);
  }
  const item = document.querySelector(`#cookingChecklist [data-check-index="${index}"]`);
  if (item) {
    item.classList.toggle("checked", cooking.checked.has(index));
    const icon = item.querySelector(".bi");
    icon.className = cooking.checked.has(index) ? "bi bi-check-circle-fill" : "bi bi-circle";
  }
}

/* ---------- Cooking Completed (save section lives in the cooking view) ---------- */

function startCompletionCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    ui.showToast("Camera is not supported by this browser. Use “Upload from Gallery” instead.", "error", 7000);
    return;
  }
  document.getElementById("completionCameraSection").classList.remove("d-none");
  navigator.mediaDevices
    .getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false })
    .then((stream) => {
      cooking.stream = stream;
      document.getElementById("completionVideo").srcObject = stream;
    })
    .catch(() => {
      stopCompletionCamera();
      ui.showToast("Camera is unavailable on this device. Use “Upload from Gallery” instead.", "error", 7000);
    });
}

function stopCompletionCamera() {
  if (cooking.stream) {
    cooking.stream.getTracks().forEach((t) => t.stop());
    cooking.stream = null;
    document.getElementById("completionVideo").srcObject = null;
  }
}

function completionCapture() {
  const video = document.getElementById("completionVideo");
  if (!cooking.stream || !video.videoWidth) {
    ui.showToast("Camera is not ready yet — try again in a moment.", "info");
    return;
  }
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d").drawImage(video, 0, 0);
  canvas.toBlob((blob) => {
    stopCompletionCamera();
    document.getElementById("completionCameraSection").classList.add("d-none");
    setCompletedPhoto(blob);
  }, "image/png");
}

function completionGalleryFile(file) {
  if (!file) return;
  if (!ui.isValidImageFile(file)) {
    ui.showToast(`"${file.name}" has an unsupported type. Allowed: ${ALLOWED_EXTENSIONS.join(", ")}.`, "error");
    return;
  }
  setCompletedPhoto(file);
}

function setCompletedPhoto(blob) {
  cooking.blob = blob;
  document.getElementById("completedDishImg").src = URL.createObjectURL(blob);
  document.getElementById("completionPhotoWrap").classList.remove("d-none");
  document.getElementById("saveCompletedDishBtn").disabled = false;
}

function clearCompletedPhoto() {
  cooking.blob = null;
  document.getElementById("completedPhotoInput").value = "";
  document.getElementById("completionPhotoWrap").classList.add("d-none");
  document.getElementById("saveCompletedDishBtn").disabled = true;
}

/**
 * Save the completed dish: the user's own photo, plus the recipe they cooked.
 * Persisting goes through my-dishes.js saveDish (account or guest storage).
 */
async function saveCompletedDish() {
  if (!cooking.blob) {
    ui.showToast("Add a photo of your dish first.", "info");
    return;
  }
  const recipe = appState.recipes && appState.recipes.recipe;
  if (!recipe) {
    ui.showToast("No recipe to save — generate one first.", "error");
    return;
  }

  const btn = document.getElementById("saveCompletedDishBtn");
  const spinner = document.getElementById("saveCompletedSpinner");
  btn.disabled = true;
  spinner.classList.remove("d-none");

  let photo = null;
  try {
    const file = new File([cooking.blob], `dish-${Date.now()}.png`, { type: cooking.blob.type || "image/png" });
    photo = await compressImageFile(file);
  } catch (err) {
    btn.disabled = false;
    spinner.classList.add("d-none");
    ui.showToast("We couldn't save your dish. Please try again.", "error");
    return;
  }

  const noteEl = document.getElementById("dishNoteInput");
  const note = noteEl ? noteEl.value.trim() : "";

  const dish = {
    name: recipe.name,
    instructions: recipe.instructions,
    required_ingredients: recipe.required_ingredients || [],
    photo,
    note: note || undefined,
  };

  const ok = await saveDish(dish);

  btn.disabled = false;
  spinner.classList.add("d-none");

  if (ok) {
    document.getElementById("viewJournalBtn").disabled = false;
  }
}

/* ---------- Event wiring ---------- */

function wireCookingEvents() {
  document.getElementById("exitCookingBtn").addEventListener("click", () => ui.showStep(5));

  document.getElementById("cookingChecklist").addEventListener("click", (e) => {
    const item = e.target.closest("[data-check-index]");
    if (item) toggleChecklistItem(Number(item.dataset.checkIndex));
  });

  document.getElementById("completionCameraBtn").addEventListener("click", startCompletionCamera);
  document.getElementById("completionCloseCameraBtn").addEventListener("click", stopCompletionCamera);
  document.getElementById("completionCaptureBtn").addEventListener("click", completionCapture);
  document.getElementById("completionGalleryBtn").addEventListener("click", () => {
    stopCompletionCamera();
    document.getElementById("completedPhotoInput").click();
  });
  document.getElementById("completedPhotoInput").addEventListener("change", (e) => {
    completionGalleryFile(e.target.files && e.target.files[0]);
    e.target.value = "";
  });
  document.getElementById("replaceDishPhotoBtn").addEventListener("click", clearCompletedPhoto);
  document.getElementById("saveCompletedDishBtn").addEventListener("click", saveCompletedDish);
  document.getElementById("viewJournalBtn").addEventListener("click", openMyDishes);
  // "Maybe Later" skips saving and returns to the welcome (home) screen.
  document.getElementById("maybeLaterBtn").addEventListener("click", () => ui.showStep(0));
}

window.cooking = Object.assign({}, window.cooking, {
  wireCookingEvents,
  openCookingMode,
  parseInstructionSteps,
});
// The lexical `cooking` binding (const above) already carries
// openCookingMode via the object literal; guard against stale cached copies
// that predate a method by attaching it dynamically if missing.
if (typeof cooking.openCookingMode !== "function") {
  Object.defineProperty(cooking, "openCookingMode", {
    value: openCookingMode,
    configurable: true,
  });
}
if (typeof cooking.parseInstructionSteps !== "function") {
  Object.defineProperty(cooking, "parseInstructionSteps", {
    value: parseInstructionSteps,
    configurable: true,
  });
}
