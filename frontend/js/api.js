/* ==========================================================================
   COOK_Wan — api.js
   All Backend communication lives here. Endpoints, payloads and response
   field names match the existing Flask backend exactly (backend/routes/...,
   backend/services/...). No invented endpoints or fields.
   ========================================================================== */

/**
 * Base URL of the COOK_Wan Flask backend.
 * Default "" = same origin: frontend/dev_server.py serves the static files
 * AND proxies /api/* to the Flask backend on http://127.0.0.1:5000, so no
 * CORS is involved. If you ever serve the frontend standalone (cross-origin),
 * change this to e.g. "http://127.0.0.1:5000" (the backend must then send
 * CORS headers, which it currently does not).
 */
const API_BASE_URL = "";

/* Allowed image extensions — mirrors backend/config.py ALLOWED_EXTENSIONS. */
const ALLOWED_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp"];

/* Max upload request size — mirrors backend/config.py MAX_CONTENT_LENGTH (16 MB). */
const MAX_CONTENT_LENGTH_BYTES = 16 * 1024 * 1024;

/* ------------------------------------------------------------------ */
/* Safe storage wrappers                                                */
/* Browsers with "Tracking Prevention" or disabled site data throw on    */
/* ANY localStorage/sessionStorage access. These wrappers never throw.   */
/* ------------------------------------------------------------------ */

let storageWarningShown = false;

function storageAvailable(kind) {
  try {
    const s = window[kind];
    const probe = "__cookwan_probe__";
    s.setItem(probe, "1");
    s.removeItem(probe);
    return true;
  } catch (err) {
    return false;
  }
}

const HAS_LOCAL = storageAvailable("localStorage");
const HAS_SESSION = storageAvailable("sessionStorage");

function warnStorageBlocked() {
  if (storageWarningShown) return;
  storageWarningShown = true;
  if (typeof ui !== "undefined" && ui.showToast) {
    ui.showToast(
      "Your browser is blocking local storage, so saved dishes on this device " +
      "won't persist. Sign in to sync them to your account instead.",
      "error",
      8000
    );
  }
}

/** Safe localStorage read; returns null when blocked/unavailable. */
function safeLocalGet(key) {
  if (!HAS_LOCAL) return null;
  try {
    return localStorage.getItem(key);
  } catch (err) {
    warnStorageBlocked();
    return null;
  }
}

/** Safe localStorage write; returns true on success, false when blocked. */
function safeLocalSet(key, value) {
  if (!HAS_LOCAL) {
    warnStorageBlocked();
    return false;
  }
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    // Quota exceeded or blocked mid-session.
    warnStorageBlocked();
    return false;
  }
}

/** Safe localStorage remove. */
function safeLocalRemove(key) {
  if (!HAS_LOCAL) return;
  try {
    localStorage.removeItem(key);
  } catch (err) {
    /* ignore */
  }
}

/** Safe sessionStorage read; returns null when blocked/unavailable. */
function safeSessionGet(key) {
  if (!HAS_SESSION) return null;
  try {
    return sessionStorage.getItem(key);
  } catch (err) {
    return null;
  }
}

/** Safe sessionStorage write; returns true on success. */
function safeSessionSet(key, value) {
  if (!HAS_SESSION) return false;
  try {
    sessionStorage.setItem(key, value);
    return true;
  } catch (err) {
    return false;
  }
}

/** Safe sessionStorage remove. */
function safeSessionRemove(key) {
  if (!HAS_SESSION) return;
  try {
    sessionStorage.removeItem(key);
  } catch (err) {
    /* ignore */
  }
}

/**
 * POST /api/ingredients/upload — multipart/form-data, field name "images".
 * (Field name verified against backend/routes/ingredients.py:
 *  request.files.getlist("images").)
 *
 * @param {File[]} files
 * @returns {Promise<{ok:boolean,status:number,data:any}>}
 *   On success data = { upload_id, images: [{original_name, saved_path}] }.
 */
