/**
 * UI Ticket Panel & Feedback Bridge
 * Inspired by https://github.com/0ics-srls/ui-ticket-mcp_public
 * 
 * In-browser element inspector and feedback review panel.
 * Captures element selector, styles, DOM context, text, and sends a standard fetch() POST
 * directly to a mock API endpoint (/api/tickets) or a free Firestore / custom endpoint.
 */
(function() {
  if (window.__UI_TICKET_PANEL_INITIALIZED__) return;
  window.__UI_TICKET_PANEL_INITIALIZED__ = true;

  // Local storage keys
  const STORAGE_KEY_TICKETS = 'ui_ticket_panel_tickets';
  const STORAGE_KEY_ENDPOINT = 'ui_ticket_panel_endpoint';
  const STORAGE_KEY_CONFIG = 'ui_ticket_panel_config';

  // Default configuration
  let config = {
    endpoint: localStorage.getItem(STORAGE_KEY_ENDPOINT) || '/api/tickets',
    endpointType: 'standard', // 'standard' | 'firestore'
    autoCopyOnSubmit: false
  };

  try {
    const savedConfig = localStorage.getItem(STORAGE_KEY_CONFIG);
    if (savedConfig) config = { ...config, ...JSON.parse(savedConfig) };
  } catch (e) {}

  // State
  let isAnnotating = false;
  let hoveredElement = null;
  let selectedElementData = null;
  let ticketsList = [];

  try {
    ticketsList = JSON.parse(localStorage.getItem(STORAGE_KEY_TICKETS) || '[]');
  } catch (e) {
    ticketsList = [];
  }

  // Inject Styles
  const styleEl = document.createElement('style');
  styleEl.id = 'ui-ticket-panel-styles';
  styleEl.textContent = `
    #uitp-root {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 13px;
      color: #F3F4F6;
      line-height: 1.4;
      position: relative;
      z-index: 2147483640;
    }
    #uitp-root * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    /* Floating Trigger Button */
    .uitp-fab {
      position: fixed;
      bottom: 24px;
      right: 24px;
      z-index: 2147483640;
      display: flex;
      align-items: center;
      gap: 8px;
      background: #007AFF;
      color: #FFFFFF;
      border: 1px solid rgba(255,255,255,0.2);
      border-radius: 9999px;
      padding: 8px 16px;
      box-shadow: 0 10px 25px -5px rgba(0, 122, 255, 0.4), 0 8px 10px -6px rgba(0, 122, 255, 0.2);
      cursor: pointer;
      font-weight: 600;
      font-size: 13px;
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      user-select: none;
    }
    .uitp-fab:hover {
      background: #0069D9;
      transform: translateY(-2px);
      box-shadow: 0 14px 28px -4px rgba(0, 122, 255, 0.5);
    }
    .uitp-fab:active {
      transform: translateY(0);
    }
    .uitp-badge {
      background: #FFFFFF;
      color: #007AFF;
      font-size: 11px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 999px;
    }
    .uitp-fab-menu {
      position: fixed;
      bottom: 74px;
      right: 24px;
      background: #18181B;
      border: 1px solid #27272A;
      border-radius: 14px;
      padding: 6px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      box-shadow: 0 20px 25px -5px rgba(0,0,0,0.5), 0 8px 10px -6px rgba(0,0,0,0.5);
      z-index: 2147483640;
      min-width: 200px;
      animation: uitpFadeIn 0.15s ease-out;
    }
    .uitp-menu-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 9px 12px;
      border-radius: 8px;
      color: #E4E4E7;
      text-decoration: none;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      transition: background 0.15s;
    }
    .uitp-menu-item:hover {
      background: #27272A;
      color: #FFFFFF;
    }
    .uitp-kbd {
      background: #27272A;
      border: 1px solid #3F3F46;
      border-radius: 4px;
      padding: 1px 5px;
      font-size: 10px;
      color: #A1A1AA;
      font-family: monospace;
    }
    /* Inspection Overlay */
    .uitp-highlight-box {
      position: absolute;
      border: 2px solid #007AFF;
      background: rgba(0, 122, 255, 0.12);
      border-radius: 4px;
      pointer-events: none;
      z-index: 2147483630;
      transition: all 0.06s ease-out;
      display: none;
    }
    .uitp-highlight-pill {
      position: absolute;
      top: -26px;
      left: 0;
      background: #007AFF;
      color: #FFFFFF;
      font-family: monospace;
      font-size: 11px;
      font-weight: 600;
      padding: 3px 8px;
      border-radius: 4px;
      white-space: nowrap;
      pointer-events: none;
      box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.3);
    }
    .uitp-annotation-banner {
      position: fixed;
      top: 16px;
      left: 50%;
      transform: translateX(-50%);
      background: #18181B;
      color: #FFFFFF;
      border: 1px solid #007AFF;
      border-radius: 9999px;
      padding: 8px 18px;
      display: flex;
      align-items: center;
      gap: 12px;
      z-index: 2147483642;
      box-shadow: 0 10px 25px -5px rgba(0,0,0,0.6);
      font-size: 13px;
      font-weight: 500;
      animation: uitpSlideDown 0.2s ease-out;
    }
    .uitp-banner-close {
      background: rgba(255,255,255,0.1);
      border: none;
      color: #A1A1AA;
      border-radius: 999px;
      width: 22px;
      height: 22px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .uitp-banner-close:hover {
      background: rgba(255,255,255,0.2);
      color: #FFFFFF;
    }
    /* Modals & Backdrop */
    .uitp-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.65);
      backdrop-filter: blur(4px);
      z-index: 2147483645;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
      animation: uitpFadeIn 0.15s ease-out;
    }
    .uitp-modal {
      background: #141416;
      border: 1px solid #27272A;
      border-radius: 18px;
      width: 100%;
      max-width: 520px;
      max-height: 90vh;
      overflow-y: auto;
      box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.7);
      display: flex;
      flex-direction: column;
    }
    .uitp-modal-header {
      padding: 18px 22px;
      border-bottom: 1px solid #27272A;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .uitp-modal-title {
      font-size: 16px;
      font-weight: 700;
      color: #FFFFFF;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .uitp-modal-body {
      padding: 20px 22px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .uitp-modal-footer {
      padding: 16px 22px;
      border-top: 1px solid #27272A;
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: #111113;
      border-bottom-left-radius: 18px;
      border-bottom-right-radius: 18px;
    }
    .uitp-target-card {
      background: #1C1C1F;
      border: 1px solid #2C2C30;
      border-radius: 12px;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .uitp-target-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .uitp-selector-badge {
      font-family: monospace;
      font-size: 11px;
      background: #27272A;
      color: #38BDF8;
      padding: 3px 7px;
      border-radius: 6px;
      max-width: 320px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .uitp-target-text {
      color: #A1A1AA;
      font-size: 12px;
      font-style: italic;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .uitp-field {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .uitp-label {
      font-size: 12px;
      font-weight: 600;
      color: #A1A1AA;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .uitp-textarea {
      background: #1C1C1F;
      border: 1px solid #2C2C30;
      border-radius: 10px;
      padding: 10px 12px;
      color: #FFFFFF;
      font-size: 13px;
      min-height: 85px;
      resize: vertical;
      outline: none;
      transition: border-color 0.15s;
    }
    .uitp-textarea:focus {
      border-color: #007AFF;
    }
    .uitp-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .uitp-chip {
      background: #222225;
      border: 1px solid #333338;
      color: #D4D4D8;
      font-size: 11px;
      padding: 4px 9px;
      border-radius: 6px;
      cursor: pointer;
      user-select: none;
      transition: all 0.15s;
    }
    .uitp-chip:hover {
      background: #2E2E33;
      color: #FFFFFF;
    }
    .uitp-chip.active {
      background: #007AFF;
      border-color: #007AFF;
      color: #FFFFFF;
      font-weight: 600;
    }
    .uitp-btn {
      padding: 8px 16px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s;
      border: none;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .uitp-btn-secondary {
      background: #27272A;
      color: #E4E4E7;
    }
    .uitp-btn-secondary:hover {
      background: #3F3F46;
      color: #FFFFFF;
    }
    .uitp-btn-primary {
      background: #007AFF;
      color: #FFFFFF;
    }
    .uitp-btn-primary:hover {
      background: #0069D9;
    }
    .uitp-btn-primary:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .uitp-toast {
      position: fixed;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%);
      background: #18181B;
      border: 1px solid #10B981;
      color: #FFFFFF;
      border-radius: 12px;
      padding: 10px 20px;
      display: flex;
      align-items: center;
      gap: 8px;
      box-shadow: 0 10px 25px -5px rgba(0,0,0,0.6);
      z-index: 2147483647;
      animation: uitpSlideUp 0.2s ease-out;
      font-weight: 500;
    }
    @keyframes uitpFadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    @keyframes uitpSlideDown {
      from { transform: translate(-50%, -20px); opacity: 0; }
      to { transform: translate(-50%, 0); opacity: 1; }
    }
    @keyframes uitpSlideUp {
      from { transform: translate(-50%, 20px); opacity: 0; }
      to { transform: translate(-50%, 0); opacity: 1; }
    }
  `;
  document.head.appendChild(styleEl);

  // Root container for widget DOM elements
  const root = document.createElement('div');
  root.id = 'uitp-root';
  document.body.appendChild(root);

  // Highlight box & badge element
  const highlightBox = document.createElement('div');
  highlightBox.className = 'uitp-highlight-box';
  const highlightPill = document.createElement('div');
  highlightPill.className = 'uitp-highlight-pill';
  highlightBox.appendChild(highlightPill);
  document.body.appendChild(highlightBox);

  // Floating trigger button (FAB)
  const fab = document.createElement('div');
  fab.className = 'uitp-fab';
  fab.title = 'Review UI & Create Feedback Ticket (Alt + A)';
  fab.innerHTML = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path>
    </svg>
    <span>Feedback</span>
    <span class="uitp-badge" id="uitp-fab-count">${ticketsList.length}</span>
  `;
  root.appendChild(fab);

  // Menu popup
  let menuEl = null;
  function toggleMenu() {
    if (menuEl) {
      menuEl.remove();
      menuEl = null;
      return;
    }
    menuEl = document.createElement('div');
    menuEl.className = 'uitp-fab-menu';
    menuEl.innerHTML = `
      <div class="uitp-menu-item" id="uitp-action-inspect">
        <span style="display:flex;align-items:center;gap:8px;">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><line x1="22" y1="12" x2="18" y2="12"></line><line x1="6" y1="12" x2="2" y2="12"></line><line x1="12" y1="6" x2="12" y2="2"></line><line x1="12" y1="22" x2="12" y2="18"></line></svg>
          Inspect & Report
        </span>
        <span class="uitp-kbd">Alt + A</span>
      </div>
      <div class="uitp-menu-item" id="uitp-action-list">
        <span style="display:flex;align-items:center;gap:8px;">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
          View Tickets (${ticketsList.length})
        </span>
      </div>
      <div class="uitp-menu-item" id="uitp-action-settings">
        <span style="display:flex;align-items:center;gap:8px;">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>
          API Endpoint
        </span>
      </div>
    `;
    root.appendChild(menuEl);

    document.getElementById('uitp-action-inspect').onclick = () => {
      toggleMenu();
      startAnnotationMode();
    };
    document.getElementById('uitp-action-list').onclick = () => {
      toggleMenu();
      openTicketsListModal();
    };
    document.getElementById('uitp-action-settings').onclick = () => {
      toggleMenu();
      openSettingsModal();
    };

    // Close when clicked outside
    setTimeout(() => {
      const handleOutsideClick = (e) => {
        if (menuEl && !menuEl.contains(e.target) && !fab.contains(e.target)) {
          toggleMenu();
          document.removeEventListener('click', handleOutsideClick);
        }
      };
      document.addEventListener('click', handleOutsideClick);
    }, 10);
  }

  fab.onclick = (e) => {
    e.stopPropagation();
    toggleMenu();
  };

  // Keyboard shortcut: Alt+A toggles annotation mode
  window.addEventListener('keydown', (e) => {
    if (e.altKey && (e.key === 'a' || e.key === 'A')) {
      e.preventDefault();
      if (isAnnotating) stopAnnotationMode();
      else startAnnotationMode();
    } else if (e.key === 'Escape' && isAnnotating) {
      stopAnnotationMode();
    }
  });

  // Calculate shortest unique CSS selector
  function getElementSelector(el) {
    if (!el || el === document.body || el === document.documentElement) return 'body';
    if (el.id) return `#${el.id}`;

    const parts = [];
    let curr = el;
    while (curr && curr.nodeType === Node.ELEMENT_NODE && curr !== document.body) {
      let selector = curr.tagName.toLowerCase();
      if (curr.id) {
        selector += `#${curr.id}`;
        parts.unshift(selector);
        break;
      }
      if (curr.className && typeof curr.className === 'string') {
        const classes = curr.className.trim().split(/\s+/).filter(c => c && !c.startsWith('uitp-') && !c.includes(':')).slice(0, 2);
        if (classes.length) selector += `.${classes.join('.')}`;
      }
      // Nth-of-type
      let sibling = curr;
      let count = 1;
      while (sibling = sibling.previousElementSibling) {
        if (sibling.tagName === curr.tagName) count++;
      }
      if (count > 1) selector += `:nth-of-type(${count})`;

      parts.unshift(selector);
      curr = curr.parentElement;
      if (parts.length >= 3) break;
    }
    return parts.join(' > ');
  }

  // Annotation Mode
  let bannerEl = null;

  function startAnnotationMode() {
    isAnnotating = true;
    document.body.style.cursor = 'crosshair';

    // Show banner
    bannerEl = document.createElement('div');
    bannerEl.className = 'uitp-annotation-banner';
    bannerEl.innerHTML = `
      <div style="display:flex;align-items:center;gap:6px;">
        <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#007AFF;box-shadow:0 0 8px #007AFF;"></span>
        <span>Click any element to create a ticket</span>
      </div>
      <span class="uitp-kbd">Esc to cancel</span>
      <button class="uitp-banner-close" title="Cancel">✕</button>
    `;
    root.appendChild(bannerEl);
    bannerEl.querySelector('.uitp-banner-close').onclick = stopAnnotationMode;

    document.addEventListener('mousemove', handleMouseMove, true);
    document.addEventListener('click', handleElementClick, true);
  }

  function stopAnnotationMode() {
    isAnnotating = false;
    document.body.style.cursor = '';
    highlightBox.style.display = 'none';
    if (bannerEl) {
      bannerEl.remove();
      bannerEl = null;
    }
    document.removeEventListener('mousemove', handleMouseMove, true);
    document.removeEventListener('click', handleElementClick, true);
  }

  function handleMouseMove(e) {
    if (!isAnnotating) return;
    const target = e.target;
    if (!target || root.contains(target) || highlightBox.contains(target)) return;

    hoveredElement = target;
    const rect = target.getBoundingClientRect();
    const scrollX = window.pageXOffset || document.documentElement.scrollLeft;
    const scrollY = window.pageYOffset || document.documentElement.scrollTop;

    highlightBox.style.display = 'block';
    highlightBox.style.top = `${rect.top + scrollY}px`;
    highlightBox.style.left = `${rect.left + scrollX}px`;
    highlightBox.style.width = `${rect.width}px`;
    highlightBox.style.height = `${rect.height}px`;

    const tag = target.tagName.toLowerCase();
    const firstClass = target.classList.length ? `.${target.classList[0]}` : '';
    highlightPill.textContent = `<${tag}${firstClass}> ${Math.round(rect.width)}×${Math.round(rect.height)}`;
  }

  function handleElementClick(e) {
    if (!isAnnotating) return;
    const target = e.target;
    if (!target || root.contains(target) || highlightBox.contains(target)) return;

    e.preventDefault();
    e.stopPropagation();

    // Capture element metadata
    const rect = target.getBoundingClientRect();
    const computed = window.getComputedStyle(target);
    
    selectedElementData = {
      selector: getElementSelector(target),
      tag: target.tagName,
      id: target.id || null,
      classes: Array.from(target.classList).filter(c => !c.startsWith('uitp-')),
      textSnippet: (target.innerText || target.textContent || '').trim().slice(0, 120),
      rect: {
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        top: Math.round(rect.top),
        left: Math.round(rect.left)
      },
      styles: {
        fontSize: computed.fontSize,
        color: computed.color,
        backgroundColor: computed.backgroundColor,
        padding: computed.padding,
        margin: computed.margin
      },
      route: window.location.pathname + window.location.hash
    };

    stopAnnotationMode();
    openCreateTicketModal(selectedElementData);
  }

  // Create Ticket Modal
  function openCreateTicketModal(elemData) {
    const modalBackdrop = document.createElement('div');
    modalBackdrop.className = 'uitp-backdrop';

    let selectedType = 'bug';
    let selectedPriority = 'medium';

    modalBackdrop.innerHTML = `
      <div class="uitp-modal">
        <div class="uitp-modal-header">
          <div class="uitp-modal-title">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#007AFF" stroke-width="2.5"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>
            Create Feedback Ticket
          </div>
          <button class="uitp-banner-close" id="uitp-modal-close">✕</button>
        </div>
        <div class="uitp-modal-body">
          <!-- Target Element Card -->
          <div class="uitp-target-card">
            <div class="uitp-target-header">
              <span class="uitp-selector-badge" title="${elemData.selector}">${elemData.selector}</span>
              <button class="uitp-btn uitp-btn-secondary" style="padding: 2px 8px; font-size: 11px;" id="uitp-repick-btn">Re-pick</button>
            </div>
            ${elemData.textSnippet ? `<div class="uitp-target-text">"${elemData.textSnippet}"</div>` : ''}
            <div style="font-size:11px; color:#71717A; display:flex; gap:10px;">
              <span>Tag: &lt;${elemData.tag.toLowerCase()}&gt;</span>
              <span>Size: ${elemData.rect.width}×${elemData.rect.height}px</span>
            </div>
          </div>

          <!-- Type Selector -->
          <div class="uitp-field">
            <label class="uitp-label">Category</label>
            <div class="uitp-chips" id="uitp-type-chips">
              <div class="uitp-chip active" data-type="bug">🐞 Bug</div>
              <div class="uitp-chip" data-type="polish">🎨 UI Polish</div>
              <div class="uitp-chip" data-type="feature">💡 Feature</div>
              <div class="uitp-chip" data-type="copy">📝 Copywriting</div>
            </div>
          </div>

          <!-- Priority Selector -->
          <div class="uitp-field">
            <label class="uitp-label">Priority</label>
            <div class="uitp-chips" id="uitp-priority-chips">
              <div class="uitp-chip" data-priority="low">Low</div>
              <div class="uitp-chip active" data-priority="medium">Medium</div>
              <div class="uitp-chip" data-priority="high">High</div>
              <div class="uitp-chip" data-priority="critical">Critical</div>
            </div>
          </div>

          <!-- Description Textarea -->
          <div class="uitp-field">
            <label class="uitp-label">Feedback / What to change</label>
            <textarea class="uitp-textarea" id="uitp-comment-input" placeholder="e.g. Change color to #007AFF, reduce font size to 14px, fix alignment..."></textarea>
            
            <!-- Quick Chips -->
            <div class="uitp-chips" style="margin-top: 4px;">
              <span class="uitp-chip" data-quick="Change color">Change color</span>
              <span class="uitp-chip" data-quick="Wrong text">Wrong text</span>
              <span class="uitp-chip" data-quick="Fix alignment">Fix alignment</span>
              <span class="uitp-chip" data-quick="Button not responsive">Not responsive</span>
            </div>
          </div>

          <!-- Endpoint Preview -->
          <div style="font-size:11px; color:#71717A; display:flex; justify-content:space-between; align-items:center;">
            <span>Target: <code style="color:#007AFF;">POST ${config.endpoint}</code></span>
            <span style="cursor:pointer; color:#A1A1AA; text-decoration:underline;" id="uitp-change-endpoint">Change</span>
          </div>
        </div>

        <div class="uitp-modal-footer">
          <button class="uitp-btn uitp-btn-secondary" id="uitp-btn-cancel">Cancel</button>
          <button class="uitp-btn uitp-btn-primary" id="uitp-btn-submit">
            <span>Submit Ticket via fetch()</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>
          </button>
        </div>
      </div>
    `;

    root.appendChild(modalBackdrop);

    // Focus comment input
    const commentInput = modalBackdrop.querySelector('#uitp-comment-input');
    setTimeout(() => commentInput.focus(), 50);

    // Type selection
    modalBackdrop.querySelectorAll('#uitp-type-chips .uitp-chip').forEach(chip => {
      chip.onclick = () => {
        modalBackdrop.querySelectorAll('#uitp-type-chips .uitp-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        selectedType = chip.getAttribute('data-type');
      };
    });

    // Priority selection
    modalBackdrop.querySelectorAll('#uitp-priority-chips .uitp-chip').forEach(chip => {
      chip.onclick = () => {
        modalBackdrop.querySelectorAll('#uitp-priority-chips .uitp-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        selectedPriority = chip.getAttribute('data-priority');
      };
    });

    // Quick suggestions
    modalBackdrop.querySelectorAll('[data-quick]').forEach(chip => {
      chip.onclick = () => {
        const text = chip.getAttribute('data-quick');
        if (commentInput.value) {
          commentInput.value += ` - ${text}`;
        } else {
          commentInput.value = text;
        }
        commentInput.focus();
      };
    });

    // Re-pick element
    modalBackdrop.querySelector('#uitp-repick-btn').onclick = () => {
      modalBackdrop.remove();
      startAnnotationMode();
    };

    // Change endpoint
    modalBackdrop.querySelector('#uitp-change-endpoint').onclick = () => {
      modalBackdrop.remove();
      openSettingsModal();
    };

    // Close
    const closeModal = () => modalBackdrop.remove();
    modalBackdrop.querySelector('#uitp-modal-close').onclick = closeModal;
    modalBackdrop.querySelector('#uitp-btn-cancel').onclick = closeModal;

    // Submit Ticket
    const submitBtn = modalBackdrop.querySelector('#uitp-btn-submit');
    submitBtn.onclick = async () => {
      const comment = commentInput.value.trim();
      if (!comment) {
        commentInput.style.borderColor = '#EF4444';
        commentInput.focus();
        return;
      }

      submitBtn.disabled = true;
      submitBtn.innerHTML = `
        <span style="display:inline-block;width:12px;height:12px;border:2px solid #FFF;border-top-color:transparent;border-radius:50%;animation:uitpSpin 0.6s linear infinite;"></span>
        <span>Sending POST...</span>
      `;

      const ticketPayload = {
        title: `${selectedType.toUpperCase()}: ${comment.slice(0, 40)}`,
        comment,
        type: selectedType,
        priority: selectedPriority,
        element: elemData,
        route: window.location.pathname + window.location.hash,
        device: {
          userAgent: navigator.userAgent,
          viewport: {
            width: window.innerWidth,
            height: window.innerHeight
          }
        },
        createdAt: new Date().toISOString()
      };

      try {
        let response;
        if (config.endpointType === 'firestore') {
          // Format for Firestore REST API if selected
          const firestoreDoc = {
            fields: {
              title: { stringValue: ticketPayload.title },
              comment: { stringValue: ticketPayload.comment },
              type: { stringValue: ticketPayload.type },
              priority: { stringValue: ticketPayload.priority },
              route: { stringValue: ticketPayload.route },
              selector: { stringValue: ticketPayload.element.selector },
              elementText: { stringValue: ticketPayload.element.textSnippet || '' },
              createdAt: { stringValue: ticketPayload.createdAt }
            }
          };
          response = await fetch(config.endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(firestoreDoc)
          });
        } else {
          // Standard fetch POST to mock API / Express endpoint
          response = await fetch(config.endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(ticketPayload)
          });
        }

        const data = await response.json().catch(() => ({}));
        
        // Save to local storage cache as well
        const ticketRecord = {
          ...ticketPayload,
          id: data.ticket?.id || data.name || `local-${Date.now()}`
        };
        ticketsList.unshift(ticketRecord);
        localStorage.setItem(STORAGE_KEY_TICKETS, JSON.stringify(ticketsList));
        updateFabCount();

        closeModal();
        showToast(`Ticket #${ticketRecord.id.slice(-6)} submitted successfully!`);
      } catch (err) {
        console.warn('POST failed, fallback saving to localStorage:', err);
        // Fallback store locally
        const fallbackTicket = {
          ...ticketPayload,
          id: `offline-${Date.now()}`
        };
        ticketsList.unshift(fallbackTicket);
        localStorage.setItem(STORAGE_KEY_TICKETS, JSON.stringify(ticketsList));
        updateFabCount();

        closeModal();
        showToast(`Saved locally (Network: ${err.message || 'offline'})`);
      }
    };
  }

  // Tickets List Modal
  function openTicketsListModal() {
    const modalBackdrop = document.createElement('div');
    modalBackdrop.className = 'uitp-backdrop';

    const renderList = () => {
      if (!ticketsList.length) {
        return `
          <div style="text-align:center; padding: 40px 20px; color:#71717A;">
            <p style="font-size:14px; margin-bottom:8px;">No tickets created yet.</p>
            <p style="font-size:12px;">Press <strong>Alt + A</strong> or use the Feedback button to click any element and submit your first ticket.</p>
          </div>
        `;
      }
      return ticketsList.map((t, idx) => `
        <div style="background:#1C1C1F; border:1px solid #27272A; border-radius:12px; padding:12px 14px; display:flex; flex-direction:column; gap:8px;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
            <div>
              <span style="font-size:10px; font-weight:700; text-transform:uppercase; padding:2px 6px; border-radius:4px; background:${
                t.priority === 'critical' ? '#EF4444' : t.priority === 'high' ? '#F97316' : '#3B82F6'
              }; color:#FFF;">${t.priority}</span>
              <span style="font-size:10px; font-weight:700; text-transform:uppercase; padding:2px 6px; border-radius:4px; background:#27272A; color:#A1A1AA; margin-left:4px;">${t.type}</span>
            </div>
            <span style="font-size:11px; color:#71717A;">${new Date(t.createdAt).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })}</span>
          </div>
          <div style="font-size:13px; color:#F3F4F6; font-weight:500;">${t.comment}</div>
          <div style="font-family:monospace; font-size:11px; color:#38BDF8; background:#121214; padding:4px 8px; border-radius:6px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
            ${t.element?.selector || t.selector || 'Element'}
          </div>
        </div>
      `).join('');
    };

    modalBackdrop.innerHTML = `
      <div class="uitp-modal" style="max-width: 600px;">
        <div class="uitp-modal-header">
          <div class="uitp-modal-title">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#007AFF" stroke-width="2.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
            UI Review Tickets (${ticketsList.length})
          </div>
          <button class="uitp-banner-close" id="uitp-list-close">✕</button>
        </div>
        <div class="uitp-modal-body" style="max-height: 400px; overflow-y: auto; gap: 10px;">
          ${renderList()}
        </div>
        <div class="uitp-modal-footer">
          <div style="display:flex; gap:8px;">
            <button class="uitp-btn uitp-btn-secondary" id="uitp-copy-ai" title="Copy markdown for AI agent">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
              <span>Copy for AI Prompt</span>
            </button>
            <button class="uitp-btn uitp-btn-secondary" id="uitp-clear-tickets">Clear All</button>
          </div>
          <button class="uitp-btn uitp-btn-primary" id="uitp-new-ticket">
            + New Ticket
          </button>
        </div>
      </div>
    `;

    root.appendChild(modalBackdrop);

    modalBackdrop.querySelector('#uitp-list-close').onclick = () => modalBackdrop.remove();
    modalBackdrop.querySelector('#uitp-new-ticket').onclick = () => {
      modalBackdrop.remove();
      startAnnotationMode();
    };

    modalBackdrop.querySelector('#uitp-clear-tickets').onclick = () => {
      if (confirm('Clear all stored tickets?')) {
        ticketsList = [];
        localStorage.removeItem(STORAGE_KEY_TICKETS);
        updateFabCount();
        modalBackdrop.remove();
        showToast('All tickets cleared');
      }
    };

    modalBackdrop.querySelector('#uitp-copy-ai').onclick = () => {
      if (!ticketsList.length) {
        showToast('No tickets to copy');
        return;
      }
      const markdown = ticketsList.map((t, i) => `### Ticket #${i+1}: ${t.comment}\n- **Type**: ${t.type}\n- **Priority**: ${t.priority}\n- **Selector**: \`${t.element?.selector || t.selector}\`\n- **Route**: \`${t.route}\`\n- **Details**: ${t.element?.textSnippet ? `Text: "${t.element.textSnippet}"` : ''}\n`).join('\n');
      navigator.clipboard.writeText(markdown);
      showToast('Copied tickets markdown to clipboard!');
    };
  }

  // Settings Modal
  function openSettingsModal() {
    const modalBackdrop = document.createElement('div');
    modalBackdrop.className = 'uitp-backdrop';

    modalBackdrop.innerHTML = `
      <div class="uitp-modal">
        <div class="uitp-modal-header">
          <div class="uitp-modal-title">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#007AFF" stroke-width="2.5"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>
            Endpoint Settings
          </div>
          <button class="uitp-banner-close" id="uitp-settings-close">✕</button>
        </div>
        <div class="uitp-modal-body">
          <div class="uitp-field">
            <label class="uitp-label">Destination POST URL</label>
            <input type="text" id="uitp-endpoint-url" value="${config.endpoint}" style="background:#1C1C1F; border:1px solid #2C2C30; border-radius:8px; padding:10px 12px; color:#FFFFFF; font-family:monospace; font-size:12px; outline:none;" />
            <p style="font-size:11px; color:#71717A; margin-top:4px;">
              Default: <code>/api/tickets</code> (built-in mock API).<br>
              Or specify a Firestore REST API endpoint or mock API (Beeceptor, Mockoon, Webhook.site).
            </p>
          </div>

          <div class="uitp-field">
            <label class="uitp-label">Endpoint Preset</label>
            <div class="uitp-chips">
              <span class="uitp-chip active" id="uitp-preset-local">Mock API (/api/tickets)</span>
              <span class="uitp-chip" id="uitp-preset-firestore">Firestore REST Example</span>
            </div>
          </div>
        </div>
        <div class="uitp-modal-footer">
          <button class="uitp-btn uitp-btn-secondary" id="uitp-settings-test">Test Connection</button>
          <button class="uitp-btn uitp-btn-primary" id="uitp-settings-save">Save Settings</button>
        </div>
      </div>
    `;

    root.appendChild(modalBackdrop);

    const urlInput = modalBackdrop.querySelector('#uitp-endpoint-url');
    modalBackdrop.querySelector('#uitp-settings-close').onclick = () => modalBackdrop.remove();

    modalBackdrop.querySelector('#uitp-preset-local').onclick = () => {
      urlInput.value = '/api/tickets';
      config.endpointType = 'standard';
    };

    modalBackdrop.querySelector('#uitp-preset-firestore').onclick = () => {
      urlInput.value = 'https://firestore.googleapis.com/v1/projects/YOUR_PROJECT_ID/databases/(default)/documents/tickets';
      config.endpointType = 'firestore';
    };

    modalBackdrop.querySelector('#uitp-settings-test').onclick = async () => {
      const btn = modalBackdrop.querySelector('#uitp-settings-test');
      btn.textContent = 'Testing...';
      try {
        const res = await fetch(urlInput.value, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: 'Test Ticket', comment: 'Connection test', type: 'test' })
        });
        showToast(res.ok ? 'Connection successful (200/201)!' : `Server replied status: ${res.status}`);
      } catch (err) {
        showToast(`Connection failed: ${err.message}`);
      } finally {
        btn.textContent = 'Test Connection';
      }
    };

    modalBackdrop.querySelector('#uitp-settings-save').onclick = () => {
      config.endpoint = urlInput.value.trim() || '/api/tickets';
      localStorage.setItem(STORAGE_KEY_ENDPOINT, config.endpoint);
      localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(config));
      modalBackdrop.remove();
      showToast('Settings saved');
    };
  }

  function updateFabCount() {
    const countEl = document.getElementById('uitp-fab-count');
    if (countEl) countEl.textContent = ticketsList.length;
  }

  function showToast(msg) {
    const toast = document.createElement('div');
    toast.className = 'uitp-toast';
    toast.innerHTML = `
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#10B981" stroke-width="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
      <span>${msg}</span>
    `;
    root.appendChild(toast);
    setTimeout(() => {
      toast.style.transition = 'opacity 0.3s';
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 300);
    }, 2500);
  }

  console.log('UI Ticket Panel initialized. Press Alt+A or click Feedback button to report issues.');
})();
