:root {
  --bg: #0c1020;
  --panel: #151b30;
  --panel2: #1c2440;
  --text: #f4f6ff;
  --muted: #aeb8d4;
  --accent: #ff7b36;
  --accent2: #8c7bff;
  --green: #61d6a4;
  --line: #2b3454;
  --sidebar-w: 250px;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

html {
  scroll-behavior: smooth;
}

body {
  margin: 0;
  background: radial-gradient(circle at 80% 0, #25204d 0, transparent 35%), var(--bg);
  font-family: Inter, system-ui, -apple-system, sans-serif;
  color: var(--text);
  min-height: 100vh;
}

body.drawer-open,
body.modal-open {
  overflow: hidden;
}

a {
  text-decoration: none;
  color: inherit;
}

button,
input,
select,
textarea {
  font: inherit;
}

button:focus-visible,
input:focus-visible,
select:focus-visible,
a:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

button {
  cursor: pointer;
  border: 0;
  border-radius: 12px;
  padding: 10px 14px;
  font-weight: 750;
  background: var(--accent);
  color: #20120b;
  transition: filter 0.2s, border-color 0.2s, background 0.2s, transform 0.15s;
}

button.secondary {
  background: var(--panel2);
  color: var(--text);
  border: 1px solid var(--line);
}

button:hover:not(:disabled) {
  filter: brightness(1.08);
}

button:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

/* App Shell: Left Sidebar + Main Workspace */
.app-shell {
  display: flex;
  min-height: 100vh;
  position: relative;
}

.sidebar {
  width: var(--sidebar-w);
  flex-shrink: 0;
  background: rgba(15, 20, 38, 0.96);
  border-right: 1px solid var(--line);
  padding: 20px 14px;
  display: flex;
  flex-direction: column;
  gap: 20px;
  position: sticky;
  top: 0;
  height: 100vh;
  overflow-y: auto;
  z-index: 900;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  font-weight: 900;
  font-size: 20px;
  letter-spacing: -0.5px;
  color: var(--text);
  padding: 2px 6px;
}

.logo {
  width: 36px;
  height: 36px;
  border-radius: 12px;
  background: linear-gradient(135deg, var(--accent), #ffcb69);
  display: grid;
  place-items: center;
  color: #261306;
  font-size: 20px;
  flex-shrink: 0;
}

.brand small {
  display: block;
  font-size: 9.5px;
  letter-spacing: 1.5px;
  color: var(--muted);
  font-weight: 700;
}

.nav-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.nav-group + .nav-group {
  margin-top: 12px;
}

.nav-label {
  font-size: 10.5px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 1.2px;
  color: #7c87ab;
  padding: 4px 10px 6px;
}

.nav a,
.nav button.side-link {
  width: 100%;
  text-align: left;
  background: transparent;
  color: var(--muted);
  padding: 10px 12px;
  border-radius: 12px;
  font-weight: 700;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13.5px;
  border: 1px solid transparent;
}

.nav a:hover,
.nav button.side-link:hover {
  color: var(--text);
  background: var(--panel2);
  border-color: var(--line);
  filter: none;
}

.nav a.active,
.nav button.side-link.active {
  background: var(--accent);
  color: #20120b;
  font-weight: 800;
  border-color: transparent;
}

.nav a.logout-btn,
.nav button.logout-btn {
  color: #ffb38b;
  border-color: rgba(255, 123, 54, 0.25);
  background: rgba(255, 123, 54, 0.06);
}

.nav a.logout-btn:hover,
.nav button.logout-btn:hover {
  background: rgba(255, 123, 54, 0.16);
}

.sidebar-footer {
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid var(--line);
  font-size: 12px;
  color: var(--muted);
}

.drawer-backdrop {
  display: none;
  position: fixed;
  inset: 0;
  background: rgba(5, 7, 17, 0.75);
  backdrop-filter: blur(2px);
  z-index: 850;
}

.drawer-backdrop.active {
  display: block;
}

.workspace {
  flex: 1;
  min-width: 0;
}

.wrap {
  max-width: 1280px;
  margin: 0 auto;
  padding: 20px 24px;
}

/* Top Bar inside Workspace */
.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;
}

.topbar-left {
  display: flex;
  align-items: center;
  gap: 10px;
}

.mobile-brand {
  display: none;
}

.menu-toggle {
  display: none;
  background: var(--panel2);
  border: 1px solid var(--line);
  color: var(--text);
  font-size: 1.15rem;
  padding: 8px 12px;
  border-radius: 12px;
  align-items: center;
  justify-content: center;
}

.vibe-tagline {
  font-size: 13px;
  color: var(--muted);
  font-weight: 600;
}

.hero {
  padding: 28px;
  border: 1px solid #343558;
  border-radius: 26px;
  background: linear-gradient(115deg, rgba(255, 123, 54, 0.17), rgba(140, 123, 255, 0.16)), var(--panel);
  display: grid;
  grid-template-columns: 1.4fr 0.8fr;
  gap: 24px;
  align-items: center;
}

.eyebrow {
  color: #ffb38b;
  font-size: 12px;
  font-weight: 850;
  letter-spacing: 1.8px;
  text-transform: uppercase;
}

.hero h1 {
  font-size: clamp(30px, 5vw, 54px);
  line-height: 1.03;
  letter-spacing: -2px;
  margin: 12px 0;
}

.hero p {
  color: var(--muted);
  line-height: 1.6;
  max-width: 620px;
}

.hero-art {
  min-height: 204px;
  border-radius: 22px;
  background:
    radial-gradient(circle at 22% 20%, rgba(255, 224, 130, 0.55), transparent 45%),
    radial-gradient(circle at 82% 78%, rgba(97, 214, 164, 0.28), transparent 45%),
    linear-gradient(135deg, #ff7b36 0%, #ff9e5e 42%, #8c7bff 43%, #2b2366 100%);
  border: 1px solid rgba(255, 255, 255, 0.16);
  padding: 18px;
  display: flex;
  align-items: flex-end;
  justify-content: flex-start;
  position: relative;
  overflow: hidden;
  box-shadow: 0 16px 36px rgba(6, 9, 22, 0.45);
}

.hero-art::before {
  content: '✦';
  position: absolute;
  top: 16px;
  right: 18px;
  font-size: 28px;
  color: rgba(255, 255, 255, 0.35);
}

.hero-art-badge {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 4px;
  background: rgba(18, 15, 39, 0.88);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(255, 255, 255, 0.14);
  padding: 14px 16px;
  border-radius: 16px;
  font-weight: 800;
}

.hero-live-pill {
  font-size: 10px;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: var(--green);
  font-weight: 850;
}

.hero-art strong {
  font-size: 17px;
  letter-spacing: 0.4px;
}

.hero-art span {
  color: #ffc18f;
  font-size: 12.5px;
  font-weight: 600;
}

.filters {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  margin: 24px 0;
}

.filters input,
.filters select {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 12px 14px;
  color: var(--text);
  outline: none;
  min-height: 44px;
}

.filters input {
  flex: 1 1 220px;
  min-width: 190px;
}

.filters select {
  flex: 0 1 190px;
  min-width: 145px;
}

.filters input:focus,
.filters select:focus {
  border-color: var(--accent);
}

.sectionhead {
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 12px;
  margin: 28px 0 14px;
}

.sectionhead h2 {
  margin: 0;
  font-size: 24px;
  letter-spacing: -0.7px;
}

.sectionhead p {
  margin: 5px 0 0;
  color: var(--muted);
  font-size: 13px;
}

.grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
}

.card {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 20px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  transition: transform 0.2s, border-color 0.2s, box-shadow 0.2s;
}

.card:hover {
  transform: translateY(-2px);
  border-color: rgba(255, 123, 54, 0.45);
  box-shadow: 0 12px 24px rgba(5, 8, 20, 0.35);
}

.poster {
  height: 164px;
  padding: 16px;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  position: relative;
  overflow: hidden;
  background: linear-gradient(135deg, #fd7b4c, #e43f76);
}

.poster.has-image {
  background: var(--panel2);
}

.poster-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.poster::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(180deg, rgba(12, 16, 32, 0.1) 0%, rgba(12, 16, 32, 0.82) 100%);
  pointer-events: none;
}

.poster span {
  position: relative;
  z-index: 1;
  font-size: 20px;
  font-weight: 950;
  max-width: 85%;
  line-height: 1.08;
  text-shadow: 0 2px 8px #0006;
}

.cardbody {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: 1;
}

.meta {
  color: var(--muted);
  font-size: 12px;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
}

.card h3 {
  margin: 0;
  font-size: 18px;
  line-height: 1.25;
}

.desc {
  color: var(--muted);
  font-size: 13px;
  line-height: 1.5;
  margin: 0;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.card-host-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--muted);
}

.cardfoot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px solid rgba(43, 52, 84, 0.65);
}

