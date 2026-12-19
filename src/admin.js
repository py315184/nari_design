import './style.css';
import { supabase, isSupabaseConfigured } from './supabase.js';
import {
  getBackendAuthUser,
  loadProfile,
  signOutUser,
  syncNavUI,
} from './account-store.js';

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_DIM = 1600;
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const FALLBACK_IMG_SVG =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#f5e6d3"/><text x="200" y="142" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="bold" fill="#8B1A4A">Image Not Found</text><text x="200" y="168" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#6b7280">Click Change Photo to re-upload</text></svg>'
  );

const adminSubtitle = document.getElementById('adminSubtitle');
const adminLogoutBtn = document.getElementById('adminLogoutBtn');
const adminGate = document.getElementById('adminGate');
const gateMessage = document.getElementById('gateMessage');
const adminContent = document.getElementById('adminContent');
const storageBadge = document.getElementById('storageBadge');
const storageHint = document.getElementById('storageHint');
const galleryCount = document.getElementById('galleryCount');
const diagnosticBanner = document.getElementById('diagnosticBanner');
const refreshGalleryBtn = document.getElementById('refreshGalleryBtn');
const gallerySearch = document.getElementById('gallerySearch');

const addWorkForm = document.getElementById('addWorkForm');
const dropZone = document.getElementById('dropZone');
const newImageFiles = document.getElementById('newImageFiles');
const selectedPreviews = document.getElementById('selectedPreviews');
const clearUploadBtn = document.getElementById('clearUploadBtn');
const newTitleInput = document.getElementById('newTitle');
const newDescInput = document.getElementById('newDesc');
const newImageUrlInput = document.getElementById('newImageUrl');
const addSubmitBtn = document.getElementById('addSubmitBtn');
const formStatus = document.getElementById('formStatus');
const adminWorkGrid = document.getElementById('adminWorkGrid');

const auditModal = document.getElementById('auditModal');
const auditModalImg = document.getElementById('auditModalImg');
const auditModalTitle = document.getElementById('auditModalTitle');
const auditModalDesc = document.getElementById('auditModalDesc');
const auditModalMeta = document.getElementById('auditModalMeta');
const auditModalClose = document.getElementById('auditModalClose');

let storageMode = 'api'; // 'api' | 'supabase'
let galleryItems = [];
let pendingFiles = []; // { file, previewUrl, suggestedTitle }
let activeFilter = '';

/* ────────────────────────────────────────
   HELPERS
──────────────────────────────────────── */
function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeImageUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return FALLBACK_IMG_SVG;
  if (trimmed.startsWith('/')) {
    return trimmed.startsWith('//') || trimmed.includes('\\') ? FALLBACK_IMG_SVG : trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? trimmed
      : FALLBACK_IMG_SVG;
  } catch {
    return FALLBACK_IMG_SVG;
  }
}

function isValidEditableImageUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 1000) return false;
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//') && !trimmed.includes('\\');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function titleFromFilename(filename) {
  const base = String(filename || '')
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return 'New Design';
  return base
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
    .slice(0, 120);
}

