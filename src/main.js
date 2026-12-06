// ═══════════════════════════════════════════════════════════
//   नारी DESIGNS — main.js
//   Vite entry point: imports CSS + gallery data + logic
// ═══════════════════════════════════════════════════════════
import './style.css';
import { workGallery } from './work-data.js';
import { loadProfile, getInitials } from './account-store.js';

'use strict';

/* ────────────────────────────────────────
   DOM REFERENCES
──────────────────────────────────────── */
const galleryGrid  = document.getElementById('galleryGrid');
const lightbox     = document.getElementById('lightbox');
const lbImg        = document.getElementById('lbImg');
const lbTitle      = document.getElementById('lbTitle');
const lbDesc       = document.getElementById('lbDesc');
const lbClose      = document.getElementById('lbClose');
const lbPrev       = document.getElementById('lbPrev');
const lbNext       = document.getElementById('lbNext');

let currentIndex = 0;
let activeGallery = [...workGallery];

/* ────────────────────────────────────────
   SMOOTH SCROLL & NAVIGATION
──────────────────────────────────────── */
document.querySelectorAll('.sb-link, .mob-link').forEach(link => {
  link.addEventListener('click', function (e) {
    const id = this.getAttribute('data-target');
    if (!id) return;
    const el = document.getElementById(id);
    if (el) {
      e.preventDefault();
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
});

document.querySelectorAll('a[href^="#"]:not(.sb-link):not(.mob-link)').forEach(a => {
  a.addEventListener('click', function (e) {
    const href = this.getAttribute('href');
    if (href && href.length > 1) {
      const target = document.querySelector(href);
      if (target) {
        e.preventDefault();
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  });
});

/* ────────────────────────────────────────
   SCROLL SPY — Active nav link
──────────────────────────────────────── */
const navLinks = {
  'home':     document.getElementById('nav-home'),
  'our-work': document.getElementById('nav-our-work'),
  'contact':  document.getElementById('nav-contact'),
};

const mobNavLinks = {
  'home':     document.getElementById('m-nav-home'),
  'our-work': document.getElementById('m-nav-our-work'),
  'contact':  document.getElementById('m-nav-contact'),
};

function setActive(id) {
  Object.values(navLinks).forEach(el => {
    if (!el) return;
    el.classList.remove('active', 'text-gold', 'font-semibold');
    el.classList.add('text-white/85');
  });
  if (navLinks[id]) {
    navLinks[id].classList.add('active', 'text-gold', 'font-semibold');
    navLinks[id].classList.remove('text-white/85');
  }

  Object.values(mobNavLinks).forEach(el => {
    if (!el) return;
    el.classList.remove('active', 'text-gold', 'bg-white/12', 'font-semibold');
    el.classList.add('text-white/85', 'font-medium');
  });
  if (mobNavLinks[id]) {
    mobNavLinks[id].classList.add('active', 'text-gold', 'bg-white/12', 'font-semibold');
    mobNavLinks[id].classList.remove('text-white/85', 'font-medium');
  }
}

const sectionObserver = new IntersectionObserver(
  entries => entries.forEach(e => { if (e.isIntersecting) setActive(e.target.id); }),
  { threshold: 0.35 }
);
['home', 'our-work', 'contact'].forEach(id => {
  const el = document.getElementById(id);
  if (el) sectionObserver.observe(el);
});

/* ────────────────────────────────────────
   GALLERY
──────────────────────────────────────── */
function escHtml(str) {
  return String(str || '')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function buildGallery(items) {
  if (!items || !items.length) {
    galleryGrid.innerHTML = '<p class="col-span-full text-center text-crimson/60 py-10">No photos yet. Add photos in <code class="bg-black/5 px-1 rounded">src/work-data.js</code></p>';
    return;
  }
  galleryGrid.innerHTML = '';
  items.forEach((item, index) => {
    const card = document.createElement('div');
    card.className = [
      'gallery-card relative rounded-lg overflow-hidden cursor-pointer',
      'aspect-[3/4] border-[3px] border-gold bg-gray-100',
      'transition-all duration-300',
      'hover:-translate-y-1.5 hover:scale-[1.02] hover:border-crimson hover:shadow-[0_10px_30px_rgba(139,26,74,0.25)] hover:z-10',
    ].join(' ');
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-label', `View ${item.title}`);

    card.innerHTML = `
      <img
        src="${escHtml(item.image)}"
        alt="${escHtml(item.title)}"
        loading="lazy"
        class="w-full h-full object-cover transition-transform duration-400"
        onerror="this.src='https://placehold.co/400x500/f5e6d3/8B1A4A?text=Photo+${index+1}'">
      <div class="gallery-card-overlay absolute bottom-0 left-0 right-0 bg-gradient-to-t from-crimson-dark/85 to-transparent
                  text-white px-2.5 pb-2.5 pt-5 translate-y-full transition-transform duration-300 group-hover:translate-y-0">
        <p class="text-sm font-semibold leading-tight">${escHtml(item.title)}</p>
      </div>`;

    /* Show overlay on hover via JS (since we can't use group without extra setup) */
    const ov = card.querySelector('.gallery-card-overlay');
    card.addEventListener('mouseenter', () => ov.classList.remove('translate-y-full'));
    card.addEventListener('mouseleave', () => ov.classList.add('translate-y-full'));

    card.addEventListener('click', () => openLightbox(index));
    card.addEventListener('keydown', e => { if (e.key==='Enter'||e.key===' ') openLightbox(index); });

    galleryGrid.appendChild(card);
  });

  /* Staggered entry animation */
  document.querySelectorAll('.gallery-card').forEach((card, i) => {
    card.style.opacity = '0';
    card.style.transform = 'translateY(20px)';
    card.style.transition = `opacity 0.4s ease ${i * 0.07}s, transform 0.4s ease ${i * 0.07}s, box-shadow 0.3s ease, border-color 0.3s ease, translate 0.3s ease, scale 0.3s ease`;
    setTimeout(() => {
      card.style.opacity = '1';
      card.style.transform = 'translateY(0)';
    }, 100 + i * 70);
  });
}

buildGallery(activeGallery);

async function loadDynamicGallery() {
  try {
    const res = await fetch('/api/work');
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.items) && data.items.length) {
        activeGallery = data.items;
        buildGallery(activeGallery);
      }
    }
  } catch {
    // Fallback to static workGallery when backend is offline
  }
}

async function checkAuthNav() {
  const navLogin = document.getElementById('nav-login');
  if (!navLogin) return;
  try {
    const res = await fetch('/api/auth/me');
    if (res.ok) {
      const data = await res.json();
      if (data.authenticated && data.user?.role === 'admin') {
        navLogin.href = '/admin.html';
        navLogin.querySelector('span:last-child').textContent = 'Admin Panel';
      } else if (data.authenticated) {
        navLogin.querySelector('span:last-child').textContent = 'Account';
      }
    }
  } catch {
    // Ignore when backend is offline
  }
}

loadDynamicGallery();
checkAuthNav();

/* ────────────────────────────────────────
   LIGHTBOX
──────────────────────────────────────── */
function openLightbox(index) {
  if (!activeGallery.length) return;
  currentIndex = index;
  updateLightboxImage();
  lightbox.classList.remove('opacity-0', 'pointer-events-none');
  lightbox.classList.add('opacity-100');
  document.body.style.overflow = 'hidden';
  lbClose.focus();
}

function closeLightbox() {
  lightbox.classList.add('opacity-0', 'pointer-events-none');
  lightbox.classList.remove('opacity-100');
  document.body.style.overflow = '';
}

function updateLightboxImage() {
  const item = activeGallery[currentIndex];
  if (!item) return;
  lbImg.style.opacity = '0';
  setTimeout(() => {
    lbImg.src   = item.image;
    lbImg.alt   = item.title;
    lbTitle.textContent = item.title || '';
    lbDesc.textContent  = item.description || '';
    lbImg.style.opacity = '1';
  }, 150);
}

lbClose.addEventListener('click', closeLightbox);
lbPrev.addEventListener('click', () => { currentIndex = (currentIndex - 1 + activeGallery.length) % activeGallery.length; updateLightboxImage(); });
lbNext.addEventListener('click', () => { currentIndex = (currentIndex + 1) % activeGallery.length; updateLightboxImage(); });
lightbox.addEventListener('click', e => { if (e.target === lightbox) closeLightbox(); });
document.addEventListener('keydown', e => {
  if (!lightbox.classList.contains('opacity-100')) return;
  if (e.key === 'Escape')     closeLightbox();
  if (e.key === 'ArrowLeft')  { currentIndex = (currentIndex - 1 + activeGallery.length) % activeGallery.length; updateLightboxImage(); }
  if (e.key === 'ArrowRight') { currentIndex = (currentIndex + 1) % activeGallery.length; updateLightboxImage(); }
});

async function hydrateSidebarAccount() {
  const avatar = document.getElementById('sidebarAvatar');
  const label = document.getElementById('sidebarAccountLabel');
  const mobAvatar = document.getElementById('mobileAvatar');
  const mobLabel = document.getElementById('mobileAccountLabel');
  const profile = await loadProfile();
  const initials = getInitials(profile.full_name);
  if (initials) {
    const firstName = profile.full_name.split(/\s+/)[0];
    if (avatar) avatar.textContent = initials;
    if (label) label.textContent = firstName;
    if (mobAvatar) mobAvatar.textContent = initials;
    if (mobLabel) mobLabel.textContent = firstName;
  }
}

hydrateSidebarAccount();

console.log('🌸 नारी DESIGNS website loaded successfully.');