.price {
  font-weight: 900;
  font-size: 15px;
  color: var(--text);
}

.tag {
  display: inline-flex;
  align-items: center;
  background: #282b4a;
  color: #d9d7ff;
  border-radius: 999px;
  padding: 5px 9px;
  font-size: 11px;
  font-weight: 800;
}

.tag.past-tag {
  background: rgba(255, 255, 255, 0.08);
  color: var(--muted);
}

.tag.active-tag {
  background: rgba(97, 214, 164, 0.15);
  color: var(--green);
}

.actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.auth-gate-btn {
  width: 100%;
  min-height: 42px;
  background: var(--panel2);
  border: 1px solid var(--line);
  color: #ffb38b;
  font-size: 12.5px;
  font-weight: 750;
  text-align: center;
}

.box {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 20px;
  padding: 20px;
}

.modal-info-box {
  padding: 14px;
  margin-bottom: 14px;
}

.modal-info-box p {
  margin: 0;
  line-height: 1.7;
}

.modal-desc {
  color: var(--muted);
  line-height: 1.55;
}

.modal-sub {
  color: var(--muted);
  font-size: 13px;
  margin-bottom: 16px;
}

.tier-list {
  margin-bottom: 16px;
}

.tier-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  background: var(--panel2);
  border: 1px solid var(--line);
  padding: 12px 14px;
  border-radius: 12px;
  margin-bottom: 8px;
  cursor: pointer;
  min-height: 46px;
}