function imageSourceLabel(url) {
  const value = String(url || '');
  if (value.includes('/storage/v1/object/public/work-gallery/')) return 'Cloud Upload';
  if (value.startsWith('/uploads/')) return 'Uploaded';
  if (value.startsWith('/images/')) return 'Starter Image';
  if (/^https?:\/\//i.test(value)) return 'External URL';
  return 'Invalid URL';
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function setStatus(message, tone = 'neutral') {
  formStatus.textContent = message;
  formStatus.className = 'text-xs font-medium ';
  if (tone === 'error') formStatus.className += 'text-red-600';
  else if (tone === 'success') formStatus.className += 'text-green-700';
  else formStatus.className += 'text-gray-600';
}

function showDiagnostic(message) {
  if (!message) {
    diagnosticBanner.textContent = '';
    diagnosticBanner.classList.add('hidden');
    return;
  }
  diagnosticBanner.textContent = message;
  diagnosticBanner.classList.remove('hidden');
}

function setGalleryCount(count, brokenCount = 0) {
  const label = `${count} ${count === 1 ? 'design' : 'designs'}`;
  galleryCount.textContent = brokenCount > 0
    ? `${label} • ${brokenCount} broken image${brokenCount === 1 ? '' : 's'}`
    : label;
}

function validateImageFile(file) {
  if (!file) return 'No file selected.';
  if (!ALLOWED_MIMES.has(file.type)) {
    return `"${file.name}" is not a supported image (use JPG, PNG, WebP, or GIF).`;
  }
  if (file.size > MAX_FILE_BYTES) {
    return `"${file.name}" is ${formatBytes(file.size)} (max 8 MB).`;
  }
  return null;
}

async function optimizeImageFile(file) {
  // Keep GIFs untouched to preserve animation; skip small files
  if (file.type === 'image/gif' || file.size <= 350 * 1024) return file;

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const { naturalWidth: w, naturalHeight: h } = img;
      if (!w || !h) return resolve(file);

      const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(w, h));
      const targetW = Math.max(1, Math.round(w * scale));
      const targetH = Math.max(1, Math.round(h * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(file);

      ctx.drawImage(img, 0, 0, targetW, targetH);

      const targetMime = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
      const targetExt = targetMime === 'image/webp' ? 'webp' : 'jpg';
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) return resolve(file);
          const cleanName = file.name.replace(/\.[^.]+$/, '') || 'design';
          resolve(new File([blob], `${cleanName}.${targetExt}`, { type: targetMime }));
        },
        targetMime,
        0.85
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

function getSupabaseStoragePathFromUrl(publicUrl) {
  const marker = '/storage/v1/object/public/work-gallery/';
  const value = String(publicUrl || '');
  const idx = value.indexOf(marker);
  if (idx === -1) return null;
  const rawPath = value.slice(idx + marker.length).split('?')[0];
  if (!rawPath || rawPath.includes('..')) return null;
  try {
    return decodeURIComponent(rawPath);
  } catch {
    return null;
  }
}

/* ────────────────────────────────────────
   API & SUPABASE DATA LAYER
──────────────────────────────────────── */
async function uploadImageFile(rawFile) {
  const validationError = validateImageFile(rawFile);
  if (validationError) throw new Error(validationError);

  const file = await optimizeImageFile(rawFile);

  if (storageMode === 'supabase' && isSupabaseConfigured) {
    const ext = file.type === 'image/png'
      ? 'png'
      : file.type === 'image/webp'
        ? 'webp'
        : file.type === 'image/gif'
          ? 'gif'
          : 'jpg';
    const uniqueName = `${crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`}.${ext}`;
    const objectPath = `gallery/${uniqueName}`;

    const { error: uploadError } = await supabase.storage
      .from('work-gallery')
      .upload(objectPath, file, {
        contentType: file.type,
        cacheControl: '3600',
        upsert: false,
      });

    if (uploadError) {
      throw new Error(`Supabase upload failed: ${uploadError.message}`);
    }

    const { data } = supabase.storage.from('work-gallery').getPublicUrl(objectPath);
    if (!data?.publicUrl) {
      throw new Error('Image uploaded, but Supabase did not return a public URL.');
    }
    return data.publicUrl;
  }

  const res = await fetch('/api/upload', {
    method: 'POST',
    headers: { 'Content-Type': file.type },
    body: file,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.url) {
    throw new Error(data.error || `Upload failed (HTTP ${res.status}). Make sure the backend server (npm run server) is running.`);
  }
  return data.url;
}

async function cleanupSupabaseImageIfUnused(oldUrl, currentItems) {
  if (storageMode !== 'supabase' || !isSupabaseConfigured) return;
  const objectPath = getSupabaseStoragePathFromUrl(oldUrl);
  if (!objectPath) return;
  const stillUsed = currentItems.some((item) => item.image === oldUrl);
  if (stillUsed) return;
  try {
    await supabase.storage.from('work-gallery').remove([objectPath]);
  } catch {
    // Non-fatal cleanup error
  }
}

async function fetchWorkItems() {
  if (storageMode === 'supabase' && isSupabaseConfigured) {
    const { data, error } = await supabase
      .from('work_gallery')
      .select('id, title, image, description, sort_order')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });

    if (error) {
      throw new Error(`Supabase query failed: ${error.message}. Make sure supabase/schema.sql has been run in your Supabase SQL Editor.`);
    }
    return Array.isArray(data) ? data : [];
  }

  const res = await fetch('/api/work');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to reach /api/work (HTTP ${res.status}). Make sure the backend server (npm run server) is running.`);
  }
  if (data.storage === 'supabase-api') {
    storageBadge.textContent = 'Supabase Cloud';
    storageHint.textContent = 'Photos upload to work-gallery bucket via server API & sync live everywhere.';
    try { localStorage.setItem('nari_gallery_source', 'supabase'); } catch { /* ignore */ }
  }
  return Array.isArray(data.items) ? data.items : [];
}

