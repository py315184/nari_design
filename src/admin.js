import './style.css';

const adminSubtitle = document.getElementById('adminSubtitle');
const adminLogoutBtn = document.getElementById('adminLogoutBtn');
const adminGate = document.getElementById('adminGate');
const gateMessage = document.getElementById('gateMessage');
const adminContent = document.getElementById('adminContent');
const addWorkForm = document.getElementById('addWorkForm');
const formStatus = document.getElementById('formStatus');
const adminWorkGrid = document.getElementById('adminWorkGrid');

function escHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function loadWorkItems() {
  const res = await fetch('/api/work');
  const data = await res.json();
  renderWorkGrid(data.items || []);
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

      const res = await fetch(`/api/work/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, image, description }),
      });
      if (res.ok) {
        btn.textContent = 'Saved ✓';
        setTimeout(() => { btn.textContent = 'Save'; }, 1500);
        loadWorkItems();
      }
    });
  });

  adminWorkGrid.querySelectorAll('.delete-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const card = btn.closest('[data-id]');
      const id = card.getAttribute('data-id');
      const res = await fetch(`/api/work/${id}`, { method: 'DELETE' });
      if (res.ok) {
        loadWorkItems();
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
  const res = await fetch('/api/work', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, image, description }),
  });

  if (res.ok) {
    addWorkForm.reset();
    formStatus.textContent = 'Added to Our Work!';
    setTimeout(() => { formStatus.textContent = ''; }, 2000);
    loadWorkItems();
  } else {
    const data = await res.json();
    formStatus.textContent = data.error || 'Failed to add item.';
  }
});

adminLogoutBtn?.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = '/login.html';
});

async function initAdmin() {
  try {
    const res = await fetch('/api/auth/me');
    if (!res.ok) {
      adminSubtitle.textContent = 'Not signed in';
      adminGate.classList.remove('hidden');
      return;
    }

    const data = await res.json();
    if (!data.authenticated || data.user?.role !== 'admin') {
      adminSubtitle.textContent = `Signed in as ${data.user?.fullPhone || 'Customer'} (not an admin)`;
      gateMessage.textContent = 'Your phone number is verified, but it is not listed in ADMIN_PHONE_NUMBERS in .env.';
      adminGate.classList.remove('hidden');
      return;
    }

    adminSubtitle.textContent = `Signed in as Admin (${data.user.fullPhone})`;
    adminLogoutBtn.classList.remove('hidden');
    adminContent.classList.remove('hidden');
    await loadWorkItems();
  } catch {
    adminSubtitle.textContent = 'Backend server unreachable';
    gateMessage.textContent = 'Start the backend server with `npm run server` and refresh this page.';
    adminGate.classList.remove('hidden');
  }
}

initAdmin();
