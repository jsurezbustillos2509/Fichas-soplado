// Selector de turno / supervisor activo en el dispositivo
import { $, esc } from "./bloques.js";
import { openModal, closeModal } from "./modal.js";

export const SUPERVISORES = ["Denar", "Fabricio", "Jaime"];
export const STORAGE_KEY = "fp-active-supervisor-v1";

const VALID_VALUES = new Set([...SUPERVISORES, "operador"]);

export function getActiveSupervisor() {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const trimmed = String(raw).trim();
    if (VALID_VALUES.has(trimmed)) return trimmed;
    return null;
  } catch (e) {
    return null;
  }
}

export function isSupervisorSelected() {
  const val = getActiveSupervisor();
  return Boolean(val && SUPERVISORES.includes(val));
}

export function setActiveSupervisor(val) {
  const clean = val === null || val === undefined ? "" : String(val).trim();
  const next = VALID_VALUES.has(clean) ? clean : null;
  try {
    if (typeof localStorage !== "undefined") {
      if (next) localStorage.setItem(STORAGE_KEY, next);
      else localStorage.removeItem(STORAGE_KEY);
    }
  } catch (e) {}

  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    try {
      window.dispatchEvent(new CustomEvent("fp:supervisor-changed", { detail: { supervisor: next } }));
    } catch (e) {}
  }
  return next;
}

export function formatSupervisorLabel(val) {
  if (val && SUPERVISORES.includes(val)) return val;
  if (val === "operador") return "Operador";
  return "Elegir turno";
}

export function openTurnoSelectorModal({ dismissible = true, onSelect = null } = {}) {
  const current = getActiveSupervisor();

  const cardsHtml = SUPERVISORES.map((name, idx) => {
    const isAct = current === name;
    const initial = name.charAt(0).toUpperCase();
    return `
      <button class="turno-sup-card${isAct ? " is-active" : ""}" type="button" data-sup-pick="${esc(name)}" style="--d:${idx * 55}ms" aria-pressed="${isAct ? "true" : "false"}">
        <span class="turno-sup-avatar" aria-hidden="true">${esc(initial)}</span>
        <span class="turno-sup-meta">
          <b>${esc(name)}</b>
          <small>Supervisor de turno</small>
        </span>
        <span class="turno-sup-check" aria-hidden="true">${isAct ? "Activo" : "→"}</span>
      </button>`;
  }).join("");

  const ov = openModal({
    id: "turno-selector",
    container: "#ovbox",
    backdropSelector: "#turno-sup-ov",
    closeOnBackdrop: dismissible,
    initialFocus: current && SUPERVISORES.includes(current)
      ? `[data-sup-pick="${current}"]`
      : "[data-sup-pick]",
    html: `
      <div class="ov turno-sup-ov" id="turno-sup-ov" role="dialog" aria-modal="true" aria-labelledby="turno-sup-title">
        <div class="ovin turno-sup-modal">
          <div class="turno-sup-head">
            <div>
              <span class="sk-tag">IDENTIDAD DE TURNO</span>
              <h3 id="turno-sup-title">¿En qué turno estás?</h3>
              <p class="turno-sup-sub">Elige tu supervisor para registrar producción e identificar el historial del turno.</p>
            </div>
            ${dismissible ? `<button class="btn ghost crono-close" id="turno-sup-x" type="button" aria-label="Cerrar selector de turno">✕</button>` : ""}
          </div>

          <div class="turno-sup-grid" role="group" aria-label="Supervisores de turno">
            ${cardsHtml}
          </div>

          <div class="turno-sup-foot">
            <button class="btn ghost turno-sup-op-btn${current === "operador" ? " is-active" : ""}" type="button" data-sup-pick="operador">
              Solo consulta / Operador
            </button>
          </div>
        </div>
      </div>`
  });

  if (!ov) return null;

  ov.querySelectorAll("[data-sup-pick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const val = btn.dataset.supPick;
      const saved = setActiveSupervisor(val);
      closeModal("turno-selector", { force: true });
      if (typeof onSelect === "function") onSelect(saved);
    });
  });

  $("#turno-sup-x", ov)?.addEventListener("click", () => closeModal("turno-selector"));
  return ov;
}