async function createWorkItem(payload) {
  if (storageMode === 'supabase' && isSupabaseConfigured) {
    const nextOrder = galleryItems.reduce((max, item) => Math.max(max, Number(item.sort_order) || 0), -1) + 1;
    const { error } = await supabase.from('work_gallery').insert({
      title: payload.title,
      image: payload.image,
      description: payload.description || '',
      sort_order: nextOrder,
    });
    if (error) throw new Error(`Supabase insert failed: ${error.message}`);
    return;
  }

  const res = await fetch('/api/work', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to add item (HTTP ${res.status}).`);
  }
}

async function updateWorkItem(id, payload) {
  if (storageMode === 'supabase' && isSupabaseConfigured) {
    const { data, error } = await supabase
      .from('work_gallery')
      .update(payload)
      .eq('id', Number(id))
      .select('id');
    if (error) throw new Error(`Supabase update failed: ${error.message}`);
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Could not update design (row missing or blocked by Supabase admin RLS policy).');
    }
    return;
  }

  const res = await fetch(`/api/work/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to save item (HTTP ${res.status}).`);
  }
}

async function deleteWorkItem(id) {
  if (storageMode === 'supabase' && isSupabaseConfigured) {
    const { data, error } = await supabase
      .from('work_gallery')
      .delete()
      .eq('id', Number(id))
      .select('id');
    if (error) throw new Error(`Supabase delete failed: ${error.message}`);
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Could not delete design (row missing or blocked by Supabase admin RLS policy).');
    }
    return;
  }

  const res = await fetch(`/api/work/${id}`, { method: 'DELETE' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to delete item (HTTP ${res.status}).`);
  }
}

async function loadWorkItems() {
  try {
    showDiagnostic('');
    const items = await fetchWorkItems();
    galleryItems = items;
    setGalleryCount(items.length);
    renderWorkGrid(items);
  } catch (err) {
    showDiagnostic(err.message || 'Unable to load gallery items.');
    adminWorkGrid.innerHTML = '';
    setGalleryCount(0);
  }
}

/* ────────────────────────────────────────
   MULTI-PHOTO UPLOAD SELECTION UI
──────────────────────────────────────── */
function clearPendingFiles() {
  pendingFiles.forEach((entry) => URL.revokeObjectURL(entry.previewUrl));
  pendingFiles = [];
  newImageFiles.value = '';
  renderSelectedPreviews();
}

function addSelectedFiles(fileList) {
  const incoming = Array.from(fileList || []);
  if (!incoming.length) return;

  const errors = [];
  incoming.forEach((file) => {
    const err = validateImageFile(file);
    if (err) {
      errors.push(err);
      return;
    }
    pendingFiles.push({
      file,
      previewUrl: URL.createObjectURL(file),
      suggestedTitle: titleFromFilename(file.name),
    });
  });

  if (pendingFiles.length === 1 && !newTitleInput.value.trim()) {
    newTitleInput.value = pendingFiles[0].suggestedTitle;
  }

  if (errors.length) {
    setStatus(errors[0], 'error');
  } else {
    setStatus(`${pendingFiles.length} photo${pendingFiles.length === 1 ? '' : 's'} ready to upload.`, 'neutral');
  }

  renderSelectedPreviews();
}

