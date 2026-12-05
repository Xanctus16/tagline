// Styled dropdowns for Tag Line. A native <select> is kept (hidden) so existing
// code that reads .value, or listens for 'change', keeps working unchanged.
(function () {
  let openInstance = null;

  function enhance(select, options = {}) {
    if (!select) return null;
    if (select._tgPicker) {
      select._tgPicker.refresh();
      return select._tgPicker;
    }

    const placeholder = options.placeholder
      || (select.options[0] && select.options[0].value === '' ? select.options[0].textContent : 'Choose an option');

    // Hidden but still focusable by the browser, so "required" validation keeps working.
    select.classList.add('tg-native-hidden');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');

    const wrap = document.createElement('div');
    wrap.className = 'tg-picker' + (options.className ? ' ' + options.className : '');
    wrap.innerHTML = `
      <button type="button" class="tg-picker-trigger" aria-haspopup="listbox" aria-expanded="false">
        <span class="tg-picker-label"></span>
        <span class="tg-picker-chevron" aria-hidden="true"></span>
      </button>
      <div class="tg-picker-panel" hidden>
        <input type="search" class="tg-picker-search" placeholder="Search" aria-label="Search">
        <ul class="tg-picker-list" role="listbox"></ul>
      </div>`;
    select.insertAdjacentElement('afterend', wrap);

    const trigger = wrap.querySelector('.tg-picker-trigger');
    const label = wrap.querySelector('.tg-picker-label');
    const panel = wrap.querySelector('.tg-picker-panel');
    const search = wrap.querySelector('.tg-picker-search');
    const list = wrap.querySelector('.tg-picker-list');

    function refresh() {
      const opt = select.options[select.selectedIndex];
      const hasValue = !!(opt && opt.value !== '');
      label.textContent = hasValue ? opt.textContent : placeholder;
      trigger.classList.toggle('has-value', hasValue);
      trigger.disabled = select.disabled;
    }

    function renderList(query = '') {
      const term = query.trim().toLowerCase();
      list.innerHTML = '';
      Array.from(select.options).filter(o => o.value !== '').forEach(o => {
        if (term && !o.textContent.toLowerCase().includes(term)) return;
        const li = document.createElement('li');
        li.className = 'tg-picker-option' + (o.value === select.value ? ' is-selected' : '');
        li.setAttribute('role', 'option');
        li.tabIndex = 0;
        const text = document.createElement('span');
        text.textContent = o.textContent;
        li.appendChild(text);
        li.addEventListener('click', () => choose(o.value));
        li.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(o.value); }
        });
        list.appendChild(li);
      });
      if (!list.children.length) {
        const empty = document.createElement('li');
        empty.className = 'tg-picker-empty';
        empty.textContent = 'No match found';
        list.appendChild(empty);
      }
    }

    function choose(value) {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      refresh();
      close();
      trigger.focus();
    }

    function open() {
      if (select.disabled) return;
      if (openInstance && openInstance !== instance) openInstance.close();
      panel.hidden = false;
      wrap.classList.add('is-open');
      trigger.setAttribute('aria-expanded', 'true');
      search.value = '';
      renderList();
      search.focus();
      openInstance = instance;
    }

    function close() {
      panel.hidden = true;
      wrap.classList.remove('is-open');
      trigger.setAttribute('aria-expanded', 'false');
      if (openInstance === instance) openInstance = null;
    }

    const instance = { refresh, close, wrap };
    select._tgPicker = instance;

    trigger.addEventListener('click', () => (panel.hidden ? open() : close()));
    search.addEventListener('input', () => renderList(search.value));
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { close(); trigger.focus(); }
    });
    // Keep the label right when a form is reset or the option list changes.
    if (select.form) select.form.addEventListener('reset', () => setTimeout(refresh, 0));
    new MutationObserver(refresh).observe(select, { childList: true });

    refresh();
    return instance;
  }

  document.addEventListener('click', (e) => {
    if (openInstance && !openInstance.wrap.contains(e.target)) openInstance.close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openInstance) openInstance.close();
  });

  function autoEnhance() {
    document.querySelectorAll('select[data-picker]').forEach(s => enhance(s));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoEnhance);
  else autoEnhance();

  window.TagLinePicker = { enhance };
})();
