import './style.css';
import { supabase, isSupabaseConfigured } from './supabase.js';
import {
  getBackendAuthUser,
  loadProfile,
  signOutUser,
  syncNavUI,
} from './account-store.js';

const adminSubtitle = document.getElementById('adminSubtitle');
const adminLogoutBtn = document.getElementById('adminLogoutBtn');
const adminGate = document.getElementById('adminGate');
const gateMessage = document.getElementById('gateMessage');
const adminContent = document.getElementById('adminContent');
const addWorkForm = document.getElementById('addWorkForm');
const formStatus = document.getElementById('formStatus');
const adminWorkGrid = document.getElementById('adminWorkGrid');

let storageMode = 'api'; // 'api' | 'supabase'

function escHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function fetchWorkItems() {
  if (storageMode === 'supabase' && isSupabaseConfigured) {
    const { data, error } = await supabase
      .from('work_gallery')
      .select('id, title, image, description')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });
    if (!error && Array.isArray(data)) {
      return data;
    }
  }

  const res = await fetch('/api/work');
  if (!res.ok) throw new Error('Failed to load gallery items.');
  const data = await res.json();
  return data.items || [];
}

async function createWorkItem(payload) {
  if (storageMode === 'supabase' && isSupabaseConfigured) {
    const { error } = await supabase.from('work_gallery').insert(payload);
    if (error) throw new Error(error.message);
    return;
  }

  const res = await fetch('/api/work', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Failed to add item.');
  }
}

async function updateWorkItem(id, payload) {
  if (storageMode === 'supabase' && isSupabaseConfigured) {
    const { error } = await supabase
      .from('work_gallery')
      .update(payload)
      .eq('id', Number(id));
    if (error) throw new Error(error.message);
    return;
  }

  const res = await fetch(`/api/work/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Failed to save item.');
  }
}

async function deleteWorkItem(id) {
  if (storageMode === 'supabase' && isSupabaseConfigured) {
    const { error } = await supabase
      .from('work_gallery')
      .delete()
      .eq('id', Number(id));
    if (error) throw new Error(error.message);
    return;
  }

  const res = await fetch(`/api/work/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Failed to delete item.');
  }
}

async function loadWorkItems() {
  const items = await fetchWorkItems();
  renderWorkGrid(items);
}

function renderWorkGrid(items) {
  if (!items.length) {
    adminWorkGrid.innerHTML = '<p class="col-span-full text-sm text-gray-500">No designs yet. Add one above!</p>';
    return;
  }

  adminWorkGrid.innerHTML = items.map((item) => `
    <div class="bg-white rounded-xl border border-gold/50 overflow-hidden shadow-sm flex flex-col" data-id="${item.id}">
      <div class="aspect-[4/3] bg-gray-100 overflow-hidden">
        <img src="${escHtml(item.image)}" alt="${escHtml(item.title)}" class="w-full h-full object-cover">
      </div>
      <div class="p-4 flex-1 flex flex-col gap-2">
        <input type="text" class="edit-title px-3 py-1.5 rounded border border-gray-200 text-sm font-semibold text-crimson" value="${escHtml(item.title)}">
        <input type="text" class="edit-image px-3 py-1.5 rounded border border-gray-200 text-xs text-gray-600" value="${escHtml(item.image)}">
        <input type="text" class="edit-desc px-3 py-1.5 rounded border border-gray-200 text-xs text-gray-600" placeholder="Description" value="${escHtml(item.description || '')}">
        <div class="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-gray-100">
          <button type="button" class="save-btn px-4 py-1.5 rounded-full bg-sidebar text-white text-xs font-semibold cursor-pointer border-none hover:opacity-90">
            Save
          </button>
          <button type="button" class="delete-btn px-4 py-1.5 rounded-full bg-red-600 text-white text-xs font-semibold cursor-pointer border-none hover:bg-red-700">
            Delete
          </button>
        </div>
      </div>
    </div>
  `).join('');

  adminWorkGrid.querySelectorAll('.save-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const card = btn.closest('[data-id]');
      const id = card.getAttribute('data-id');
      const title = card.querySelector('.edit-title').value.trim();
      const image = card.querySelector('.edit-image').value.trim();
      const description = card.querySelector('.edit-desc').value.trim();

      try {
        await updateWorkItem(id, { title, image, description });
        btn.textContent = 'Saved ✓';
        setTimeout(() => { btn.textContent = 'Save'; }, 1500);
        await loadWorkItems();
      } catch (err) {
        formStatus.textContent = err.message;
      }
    });
  });

  adminWorkGrid.querySelectorAll('.delete-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const card = btn.closest('[data-id]');
      const id = card.getAttribute('data-id');
      try {
        await deleteWorkItem(id);
        await loadWorkItems();
      } catch (err) {
        formStatus.textContent = err.message;
      }
    });
  });
}

addWorkForm?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = document.getElementById('newTitle').value.trim();
  const image = document.getElementById('newImage').value.trim();
  const description = document.getElementById('newDesc').value.trim();

  formStatus.textContent = 'Saving...';
  try {
    await createWorkItem({ title, image, description });
    addWorkForm.reset();
    formStatus.textContent = 'Added to Our Work!';
    setTimeout(() => { formStatus.textContent = ''; }, 2000);
    await loadWorkItems();
  } catch (err) {
    formStatus.textContent = err.message || 'Failed to add item.';
  }
});

adminLogoutBtn?.addEventListener('click', async () => {
  await signOutUser();
  window.location.href = '/account.html';
});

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
      gateMessage.textContent = 'Your account is verified, but it does not have admin privileges. Use an authorized admin WhatsApp number (ADMIN_PHONE_NUMBERS) or an admin Supabase profile.';
      adminGate.classList.remove('hidden');
      return;
    }

    storageMode = backendUser?.role === 'admin' ? 'api' : 'supabase';
    const adminIdentity = backendUser?.fullPhone || profile.phone || profile.email || 'Admin';
    adminSubtitle.textContent = `Signed in as Admin (${adminIdentity})`;
    adminLogoutBtn.classList.remove('hidden');
    adminContent.classList.remove('hidden');
    await loadWorkItems();
  } catch {
    adminSubtitle.textContent = 'Unable to verify admin session';
    gateMessage.textContent = 'Make sure the backend server (`npm run server`) or Supabase is configured and refresh this page.';
    adminGate.classList.remove('hidden');
  }
}

initAdmin();