function renderSelectedPreviews() {
  const count = pendingFiles.length;
  clearUploadBtn.classList.toggle('hidden', count === 0);
  selectedPreviews.classList.toggle('hidden', count === 0);

  if (count > 1) {
    addSubmitBtn.textContent = `+ Upload & Add ${count} Designs`;
  } else {
    addSubmitBtn.textContent = '+ Upload & Add to Our Work';
  }

  if (count === 0) {
    selectedPreviews.innerHTML = '';
    return;
  }

  selectedPreviews.innerHTML = pendingFiles.map((entry, idx) => `
    <div class="relative rounded-lg overflow-hidden border border-gold/70 bg-gray-100 shadow-sm">
      <div class="aspect-[4/3] overflow-hidden">
        <img src="${escHtml(entry.previewUrl)}" alt="${escHtml(entry.suggestedTitle)}" class="w-full h-full object-cover">
      </div>
      <button type="button" data-remove-idx="${idx}" aria-label="Remove photo"
              class="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 text-white text-xs font-bold flex items-center justify-center cursor-pointer border-none hover:bg-red-600">
        ✕
      </button>
      <div class="p-1.5 bg-white">
        <p class="text-[11px] font-semibold text-crimson truncate">${escHtml(entry.suggestedTitle)}</p>
        <p class="text-[10px] text-gray-400">${escHtml(formatBytes(entry.file.size))}</p>
      </div>
    </div>
  `).join('');

  selectedPreviews.querySelectorAll('[data-remove-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-remove-idx'));
      const [removed] = pendingFiles.splice(idx, 1);
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      renderSelectedPreviews();
      if (pendingFiles.length === 0) setStatus('');
    });
  });
}

newImageFiles?.addEventListener('change', (e) => {
  addSelectedFiles(e.target.files);
  newImageFiles.value = '';
});

clearUploadBtn?.addEventListener('click', () => {
  clearPendingFiles();
  setStatus('');
});

['dragenter', 'dragover'].forEach((evtName) => {
  dropZone?.addEventListener(evtName, (e) => {
    e.preventDefault();
    dropZone.classList.add('border-crimson', 'bg-crimson/10');
  });
});

['dragleave', 'drop'].forEach((evtName) => {
  dropZone?.addEventListener(evtName, (e) => {
    e.preventDefault();
    dropZone.classList.remove('border-crimson', 'bg-crimson/10');
  });
});

dropZone?.addEventListener('drop', (e) => {
  const files = e.dataTransfer?.files;
  if (files?.length) addSelectedFiles(files);
});

/* ────────────────────────────────────────
   AUDIT LIGHTBOX MODAL
──────────────────────────────────────── */
function openAuditModal(item, imgSrc) {
  auditModalImg.src = safeImageUrl(imgSrc || item.image);
  auditModalImg.alt = item.title || 'Design preview';
  auditModalTitle.textContent = item.title || 'Untitled';
  auditModalDesc.textContent = item.description || 'No description';
  auditModalMeta.textContent = `${imageSourceLabel(item.image)} • ID #${item.id}`;
  auditModal.classList.remove('hidden');
}

function closeAuditModal() {
  auditModal.classList.add('hidden');
  auditModalImg.src = '';
}

auditModalClose?.addEventListener('click', closeAuditModal);
auditModal?.addEventListener('click', (e) => {
  if (e.target === auditModal) closeAuditModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !auditModal.classList.contains('hidden')) {
    closeAuditModal();
  }
});

/* ────────────────────────────────────────
   GALLERY GRID RENDER & ACTIONS
──────────────────────────────────────── */
async function swapGalleryOrder(indexA, indexB) {
  if (indexA < 0 || indexB < 0 || indexA >= galleryItems.length || indexB >= galleryItems.length) {
    return;
  }
  const reordered = [...galleryItems];
  const [moved] = reordered.splice(indexA, 1);
  reordered.splice(indexB, 0, moved);

  showDiagnostic('');
  setStatus('Reordering gallery...', 'neutral');
  try {
    // Only update items whose sort_order actually changes
    const updates = [];
    reordered.forEach((item, idx) => {
      if (Number(item.sort_order) !== idx) {
        updates.push(updateWorkItem(item.id, { sort_order: idx }));
      }
    });
    await Promise.all(updates);
    await loadWorkItems();
    setStatus('Order updated.', 'success');
    setTimeout(() => setStatus(''), 1800);
  } catch (err) {
    setStatus(err.message || 'Failed to reorder items.', 'error');
    showDiagnostic(err.message || 'Failed to reorder items.');
  }
}

