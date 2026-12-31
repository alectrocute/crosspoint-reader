/**
 * CrossPoint WASM Demo Interface
 *
 * This file provides a clean JavaScript API on top of the Emscripten
 * compiled crosspoint.js, making the demo interface maintainable and
 * independent of the low-level Emscripten internals.
 */

// WebAssembly module wrapper
const CP = (function() {
  let module = null;
  let canvas = null;
  let statusEl = null;

  /**
   * Initialize the CrossPoint interface
   * @param {HTMLCanvasElement} canvasEl - The canvas element to use
   * @param {HTMLDivElement} statusElement - Status display element
   */
  function init(canvasEl, statusElement) {
    canvas = canvasEl;
    // The parameter must not shadow the closure's statusEl: with a same-named
    // parameter this was a self-assignment and the status never updated.
    statusEl = statusElement;
  }

  /**
   * Called by Emscripten when the WebAssembly module loads
   * Exposes the module to the global scope for HTML/JS interaction
   */
  function onModuleLoaded() {
    // Get the actual module from global scope
    module = window.Module;

    if (!module) {
      console.error("Module not found on window.Module");
      return;
    }

    // Ensure module has the canvas reference
    if (!module.canvas) {
      module.canvas = canvas;
    }

    // Set up logger if not provided
    if (!module.print) {
      module.print = console.log.bind(console);
    }

    if (!module.printErr) {
      module.printErr = console.error.bind(console);
    }

    // Chain to the page's callback instead of replacing it: demo.html relies on
    // its own onRuntimeInitialized to mark the app ready and enable controls.
    const pageOnRuntimeInitialized = module.onRuntimeInitialized;
    module.onRuntimeInitialized = function() {
      if (typeof pageOnRuntimeInitialized === "function") {
        pageOnRuntimeInitialized();
      }
      module.print("CrossPoint Reader initialized");
      // Call any user-defined initialization
      if (typeof userInit === "function") {
        userInit(module);
      }
    };
  }

  /**
   * Set status text with optional percentage
   * @param {string} text - Status text
   * @param {number} current - Current page/spine (for percentage)
   * @param {number} total - Total pages/spines (for percentage)
   */
  function setStatus(text, current = null, total = null) {
    if (!statusEl) {
      return;
    }

    // Write to the status element directly. Calling module.setStatus here would
    // re-enter the page's Module.setStatus, which forwards back to CP.setStatus.
    // Format as "Title (current/total) %" if percentages provided
    if (current !== null && total !== null) {
      const percent = Math.round((current / total) * 100);
      statusEl.textContent = `${text} (${current}/${total}) ${percent}%`;
    } else {
      statusEl.textContent = text;
    }
  }

  /**
   * Handle button press/release
   * @param {number} buttonId - Button identifier (0-6)
   * @param {boolean} down - True for press, false for release
   */
  function setButton(buttonId, down) {
    if (!module || !module.ccall) {
      return;
    }

    module.ccall("cp_wasm_button", null, ["number", "number"], [buttonId, down ? 1 : 0]);
  }

  /**
   * Handle tap on the screen
   * @param {number} x - Normalized X coordinate (0-1)
   * @param {number} y - Normalized Y coordinate (0-1)
   * @param {boolean} down - True for tap start, false for tap end
   */
  function setTap(x, y, down) {
    if (!module || !module.ccall) {
      return;
    }

    module.ccall("cp_wasm_tap", null, ["number", "number", "number"], [x, y, down ? 1 : 0]);
  }

  /**
   * Get current width of the canvas
   * @returns {number} Canvas width in pixels
   */
  function getCanvasWidth() {
    if (!canvas) {
      return 480;
    }
    const rect = canvas.getBoundingClientRect();
    return rect.width;
  }

  /**
   * Get current height of the canvas
   * @returns {number} Canvas height in pixels
   */
  function getCanvasHeight() {
    if (!canvas) {
      return 800;
    }
    const rect = canvas.getBoundingClientRect();
    return rect.height;
  }

  /**
   * Register a custom initialization callback
   * @param {Function} callback - Function to call after module loads
   */
  function onInit(callback) {
    window.userInit = callback;
  }

  return {
    init,
    onModuleLoaded,
    setStatus,
    setButton,
    setTap,
    getCanvasWidth,
    getCanvasHeight,
    onInit
  };
})();
