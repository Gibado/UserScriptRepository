// ==UserScript==
// @name         Zen Intake Form - Repeat/Memory, Clear, Reorder Complaint Sections
// @namespace    https://zenchiropracticinc.janeapp.com/
// @version      1.1.0
// @description  Remember answers w/ Repeat + Clear buttons; add Complaint clears; reorder aggravates/relieves by category.
// @match        https://zenchiropracticinc.janeapp.com/surveys/*
// @run-at        document-start
// @downloadURL  https://github.com/Gibado/UserScriptRepository/raw/master/scripts/zen-intake-form-zenchiropractic.user.js
// @updateURL    https://github.com/Gibado/UserScriptRepository/raw/master/scripts/zen-intake-form-zenchiropractic.user.js
// @grant        GM_addStyle
// ==/UserScript==

(function () {
  'use strict';

  // Storage key used for saving/restoring form state.
  const STORAGE_KEY = 'zen_inchiropractic_intake_memory_v1';

  const debug = false;
  const log = (...args) => {
    if (debug) console.log('[ZenIntakeTM]', ...args);
  };

  GM_addStyle(`
    #zen-intake-tm-toolbar {
      position: sticky;
      top: 0;
      z-index: 9999;
      background: rgba(255,255,255,0.92);
      backdrop-filter: blur(6px);
      border-bottom: 1px solid #d7dbe0;
      padding: 10px 12px;
      margin-bottom: 12px;
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
      align-items: center;
    }
    #zen-intake-tm-toolbar .zen-intake-tm-btn {
      cursor: pointer;
      border: 1px solid #0b5cff;
      background: #0b5cff;
      color: #fff;
      font-weight: 600;
      padding: 8px 10px;
      border-radius: 8px;
      line-height: 1;
    }
    #zen-intake-tm-toolbar .zen-intake-tm-btn.secondary {
      border: 1px solid #6b7280;
      background: #f3f4f6;
      color: #111827;
    }
    #zen-intake-tm-toolbar .zen-intake-tm-btn.danger {
      border: 1px solid #dc2626;
      background: #dc2626;
    }
    #zen-intake-tm-toolbar .zen-intake-tm-note {
      color: #374151;
      font-size: 12.5px;
      margin-left: 4px;
      white-space: nowrap;
    }
    .zen-intake-tm-compact-row {
      margin: 6px 0 14px 0;
      display: flex;
      gap: 10px;
      align-items: center;
      flex-wrap: wrap;
    }
    .zen-intake-tm-inline-btn {
      cursor: pointer;
      border: 1px solid #dc2626;
      background: #dc2626;
      color: #fff;
      font-weight: 600;
      padding: 6px 10px;
      border-radius: 8px;
      line-height: 1;
    }
  `);

  function safeJsonParse(s, fallback) {
    try {
      return JSON.parse(s);
    } catch {
      return fallback;
    }
  }

  function getAllCheckboxes() {
    return [...document.querySelectorAll('input[type="checkbox"][name]')];
  }
  function getAllSelects() {
    return [...document.querySelectorAll('select[name]')];
  }
  function getAllTextareas() {
    return [...document.querySelectorAll('textarea[name]')];
  }
  function getAllRangeNumberTextInputs() {
    // Includes pain sliders (commonly input[type=range]) and similar numeric/text inputs.
    return [...document.querySelectorAll('input[name]')].filter(el => {
      const t = (el.type || '').toLowerCase();
      return t === 'range' || t === 'number' || t === 'text';
    });
  }

  function getComplaintNumberFromNode(node) {
    const h3s = [...document.querySelectorAll('h3')];
    let chosen = null;

    for (const h3 of h3s) {
      const m = (h3.textContent || '').match(/Complaint\s*(\d+)/i);
      if (!m) continue;

      // h3 precedes node?
      const pos = h3.compareDocumentPosition(node);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) {
        chosen = h3; // keep nearest preceding
      }
    }

    if (!chosen) return null;
    const m = (chosen.textContent || '').match(/Complaint\s*(\d+)/i);
    return m ? Number(m[1]) : null;
  }

  function getModeFromGroup(groupEl) {
    const t = (groupEl.innerText || '').toLowerCase();
    if (t.includes('aggravates this complaint')) return 'aggravates';
    if (t.includes('relieves this complaint')) return 'relieves';
    return null;
  }

  function getAnswerState() {
    const selects = {};
    for (const sel of getAllSelects()) {
      selects[sel.name] = sel.value;
    }

    const textareas = {};
    for (const ta of getAllTextareas()) {
      textareas[ta.name] = ta.value;
    }

    const inputs = {};
    for (const inp of getAllRangeNumberTextInputs()) {
      inputs[inp.name] = inp.value;
    }

    const checkboxKeys = {};
    for (const cb of getAllCheckboxes()) {
      const key = `${cb.name}::${cb.value ?? ''}`;
      if (cb.checked) checkboxKeys[key] = true;
    }

    return {
      version: 1,
      timestamp: Date.now(),
      selects,
      textareas,
      inputs,
      checkboxKeys,
    };
  }

  function setAnswerState(state, opts = {}) {
    const { applyAll = true } = opts;

    if (applyAll) {
      for (const sel of getAllSelects()) {
        if (state.selects && Object.prototype.hasOwnProperty.call(state.selects, sel.name)) {
          sel.value = state.selects[sel.name];
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }

      for (const ta of getAllTextareas()) {
        if (state.textareas && Object.prototype.hasOwnProperty.call(state.textareas, ta.name)) {
          ta.value = state.textareas[ta.name];
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          ta.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }

      // Restore slider / numeric / text inputs
      for (const inp of getAllRangeNumberTextInputs()) {
        if (state.inputs && Object.prototype.hasOwnProperty.call(state.inputs, inp.name)) {
          inp.value = state.inputs[inp.name];
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          inp.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }

      // Uncheck/re-check checkboxes
      for (const cb of getAllCheckboxes()) cb.checked = false;
      for (const cb of getAllCheckboxes()) {
        const key = `${cb.name}::${cb.value ?? ''}`;
        if (state.checkboxKeys && state.checkboxKeys[key]) cb.checked = true;
      }
      for (const cb of getAllCheckboxes()) {
        cb.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  }

  function clearAllAnswers() {
    // Selects
    for (const sel of getAllSelects()) {
      const emptyValue = '';
      const hasEmpty = [...sel.options].some(o => (o.value ?? '') === emptyValue);
      sel.value = hasEmpty ? emptyValue : (sel.options[0]?.value ?? '');
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // Textareas
    for (const ta of getAllTextareas()) {
      ta.value = '';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // Inputs (sliders/pain)
    for (const inp of getAllRangeNumberTextInputs()) {
      const t = (inp.type || '').toLowerCase();
      if (t === 'range') {
        inp.value = (inp.min !== '' && inp.min != null) ? inp.min : inp.value;
      } else {
        inp.value = '';
      }
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // Checkboxes
    for (const cb of getAllCheckboxes()) cb.checked = false;
    for (const cb of getAllCheckboxes()) cb.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function clearComplaintOnly(complaintNumber) {
    // Clear checkbox selections in that complaint's aggravates/relieves groups
    // and clear pain sliders / range-number-text inputs inside that complaint.
    // NOTE: Keeps textareas (additional comments) intact.

    const groups = [...document.querySelectorAll('.form-group.check_boxes.optional')];
    const complaintGroups = groups.filter(g => {
      const cn = getComplaintNumberFromNode(g);
      if (cn !== complaintNumber) return false;
      const mode = getModeFromGroup(g);
      return mode === 'aggravates' || mode === 'relieves';
    });

    const boxes = new Set();
    for (const g of complaintGroups) {
      for (const cb of g.querySelectorAll('input[type="checkbox"][name]')) boxes.add(cb);
    }
    for (const cb of boxes) cb.checked = false;
    for (const cb of boxes) cb.dispatchEvent(new Event('change', { bubbles: true }));

    // Clear range/number/text inputs in complaint N
    for (const inp of getAllRangeNumberTextInputs()) {
      const cn = getComplaintNumberFromNode(inp);
      if (cn === complaintNumber) {
        const t = (inp.type || '').toLowerCase();
        if (t === 'range') {
          inp.value = (inp.min !== '' && inp.min != null) ? inp.min : inp.value;
        } else {
          inp.value = '';
        }
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  }

  function getLabelTextFromCheckboxLabel(labelNode) {
    return (labelNode.innerText || '').trim().replace(/\s+/g, ' ');
  }

  function categoryFor(mode, labelText) {
    const label = (labelText || '');
    if (mode === 'aggravates') {
      if (/(temperature|cold temperature|cold|heat)/i.test(label)) return 'Temperature';
      if (/(stress|excessive noise|noise)/i.test(label)) return 'Stress & Environment';
      if (/(activity|driving|ascending stairs|descending stairs|stair|sudden movement|transitioning|reaching)/i.test(label)) {
        return 'Activity & Motion';
      }
      if (/(bending|lifting|standing|sitting|lying|twisting|neck extension|putting on bra|transitioning)/i.test(label)) {
        return 'Posture & Body Mechanics';
      }
      if (/(flexion|extension|rotation|abduction|external rotation|forward flexion)/i.test(label)) return 'Specific Movements';
      if (/(adding pressure)/i.test(label)) return 'Pressure';
      if (/(nothing in particular|nothing)/i.test(label)) return 'None';
      return 'Other';
    }

    if (mode === 'relieves') {
      if (/(cold|heat|hot baths|warm showers)/i.test(label)) return 'Temperature';
      if (/(lying down|rest|sleeping|fetal position|standing|support pillows)/i.test(label)) return 'Rest & Position';
      if (/(increased activity)/i.test(label)) return 'Activity';
      if (/(stretching)/i.test(label)) return 'Stretching';
      if (/(otc medication|prescribed medication|biofreeze|cbd|e-stim|hemp vanna cream)/i.test(label)) {
        return 'Medications & Topicals';
      }
      if (/(support brace|compression)/i.test(label)) return 'Support & Compression';
      if (/(massage)/i.test(label)) return 'Massage';
      if (/(nothing)/i.test(label)) return 'None';
      return 'Other';
    }

    return 'Other';
  }

  function applyReorderOnce() {
    const groups = [...document.querySelectorAll('.form-group.check_boxes.optional')];
    const targetGroups = groups.filter(g => {
      const mode = getModeFromGroup(g);
      return mode === 'aggravates' || mode === 'relieves';
    });

    const agOrder = [
      'Activity & Motion',
      'Posture & Body Mechanics',
      'Specific Movements',
      'Pressure',
      'Temperature',
      'Stress & Environment',
      'None',
      'Other',
    ];

    const rlOrder = [
      'Temperature',
      'Activity',
      'Rest & Position',
      'Stretching',
      'Medications & Topicals',
      'Support & Compression',
      'Massage',
      'None',
      'Other',
    ];

    for (const g of targetGroups) {
      const mode = getModeFromGroup(g);
      if (!mode) continue;

      const labelNodes = [...g.querySelectorAll('label.checkbox')];
      if (!labelNodes.length) continue;

      const orderMap = mode === 'aggravates'
        ? new Map(agOrder.map((v, i) => [v, i]))
        : new Map(rlOrder.map((v, i) => [v, i]));

      const original = labelNodes.map((node, idx) => {
        const text = getLabelTextFromCheckboxLabel(node);
        return { node, idx, text, cat: categoryFor(mode, text) };
      });

      original.sort((a, b) => {
        const pa = orderMap.has(a.cat) ? orderMap.get(a.cat) : 9999;
        const pb = orderMap.has(b.cat) ? orderMap.get(b.cat) : 9999;
        if (pa !== pb) return pa - pb;
        return a.idx - b.idx; // keep original order inside each category
      });

      for (const item of original) g.appendChild(item.node);
    }
  }

  let initDone = false;

  function ensureToolbarAndButtons() {
    if (document.getElementById('zen-intake-tm-toolbar')) return;

    const toolbar = document.createElement('div');
    toolbar.id = 'zen-intake-tm-toolbar';

    const repeatBtn = document.createElement('button');
    repeatBtn.className = 'zen-intake-tm-btn';
    repeatBtn.type = 'button';
    repeatBtn.textContent = 'Repeat saved answers';

    const clearAllBtn = document.createElement('button');
    clearAllBtn.className = 'zen-intake-tm-btn secondary';
    clearAllBtn.type = 'button';
    clearAllBtn.textContent = 'Clear all sections';

    const note = document.createElement('span');
    note.className = 'zen-intake-tm-note';

    toolbar.appendChild(repeatBtn);
    toolbar.appendChild(clearAllBtn);
    toolbar.appendChild(note);

    const firstH3 = document.querySelector('h3');
    const anchor = firstH3?.parentElement?.parentElement || document.body;
    anchor.prepend(toolbar);

    function addComplaintClearButton(complaintNumber) {
      const header = [...document.querySelectorAll('h3')].find(h =>
        new RegExp(`Complaint\\s*${complaintNumber}`, 'i').test(h.textContent || '')
      );
      if (!header) return;

      const btnId = `zen-intake-tm-clear-complaint${complaintNumber}`;
      if (document.getElementById(btnId)) return;

      const row = document.createElement('div');
      row.className = 'zen-intake-tm-compact-row';

      const btn = document.createElement('button');
      btn.id = btnId;
      btn.className = 'zen-intake-tm-inline-btn';
      btn.type = 'button';
      btn.textContent = `Clear Complaint ${complaintNumber}`;

      row.appendChild(btn);
      header.insertAdjacentElement('afterend', row);

      btn.addEventListener('click', () => {
        clearComplaintOnly(complaintNumber);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(getAnswerState()));
        note.textContent = `Saved memory updated after clearing Complaint ${complaintNumber}.`;
      });
    }

    // Add Complaint 1 + Complaint 2 clear buttons
    addComplaintClearButton(1);
    addComplaintClearButton(2);

    // Button handlers
    repeatBtn.addEventListener('click', () => {
      const raw = localStorage.getItem(STORAGE_KEY);
      const state = safeJsonParse(raw, null);
      if (!state) {
        note.textContent = 'No saved answers found yet.';
        return;
      }
      setAnswerState(state, { applyAll: true });
      note.textContent = `Applied saved answers (${new Date(state.timestamp).toLocaleString()}).`;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(getAnswerState()));
    });

    clearAllBtn.addEventListener('click', () => {
      clearAllAnswers();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(getAnswerState()));
      note.textContent = 'All sections cleared (memory updated).';
    });

    const raw = localStorage.getItem(STORAGE_KEY);
    const state = safeJsonParse(raw, null);
    note.textContent = state ? 'Saved answers found.' : 'No saved answers yet. Make selections to enable Repeat.';
  }

  function wireMemoryAutosave() {
    let saveTimer = null;

    function scheduleSave() {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        try {
          const state = getAnswerState();
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
          log('Saved state');
        } catch (e) {
          console.warn('[ZenIntakeTM] Failed to save state:', e);
        }
      }, 250);
    }

    document.addEventListener(
      'change',
      (e) => {
        const t = e.target;
        if (!t) return;

        if (t.matches && t.matches('input[type="checkbox"][name]')) scheduleSave();
        else if (t.matches && t.matches('select[name]')) scheduleSave();
        else if (t.matches && t.matches('textarea[name]')) scheduleSave();
        else if (t.matches && t.matches('input[type="range"][name], input[type="number"][name], input[type="text"][name]')) scheduleSave();
      },
      true
    );

    document.addEventListener(
      'input',
      (e) => {
        const t = e.target;
        if (!t) return;
        if (t.matches && t.matches('textarea[name]')) scheduleSave();
        if (t.matches && t.matches('input[type="range"][name], input[type="number"][name], input[type="text"][name]')) scheduleSave();
      },
      true
    );
  }

  function init() {
    if (initDone) return;
    initDone = true;

    ensureToolbarAndButtons();

    // Reorder aggravates/relieves for both complaints
    applyReorderOnce();

    wireMemoryAutosave();
    log('Initialized');
  }

  function waitForFormToAppearThenInit() {
    const ready = () => {
      const hasCheckbox = document.querySelector('.form-group.check_boxes.optional input[type="checkbox"]');
      const hasTextarea = document.querySelector('textarea[name]');
      const hasPainSlider = document.querySelector('input[type="range"][name], input[type="number"][name]');
      return hasCheckbox || hasTextarea || hasPainSlider;
    };

    if (ready()) {
      init();
      return;
    }

    const obs = new MutationObserver(() => {
      if (ready()) {
        obs.disconnect();
        init();
      }
    });

    obs.observe(document.documentElement, { childList: true, subtree: true });

    setTimeout(() => {
      if (!initDone) init();
    }, 5000);
  }

  waitForFormToAppearThenInit();
})();
