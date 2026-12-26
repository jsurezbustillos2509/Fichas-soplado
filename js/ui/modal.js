// Gestor único LIFO de modales con focus trap, inert en fondo y restauración de foco.

const stack = [];
let keyListenerBound = false;
let bgLocked = false;
const bgState = new WeakMap();

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  '[tabindex]:not([tabindex="-1"])'
].join(",");

function getBgTargets() {
  return [document.querySelector("#app"), document.querySelector(".topbar")].filter(Boolean);
}

function setBackgroundLocked(lock) {
  if (lock === bgLocked) return;
  bgLocked = lock;
  const targets = getBgTargets();

  for (const el of targets) {
    if (lock) {
      const prev = {
        inert: "inert" in el ? Boolean(el.inert) : null,
        ariaHidden: el.getAttribute("aria-hidden")
      };
      bgState.set(el, prev);
      if ("inert" in el) {
        el.inert = true;
      } else {
        el.setAttribute("aria-hidden", "true");
      }
    } else {
      const prev = bgState.get(el);
      if ("inert" in el) {
        el.inert = Boolean(prev?.inert);
      } else if (prev?.ariaHidden === null || prev?.ariaHidden === undefined) {
        el.removeAttribute("aria-hidden");
      } else {
        el.setAttribute("aria-hidden", prev.ariaHidden);
      }
      bgState.delete(el);
    }
  }
}

function isVisible(el) {
  if (!el || el.hidden || el.closest("[hidden]")) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  return el.getClientRects().length > 0;
}

function getFocusable(root) {
  if (!root) return [];
  return [...root.querySelectorAll(FOCUSABLE_SELECTOR)].filter(isVisible);
}

function focusElement(target, root) {
  let el = null;
  if (typeof target === "string") {
    el = root?.querySelector(target) || document.querySelector(target);
  } else if (target && typeof target.focus === "function") {
    el = target;
  }
  if (!el || !isVisible(el)) {
    const list = getFocusable(root);
    el = list[0] || root;
  }
  if (!el) return;
  try {
    if (el === root && !el.hasAttribute("tabindex")) {
      el.setAttribute("tabindex", "-1");
    }
    el.focus({ preventScroll: true });
  } catch (e) {
    try { el.focus(); } catch (_) {}
  }
}

function onGlobalKeydown(e) {
  if (!stack.length) return;
  const top = stack[stack.length - 1];

  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    closeTopModal();
    return;
  }

  if (e.key === "Tab") {
    const focusable = getFocusable(top.wrapper);
    if (!focusable.length) {
      e.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    const inside = top.wrapper.contains(active);

    if (e.shiftKey) {
      if (!inside || active === first) {
        e.preventDefault();
        last.focus();
      }
    } else if (!inside || active === last) {
      e.preventDefault();
      first.focus();
    }
  }
}

function bindGlobalKeyListener() {
  if (keyListenerBound) return;
  document.addEventListener("keydown", onGlobalKeydown, true);
  keyListenerBound = true;
}

function removeEntry(index, { restoreFocus = true } = {}) {
  const [entry] = stack.splice(index, 1);
  if (!entry) return false;

  if (entry.wrapper && entry.wrapper.parentNode) {
    entry.wrapper.parentNode.removeChild(entry.wrapper);
  }

  if (stack.length === 0) {
    setBackgroundLocked(false);
  }

  if (typeof entry.onClose === "function") {
    try {
      entry.onClose();
    } catch (e) {
      console.error("[modal] error en onClose:", e);
    }
  }

  if (restoreFocus && entry.prevFocus && entry.prevFocus.isConnected) {
    try {
      entry.prevFocus.focus({ preventScroll: true });
    } catch (e) {
      try { entry.prevFocus.focus(); } catch (_) {}
    }
  }

  return true;
}

export function hasOpenModal() {
  return stack.length > 0;
}

export function openModal({
  id,
  html,
  container = "#ovbox",
  onClose,
  isDirty,
  initialFocus,
  closeOnBackdrop = true,
  backdropSelector
} = {}) {
  const host = typeof container === "string" ? document.querySelector(container) : container;
  if (!host || !id) return null;

  bindGlobalKeyListener();

  const existingIdx = stack.findIndex((m) => m.id === id);
  let prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (existingIdx !== -1) {
    prevFocus = stack[existingIdx].prevFocus || prevFocus;
    removeEntry(existingIdx, { restoreFocus: false });
  }

  const wrapper = document.createElement("div");
  wrapper.className = "modal-layer";
  wrapper.dataset.modalId = String(id);
  wrapper.innerHTML = html || "";

  if (closeOnBackdrop) {
    wrapper.addEventListener("click", (e) => {
      const top = stack[stack.length - 1];
      if (!top || top.id !== id) return;
      const hitBackdrop = backdropSelector
        ? e.target instanceof Element && e.target.matches(backdropSelector)
        : e.target === wrapper.firstElementChild || e.target === wrapper;
      if (hitBackdrop) closeModal(id);
    });
  }

  host.appendChild(wrapper);

  const entry = {
    id: String(id),
    wrapper,
    onClose,
    isDirty,
    prevFocus
  };
  stack.push(entry);
  setBackgroundLocked(true);

  const rootForFocus = wrapper.firstElementChild || wrapper;
  requestAnimationFrame(() => {
    if (stack[stack.length - 1] !== entry) return;
    focusElement(initialFocus, rootForFocus);
  });

  return wrapper;
}

export function closeModal(id, opts = {}) {
  const idx = stack.findIndex((m) => m.id === String(id));
  if (idx === -1) return false;

  const entry = stack[idx];
  const force = Boolean(opts?.force);
  if (!force && typeof entry.isDirty === "function" && entry.isDirty()) {
    const ok = window.confirm("Hay cambios sin guardar. ¿Descartar y cerrar?");
    if (!ok) return false;
  }

  const isTop = idx === stack.length - 1;
  return removeEntry(idx, { restoreFocus: isTop && opts?.restoreFocus !== false });
}

export function closeTopModal(opts = {}) {
  if (!stack.length) return false;
  const top = stack[stack.length - 1];
  return closeModal(top.id, opts);
}

export function closeAllModals(opts = {}) {
  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    const closed = closeModal(top.id, {
      ...opts,
      restoreFocus: stack.length === 1 && opts?.restoreFocus !== false
    });
    if (!closed) return false;
  }
  return true;
}