function renderWorkGrid(items) {
  const query = activeFilter.trim().toLowerCase();
  const visibleItems = query
    ? items.filter((item) =>
        `${item.title || ''} ${item.description || ''}`.toLowerCase().includes(query)
      )
    : items;

  if (!items.length) {
    adminWorkGrid.innerHTML =
      '<div class="col-span-full bg-white rounded-xl border border-dashed border-crimson/30 p-8 text-center text-sm text-gray-500">No designs in the gallery yet. Upload your first photo above!</div>';
    return;
  }

  if (!visibleItems.length) {
    adminWorkGrid.innerHTML =
      '<p class="col-span-full text-sm text-gray-500 py-4">No designs match your search filter.</p>';
    return;
  }

  adminWorkGrid.innerHTML = visibleItems.map((item) => {
    const realIndex = items.findIndex((it) => Number(it.id) === Number(item.id));
    const isFirst = realIndex === 0;
    const isLast = realIndex === items.length - 1;
    const sourceBadge = imageSourceLabel(item.image);
    const displayUrl = safeImageUrl(item.image);

    return `
      <div class="work-card bg-white rounded-xl border border-gold/60 overflow-hidden shadow-sm flex flex-col transition-shadow hover:shadow-md" data-id="${escHtml(item.id)}">
        <div class="relative aspect-[4/3] bg-gray-100 overflow-hidden group">
          <img src="${escHtml(displayUrl)}" alt="${escHtml(item.title)}"
               class="card-img w-full h-full object-cover cursor-zoom-in">
          <span class="source-badge absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-black/65 text-white">
            ${escHtml(sourceBadge)}
          </span>
          <span class="dirty-badge hidden absolute top-2 right-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-400 text-crimson-dark shadow">
            Unsaved
          </span>
          <label class="absolute bottom-2 right-2 px-2.5 py-1 rounded-full bg-white/95 text-crimson text-[11px] font-semibold shadow cursor-pointer hover:bg-gold hover:text-crimson-dark transition-colors">
            Change Photo
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" class="replace-file-input sr-only">
          </label>
        </div>

        <div class="p-4 flex-1 flex flex-col gap-2.5">
          <input type="text" maxlength="120" class="edit-title px-3 py-1.5 rounded-lg border border-gray-200 text-sm font-semibold text-crimson focus:outline-none focus:border-crimson"
                 value="${escHtml(item.title)}" placeholder="Design title">
          <input type="text" maxlength="500" class="edit-desc px-3 py-1.5 rounded-lg border border-gray-200 text-xs text-gray-600 focus:outline-none focus:border-crimson"
                 placeholder="Short description (optional)" value="${escHtml(item.description || '')}">

          <details class="text-[11px] text-gray-400">
            <summary class="cursor-pointer select-none hover:text-crimson">Advanced: Edit image path / URL</summary>
            <input type="text" maxlength="1000" class="edit-image mt-1.5 w-full px-2.5 py-1.5 rounded border border-gray-200 text-[11px] text-gray-600 focus:outline-none focus:border-crimson"
                   value="${escHtml(item.image)}">
          </details>

          <p class="card-status text-[11px] font-medium min-h-[16px] text-gray-500"></p>

          <div class="flex items-center justify-between gap-2 pt-2 border-t border-gray-100">
            <div class="flex items-center gap-1">
              <button type="button" class="move-prev-btn px-2 py-1 rounded border border-gray-200 text-xs text-gray-600 hover:bg-gray-100 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer bg-white"
                      title="Move earlier" ${isFirst ? 'disabled' : ''}>←</button>
              <button type="button" class="move-next-btn px-2 py-1 rounded border border-gray-200 text-xs text-gray-600 hover:bg-gray-100 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer bg-white"
                      title="Move later" ${isLast ? 'disabled' : ''}>→</button>
            </div>
            <div class="flex items-center gap-1.5">
              <button type="button" class="save-btn px-3.5 py-1.5 rounded-full bg-sidebar text-white text-xs font-semibold cursor-pointer border-none hover:opacity-90 disabled:opacity-60">
                Save
              </button>
              <button type="button" class="delete-btn px-3 py-1.5 rounded-full bg-red-600 text-white text-xs font-semibold cursor-pointer border-none hover:bg-red-700 disabled:opacity-60">
                Delete
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  let brokenCount = 0;

  adminWorkGrid.querySelectorAll('.work-card').forEach((card) => {
    const id = card.getAttribute('data-id');
    const item = items.find((it) => String(it.id) === String(id));
    if (!item) return;

    const realIndex = items.findIndex((it) => Number(it.id) === Number(item.id));
    const imgEl = card.querySelector('.card-img');
    const sourceBadgeEl = card.querySelector('.source-badge');
    const dirtyBadge = card.querySelector('.dirty-badge');
    const titleInput = card.querySelector('.edit-title');
    const descInput = card.querySelector('.edit-desc');
    const imageInput = card.querySelector('.edit-image');
    const replaceInput = card.querySelector('.replace-file-input');
    const cardStatus = card.querySelector('.card-status');
    const saveBtn = card.querySelector('.save-btn');
    const deleteBtn = card.querySelector('.delete-btn');
    const movePrevBtn = card.querySelector('.move-prev-btn');
    const moveNextBtn = card.querySelector('.move-next-btn');

    let stagedFile = null;
    let stagedPreviewUrl = null;

    function setCardStatus(msg, tone = 'neutral') {
      cardStatus.textContent = msg;
      cardStatus.className = 'card-status text-[11px] font-medium min-h-[16px] ';
      if (tone === 'error') cardStatus.className += 'text-red-600';
      else if (tone === 'success') cardStatus.className += 'text-green-700';
      else cardStatus.className += 'text-gray-500';
    }

    function markDirty() {
      const dirty =
        Boolean(stagedFile) ||
        titleInput.value.trim() !== String(item.title || '').trim() ||
        descInput.value.trim() !== String(item.description || '').trim() ||
        imageInput.value.trim() !== String(item.image || '').trim();
      dirtyBadge.classList.toggle('hidden', !dirty);
      card.classList.toggle('border-amber-400', dirty);
      card.classList.toggle('border-gold/60', !dirty);
    }

    imgEl.addEventListener('error', () => {
      if (imgEl.dataset.fallbackApplied) return;
      imgEl.dataset.fallbackApplied = '1';
      imgEl.src = FALLBACK_IMG_SVG;
      sourceBadgeEl.textContent = 'Broken Image';
      sourceBadgeEl.classList.remove('bg-black/65');
      sourceBadgeEl.classList.add('bg-red-600');
      brokenCount += 1;
      setGalleryCount(items.length, brokenCount);
    });

    imgEl.addEventListener('click', () => {
      openAuditModal(item, stagedPreviewUrl || imageInput.value.trim());
    });

    titleInput.addEventListener('input', markDirty);
    descInput.addEventListener('input', markDirty);
    imageInput.addEventListener('input', markDirty);

    replaceInput.addEventListener('change', () => {
      const file = replaceInput.files?.[0];
      replaceInput.value = '';
      if (!file) return;
      const err = validateImageFile(file);
      if (err) {
        setCardStatus(err, 'error');
        return;
      }
      if (stagedPreviewUrl) URL.revokeObjectURL(stagedPreviewUrl);
      stagedFile = file;
      stagedPreviewUrl = URL.createObjectURL(file);
      delete imgEl.dataset.fallbackApplied;
      imgEl.src = stagedPreviewUrl;
      sourceBadgeEl.textContent = 'New Photo Ready';
      sourceBadgeEl.classList.remove('bg-red-600');
      sourceBadgeEl.classList.add('bg-amber-600');
      setCardStatus('New photo staged — click Save to apply.', 'neutral');
      markDirty();
    });

    movePrevBtn?.addEventListener('click', () => swapGalleryOrder(realIndex, realIndex - 1));
    moveNextBtn?.addEventListener('click', () => swapGalleryOrder(realIndex, realIndex + 1));

    saveBtn.addEventListener('click', async () => {
      const title = titleInput.value.trim();
      const description = descInput.value.trim();
      let image = imageInput.value.trim();

      if (!title) {
        setCardStatus('Title cannot be empty.', 'error');
        titleInput.focus();
        return;
      }

      saveBtn.disabled = true;
      deleteBtn.disabled = true;
      saveBtn.textContent = stagedFile ? 'Uploading...' : 'Saving...';
      setCardStatus(stagedFile ? 'Uploading replacement photo...' : 'Saving changes...', 'neutral');

      try {
        const oldImage = item.image;
        if (stagedFile) {
          image = await uploadImageFile(stagedFile);
        }
        if (!isValidEditableImageUrl(image)) {
          throw new Error('Please upload a valid photo or enter a valid http(s) / relative image URL.');
        }

        await updateWorkItem(id, { title, image, description });

        if (stagedPreviewUrl) {
          URL.revokeObjectURL(stagedPreviewUrl);
          stagedPreviewUrl = null;
        }
        stagedFile = null;

        item.title = title;
        item.image = image;
        item.description = description;
        imageInput.value = image;
        delete imgEl.dataset.fallbackApplied;
        imgEl.src = safeImageUrl(image);
        sourceBadgeEl.textContent = imageSourceLabel(image);
        sourceBadgeEl.className = 'source-badge absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-black/65 text-white';
        markDirty();
        setCardStatus('Saved ✓', 'success');

        if (oldImage !== image) {
          await cleanupSupabaseImageIfUnused(oldImage, galleryItems);
        }
      } catch (err) {
        setCardStatus(err.message || 'Failed to save changes.', 'error');
      } finally {
        saveBtn.disabled = false;
        deleteBtn.disabled = false;
        saveBtn.textContent = 'Save';
      }
    });

    deleteBtn.addEventListener('click', async () => {
      const confirmed = window.confirm(`Delete "${item.title}" from Our Work?`);
      if (!confirmed) return;

      saveBtn.disabled = true;
      deleteBtn.disabled = true;
      deleteBtn.textContent = 'Deleting...';
      setCardStatus('Deleting...', 'neutral');

      try {
        const oldImage = item.image;
        await deleteWorkItem(id);
        const remaining = galleryItems.filter((it) => String(it.id) !== String(id));
        await cleanupSupabaseImageIfUnused(oldImage, remaining);
        await loadWorkItems();
        setStatus(`Deleted "${item.title}".`, 'success');
        setTimeout(() => setStatus(''), 2200);
      } catch (err) {
        setCardStatus(err.message || 'Failed to delete item.', 'error');
        saveBtn.disabled = false;
        deleteBtn.disabled = false;
        deleteBtn.textContent = 'Delete';
      }
    });
  });

  setGalleryCount(items.length, brokenCount);
}

/* ────────────────────────────────────────
   FORM & FILTER HANDLERS
──────────────────────────────────────── */
addWorkForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const baseTitle = newTitleInput.value.trim();
  const description = newDescInput.value.trim();
  const fallbackUrl = newImageUrlInput.value.trim();

  if (!pendingFiles.length && !fallbackUrl) {
    setStatus('Please pick or drop at least one photo to upload.', 'error');
    return;
  }

  addSubmitBtn.disabled = true;
  showDiagnostic('');

  try {
    if (pendingFiles.length > 0) {
      const total = pendingFiles.length;
      for (let i = 0; i < total; i += 1) {
        const entry = pendingFiles[i];
        setStatus(`Uploading photo ${i + 1} of ${total}...`, 'neutral');
        const uploadedUrl = await uploadImageFile(entry.file);
        const itemTitle = total === 1
          ? (baseTitle || entry.suggestedTitle)
          : entry.suggestedTitle;
        await createWorkItem({
          title: itemTitle,
          image: uploadedUrl,
          description,
        });
      }

      clearPendingFiles();
      newTitleInput.value = '';
      newDescInput.value = '';
      newImageUrlInput.value = '';
      setStatus(
        total === 1
          ? 'Photo uploaded and added to Our Work ✓'
          : `${total} photos uploaded and added to Our Work ✓`,
        'success'
      );
      await loadWorkItems();
      setTimeout(() => setStatus(''), 3000);
    } else {
      if (!isValidEditableImageUrl(fallbackUrl)) {
        setStatus('Please enter a valid http(s) or relative image URL.', 'error');
        return;
      }
      if (!baseTitle) {
        setStatus('Please enter a design title.', 'error');
        newTitleInput.focus();
        return;
      }
      setStatus('Adding design...', 'neutral');
      await createWorkItem({ title: baseTitle, image: fallbackUrl, description });
      newTitleInput.value = '';
      newDescInput.value = '';
      newImageUrlInput.value = '';
      setStatus('Added to Our Work ✓', 'success');
      await loadWorkItems();
      setTimeout(() => setStatus(''), 2500);
    }
  } catch (err) {
    setStatus(err.message || 'Failed to upload design.', 'error');
    showDiagnostic(err.message || 'Failed to upload design.');
  } finally {
    addSubmitBtn.disabled = false;
  }
});

gallerySearch?.addEventListener('input', () => {
  activeFilter = gallerySearch.value;
  renderWorkGrid(galleryItems);
});

refreshGalleryBtn?.addEventListener('click', () => {
  loadWorkItems();
});

adminLogoutBtn?.addEventListener('click', async () => {
  await signOutUser();
  window.location.href = '/account.html';
});

/* ────────────────────────────────────────
   INIT ADMIN
──────────────────────────────────────── */
async function initAdmin() {
  try {
    const [backendUser, profile] = await Promise.all([
      getBackendAuthUser(),
      loadProfile(),
    ]);

    syncNavUI(profile);
    // Keep Admin nav item visible on admin.html itself
    document.getElementById('nav-admin')?.classList.remove('hidden');
    document.getElementById('m-nav-admin')?.classList.remove('hidden');

    if (!profile.authenticated) {
      adminSubtitle.textContent = 'Not signed in';
      adminGate.classList.remove('hidden');
      return;
    }

    if (profile.role !== 'admin') {
      const identity = profile.phone || profile.email || 'Customer';
      adminSubtitle.textContent = `Signed in as ${identity} (not an admin)`;
      gateMessage.textContent =
        'Your account is verified, but it does not have admin privileges. Use an authorized admin WhatsApp number (ADMIN_PHONE_NUMBERS) or an admin Supabase profile.';
      adminGate.classList.remove('hidden');
      return;
    }

    const useSupabase = isSupabaseConfigured && profile.supabaseRole === 'admin';
    storageMode = useSupabase ? 'supabase' : 'api';

    try {
      localStorage.setItem('nari_gallery_source', storageMode);
    } catch {
      // ignore storage errors
    }

    const adminIdentity = backendUser?.fullPhone || profile.phone || profile.email || 'Admin';
    const authVia =
      profile.authProvider === 'both'
        ? 'WhatsApp + Supabase'
        : profile.authProvider === 'supabase'
          ? 'Supabase Email'
          : 'WhatsApp OTP';

    adminSubtitle.textContent = `Signed in as Admin (${adminIdentity}) • ${authVia}`;

    if (storageMode === 'supabase') {
      storageBadge.textContent = 'Supabase Cloud';
      storageHint.textContent = 'Photos upload to work-gallery bucket & sync live everywhere.';
    } else {
      storageBadge.textContent = 'Local Server';
      storageHint.textContent = isSupabaseConfigured
        ? 'Saving to local uploads/ & data/work-gallery.json. Sign in with Supabase Admin on Account page for cloud sync.'
        : 'Saving to local public/uploads/ & data/work-gallery.json.';
    }

    adminLogoutBtn.classList.remove('hidden');
    adminContent.classList.remove('hidden');
    await loadWorkItems();
  } catch (err) {
    adminSubtitle.textContent = 'Unable to verify admin session';
    gateMessage.textContent =
      err?.message || 'Make sure the backend server (npm run server) or Supabase is configured and refresh this page.';
    adminGate.classList.remove('hidden');
  }
}

initAdmin();
