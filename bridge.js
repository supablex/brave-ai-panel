// Runs inside the ChatGPT / Perplexity frames of the side panel and fills their prompt box.
(() => {
  if (window.top === window) return;
  const PANEL_ORIGIN = `chrome-extension://${chrome.runtime.id}`;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const INPUT_SELECTORS = ["#prompt-textarea", "#ask-input", "textarea", '[contenteditable="true"]'];
  const SEND_SELECTORS = [
    '[data-testid="send-button"]',
    "#composer-submit-button",
    '[data-testid="submit-button"]',
    'button[aria-label="Submit"]'
  ];

  const isVisible = (el) => {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };

  function findInput() {
    for (const selector of INPUT_SELECTORS) {
      for (const el of document.querySelectorAll(selector)) {
        if (isVisible(el) && !el.disabled) return el;
      }
    }
    return null;
  }

  async function waitFor(fn, timeout) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const value = fn();
      if (value) return value;
      await sleep(200);
    }
    return null;
  }

  function insertText(el, text) {
    el.focus();
    if (el instanceof HTMLTextAreaElement) {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set;
      setter.call(el, el.value.trim() ? `${el.value}\n${text}` : text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);

    const data = new DataTransfer();
    data.setData("text/plain", text);
    const paste = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
    el.dispatchEvent(paste);
    if (!paste.defaultPrevented) document.execCommand("insertText", false, text);
  }

  function findSendButton(input) {
    for (const selector of SEND_SELECTORS) {
      const button = document.querySelector(selector);
      if (button) return button;
    }
    return input.closest("form")?.querySelector('button[type="submit"]') || null;
  }

  const isEnabled = (button) => !button.disabled && button.getAttribute("aria-disabled") !== "true";

  async function submit(input) {
    // Long pastes may become uploads; wait until the send button is enabled.
    const button = await waitFor(() => {
      const candidate = findSendButton(input);
      return candidate && isEnabled(candidate) ? candidate : null;
    }, 10000);
    if (button) {
      button.click();
      return;
    }
    input.focus();
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true })
    );
  }

  window.addEventListener("message", async (event) => {
    if (event.origin !== PANEL_ORIGIN || event.source !== window.parent) return;
    const data = event.data;
    if (data?.type !== "aiyp:insert" || typeof data.text !== "string") return;

    let ok = false;
    try {
      const input = await waitFor(findInput, 10000);
      if (input) {
        insertText(input, data.text);
        await sleep(400);
        if (data.submit) await submit(input);
        ok = true;
      }
    } catch (error) {
      console.error("AI Yan Panel:", error);
    }
    window.parent.postMessage({ type: "aiyp:result", id: data.id, ok }, PANEL_ORIGIN);
  });
})();