.tier-option strong {
  margin-left: 8px;
}

.tier-price {
  color: var(--accent);
  font-weight: 800;
}

.modal-cta {
  width: 100%;
  min-height: 44px;
  font-size: 15px;
}

.modal-cta.disabled-pass {
  background: var(--panel2);
  color: var(--muted);
  cursor: not-allowed;
}

.footer {
  color: #7782a4;
  font-size: 12px;
  text-align: center;
  padding: 30px 0 10px;
}

.empty {
  padding: 32px;
  text-align: center;
  color: var(--muted);
  border: 1px dashed var(--line);
  border-radius: 18px;
  grid-column: 1 / -1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}

.empty-sub {
  font-size: 13px;
  color: var(--muted);
  max-width: 480px;
  line-height: 1.5;
}

.modal {
  position: fixed;
  inset: 0;
  background: #050711d9;
  display: grid;
  place-items: center;
  padding: 18px;
  z-index: 1200;
  overflow-y: auto;
}

.modalbox {
  position: relative;
  max-width: 520px;
  width: 100%;
  max-height: calc(100vh - 36px);
  overflow-y: auto;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 22px;
  padding: 24px 22px 22px;
  box-shadow: 0 20px 48px rgba(0, 0, 0, 0.55);
}

.close {
  position: sticky;
  top: 0;
  float: right;
  background: var(--panel2);
  color: var(--text);
  border: 1px solid var(--line);
  width: 34px;
  height: 34px;
  border-radius: 999px;
  font-size: 20px;
  line-height: 1;
  padding: 0;
  display: grid;
  place-items: center;
  cursor: pointer;
  z-index: 2;
}