async function apiUploadImages(files) {
  const formData = new FormData();
  for (const file of files) {
    // NOTE: do NOT set Content-Type manually — the browser adds the boundary.
    formData.append("images", file, file.name);
  }
  return apiRequest(`${API_BASE_URL}/api/ingredients/upload`, {
    method: "POST",
    body: formData,
  });
}

/**
 * POST /api/ingredients/recognize
 * Body: {"upload_id": "..."}  ->  {"upload_id", "ingredients": [...]}
 */
async function apiRecognize(uploadId) {
  return apiPostJson("/api/ingredients/recognize", { upload_id: uploadId });
}

/**
 * POST /api/ingredients/confirm
 * Body: {"upload_id": "...", "ingredients": [...]}
 * -> {"upload_id", "confirmed_ingredients": [...]}
 */
async function apiConfirmIngredients(uploadId, ingredients) {
  return apiPostJson("/api/ingredients/confirm", {
    upload_id: uploadId,
    ingredients: ingredients,
  });
}

/**
 * POST /api/recipes/generate
 * Payload (backend accepts either):
 *   Recognition mode: { upload_id: "..." }
 *   Manual mode:      { ingredients: ["tomato", ...] }
 * Optional in both cases:
 *   excluded_recipes: ["<previous recipe name>", ...]  (regenerate feature)
 * -> { recipe: {name, instructions, required_ingredients},
 *      available_ingredients, missing_ingredients }
 */
async function apiGenerateRecipe(payload) {
  // Merge the accumulated exclusion list, if any, into whatever payload
  // the caller built (upload_id or ingredients mode).
  if (appState.excludedRecipes.length) {
    return apiPostJson("/api/recipes/generate", {
      ...payload,
      excluded_recipes: appState.excludedRecipes,
    });
  }
  return apiPostJson("/api/recipes/generate", payload);
}

/**
 * GET / — backend health check. Returns {"status": "..."} when running.
 */
async function apiHealthCheck() {
  return apiRequest(`${API_BASE_URL}/`, { method: "GET" });
}

/* ------------------------------------------------------------------ */
/* Low-level helpers                                                    */
/* ------------------------------------------------------------------ */

/** JSON POST wrapper. Body must be a plain object. */
function apiPostJson(path, body) {
  return apiRequest(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/**
 * Central fetch wrapper. Never throws for HTTP-level problems; resolves to
 * { ok, status, data } where data is the parsed JSON (or null when parsing
 * fails / no body). Network failures resolve to
 * { ok:false, status:0, data:{error:"..."} }.
 */
async function apiRequest(url, options = {}) {
  let response;
  try {
    response = await fetch(url, options);
  } catch (networkError) {
    // fetch only rejects on network-level failures (backend down, CORS block)
    return {
      ok: false,
      status: 0,
      data: { error: "Cannot reach the backend. Is the Flask server running on " + API_BASE_URL + " ?" },
    };
  }

  let data = null;
  if (response.status !== 204) {
    try {
      data = await response.json();
    } catch (parseError) {
      // e.g. Flask 413 HTML body when the request exceeds MAX_CONTENT_LENGTH
      if (response.status === 413) {
        data = {
          error:
            "Upload is too large. The backend allows up to " +
            Math.round(MAX_CONTENT_LENGTH_BYTES / (1024 * 1024)) +
            " MB per request.",
        };
      } else {
        data = { error: `Unexpected non-JSON response (HTTP ${response.status}).` };
      }
    }
  }

  if (!response.ok && data && !data.error) {
    data = { error: `Request failed with HTTP ${response.status}.` };
  }

  return { ok: response.ok, status: response.status, data };
}

/** Fetch raw bytes as a File (used for camera capture blobs). */
async function blobToFile(blob, filename) {
  return new File([blob], filename, { type: blob.type || "image/png" });
}
