// ═══════════════════════════════════════════════════════════
//   नारी DESIGNS — main.js
//   Vite entry point: imports CSS + gallery data + logic
// ═══════════════════════════════════════════════════════════
import './style.css';
import { workGallery } from './work-data.js';
import { loadProfile, syncNavUI } from './account-store.js';
import { supabase, isSupabaseConfigured } from './supabase.js';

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

const MOB_ACTIVE_CLASSES = [
  'active',
  'bg-gold',
  'text-crimson-dark',
  'border-gold',
  'shadow-[0_2px_8px_rgba(232,160,32,0.35)]',
  'font-bold',
];
const MOB_INACTIVE_CLASSES = [
  'bg-crimson-dark/55',
  'text-white',
  'border-gold/40',
  'shadow-[0_2px_6px_rgba(0,0,0,0.2)]',
  'font-semibold',
];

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
    el.classList.remove(...MOB_ACTIVE_CLASSES);
    el.classList.add(...MOB_INACTIVE_CLASSES);
  });
  if (mobNavLinks[id]) {
    mobNavLinks[id].classList.remove(...MOB_INACTIVE_CLASSES);
    mobNavLinks[id].classList.add(...MOB_ACTIVE_CLASSES);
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
const FALLBACK_GALLERY_SVG =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500"><rect width="400" height="500" fill="#f5e6d3"/><text x="200" y="246" text-anchor="middle" font-family="sans-serif" font-size="18" font-weight="bold" fill="#8B1A4A">नारी DESIGNS</text><text x="200" y="274" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#6b7280">Photo unavailable</text></svg>'
  );

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;')
    .replace(/'/g,'&#39;');
}

function safeImageUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return FALLBACK_GALLERY_SVG;
  if (trimmed.startsWith('/')) {
    return trimmed.startsWith('//') || trimmed.includes('\\') ? FALLBACK_GALLERY_SVG : trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? trimmed
      : FALLBACK_GALLERY_SVG;
  } catch {
    return FALLBACK_GALLERY_SVG;
  }
}

function buildGallery(items) {
  if (!items || !items.length) {
    galleryGrid.innerHTML = '<p class="col-span-full text-center text-crimson/60 py-10">No photos yet. Upload photos in the <a href="/admin.html" class="underline font-semibold text-crimson">Admin Panel</a>.</p>';
    return;
  }
  galleryGrid.innerHTML = '';
  items.forEach((item, index) => {
    const safeSrc = safeImageUrl(item.image);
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
        src="${escHtml(safeSrc)}"
        alt="${escHtml(item.title)}"
        loading="lazy"
        class="w-full h-full object-cover transition-transform duration-400">
      <div class="gallery-card-overlay absolute bottom-0 left-0 right-0 bg-gradient-to-t from-crimson-dark/85 to-transparent
                  text-white px-2.5 pb-2.5 pt-5 translate-y-full transition-transform duration-300">
        <p class="text-sm font-semibold leading-tight">${escHtml(item.title)}</p>
      </div>`;

    const imgEl = card.querySelector('img');
    imgEl.addEventListener('error', () => {
      if (imgEl.dataset.fallbackApplied) return;
      imgEl.dataset.fallbackApplied = '1';
      imgEl.src = FALLBACK_GALLERY_SVG;
    });

    /* Show overlay on hover and keyboard focus */
    const ov = card.querySelector('.gallery-card-overlay');
    const showOv = () => ov.classList.remove('translate-y-full');
    const hideOv = () => ov.classList.add('translate-y-full');
    card.addEventListener('mouseenter', showOv);
    card.addEventListener('mouseleave', hideOv);
    card.addEventListener('focus', showOv);
    card.addEventListener('blur', hideOv);

    card.addEventListener('click', () => openLightbox(index));
    card.addEventListener('keydown', e => { if (e.key==='Enter'||e.key===' ') { e.preventDefault(); openLightbox(index); } });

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

async function fetchApiGallery() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch('/api/work', { signal: controller.signal });
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data.items)) return null;
    return { items: data.items, storage: data.storage || 'api' };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSupabaseGallery() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data, error } = await supabase
      .from('work_gallery')
      .select('id, title, image, description')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });
    if (error || !Array.isArray(data)) return null;
    return data;
  } catch {
    return null;
  }
}

async function loadDynamicGallery() {
  let preferredSource = null;
  try {
    preferredSource = localStorage.getItem('nari_gallery_source');
  } catch {
    // ignore storage errors
  }

  const [apiResult, supabaseItems] = await Promise.all([
    fetchApiGallery(),
    fetchSupabaseGallery(),
  ]);

  if (preferredSource === 'api' && apiResult?.storage === 'local-file' && apiResult.items.length) {
    activeGallery = apiResult.items;
    buildGallery(activeGallery);
    return;
  }

  if (supabaseItems && supabaseItems.length) {
    activeGallery = supabaseItems;
    buildGallery(activeGallery);
    return;
  }

  if (apiResult && apiResult.items.length) {
    activeGallery = apiResult.items;
    buildGallery(activeGallery);
  }
}

loadDynamicGallery();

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
    lbImg.src   = safeImageUrl(item.image);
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
  const profile = await loadProfile();
  syncNavUI(profile);
}

hydrateSidebarAccount();

console.log('🌸 नारी DESIGNS website loaded successfully.');