.hidden {
  display: none !important;
}

/* Toast Notification Banner */
.cv-toast-container {
  position: fixed;
  top: 20px;
  right: 20px;
  z-index: 9999;
  display: flex;
  flex-direction: column;
  gap: 10px;
  pointer-events: none;
}

.cv-toast {
  pointer-events: auto;
  background: rgba(21, 27, 48, 0.92);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 18px;
  padding: 14px 18px;
  min-width: 260px;
  max-width: min(380px, calc(100vw - 24px));
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: flex-start;
  gap: 12px;
  animation: slideIn 0.35s cubic-bezier(0.16, 1, 0.3, 1) forwards;
  position: relative;
}

.cv-toast-icon {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: var(--panel2);
  border: 1px solid var(--line);
  display: grid;
  place-items: center;
  font-size: 18px;
  flex-shrink: 0;
}

.cv-toast-content {
  flex: 1;
  min-width: 0;
}

.cv-toast-tag {
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--green);
  margin-bottom: 2px;
  display: flex;
  align-items: center;
  gap: 6px;
}

.cv-toast-tag::after {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--green);
  display: inline-block;
  box-shadow: 0 0 8px var(--green);
}

.cv-toast-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--text);
  margin: 0 0 2px 0;
  word-wrap: break-word;
}

.cv-toast-time {
  font-size: 10px;
  color: var(--muted);
  font-weight: 600;
}

.cv-toast-close {
  background: transparent;
  border: 0;
  color: var(--muted);
  font-size: 18px;
  padding: 0 4px;
  min-width: 28px;
  min-height: 28px;
  cursor: pointer;
  line-height: 1;
}

@keyframes slideIn {
  from {
    opacity: 0;
    transform: translateY(-20px) scale(0.95);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

@keyframes slideOut {
  from {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
  to {
    opacity: 0;
    transform: translateY(-20px) scale(0.95);
  }
}

/* Tablet & Mobile Slide-Out Sidebar */
@media (max-width: 900px) {
  .menu-toggle {
    display: inline-flex;
    min-width: 42px;
    min-height: 42px;
  }
  .mobile-brand {
    display: flex;
  }
  .sidebar {
    position: fixed;
    left: calc(var(--sidebar-w) * -1);
    top: 0;
    height: 100vh;
    transition: left 0.25s ease;
    z-index: 1100;
  }
  .sidebar.active {
    left: 0;
  }
  .hero {
    grid-template-columns: 1fr;
  }
  .grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 640px) {
  .filters {
    flex-direction: column;
    align-items: stretch;
  }
  .filters input,
  .filters select {
    flex: 1 1 auto;
    width: 100%;
    min-width: 0;
  }
  .sectionhead {
    flex-direction: column;
    align-items: flex-start;
  }
}

@media (max-width: 520px) {
  .wrap {
    padding: 13px;
  }
  .grid {
    grid-template-columns: 1fr;
  }
  .poster {
    height: 148px;
  }
  .hero {
    padding: 20px;
  }
  .hero-art {
    min-height: 150px;
  }
  .vibe-tagline {
    display: none;
  }
  .modal {
    padding: 12px;
  }
  .modalbox {
    padding: 18px 16px 16px;
    max-height: calc(100vh - 24px);
    border-radius: 18px;
  }
  .cv-toast-container {
    top: 12px;
    right: 12px;
    left: 12px;
  }
  .cv-toast {
    min-width: 0;
    width: 100%;
  }
}
