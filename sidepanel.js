const SITES = {
  chatgpt: { url: "https://chatgpt.com/", origin: "https://chatgpt.com" },
  perplexity: { url: "https://www.perplexity.ai/", origin: "https://www.perplexity.ai" }
};
const MAX_PAGE_CHARS = 12000;

const $ = (sel) => document.querySelector(sel);
const statusEl = $("#status");
const questionEl = $("#question");
const includePageEl = $("#include-page");
let current = "chatgpt";
let requestSeq = 0;
const pending = new Map();

function setStatus(text) {
  statusEl.textContent = text;
  statusEl.title = text;
}

function frameFor(site) {
  return document.getElementById(`frame-${site}`);
}

// A site's service worker serves the page without our header rule applying, so drop it first.
async function loadFrame(site) {
  try {
    await chrome.browsingData.remove({ origins: [SITES[site].origin] }, { serviceWorkers: true });
  } catch (error) {
    console.warn("Service worker temizlenemedi:", error);
  }
  frameFor(site).src = SITES[site].url;
}

function show(site) {
  current = site;
  for (const tab of document.querySelectorAll(".tab")) {
    tab.classList.toggle("active", tab.dataset.site === site);
  }
  for (const frame of document.querySelectorAll("iframe")) {
    const active = frame.dataset.site === site;
    frame.classList.toggle("active", active);
    if (active && !frame.dataset.loaded) {
      frame.dataset.loaded = "1";
      loadFrame(site);
    }
  }
  chrome.storage.local.set({ lastSite: site });
}

async function readActivePage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("Aktif sekme bulunamadı.");
  const [{ result } = {}] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    args: [MAX_PAGE_CHARS],
    func: (max) => {
      const selection = String(window.getSelection() || "").trim();
      const text = (document.body?.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
      return {
        title: document.title,
        url: location.href,
        selection: selection.slice(0, max),
        text: text.slice(0, max),
        truncated: text.length > max
      };
    }
  });
  if (!result) throw new Error("Sayfa okunamadı.");
  return result;
}

function buildPrompt(question, page) {
  if (!page) return question;
  const body = page.selection
    ? `Sayfada seçtiğim metin:\n"""\n${page.selection}\n"""`
    : `Sayfa içeriği${page.truncated ? " (kısaltıldı)" : ""}:\n"""\n${page.text}\n"""`;
  return [
    "Şu an baktığım web sayfasıyla ilgili bir sorum var.",
    `Başlık: ${page.title}`,
    `Adres: ${page.url}`,
    "",
    body,
    "",
    `Sorum: ${question || "Bu sayfayı kısaca özetle."}`
  ].join("\n");
}

function sendToFrame(site, text, submit) {
  const frame = frameFor(site);
  const id = ++requestSeq;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      resolve(false);
    }, 15000);
    pending.set(id, (ok) => {
      clearTimeout(timer);
      resolve(ok);
    });
    frame.contentWindow.postMessage({ type: "aiyp:insert", id, text, submit }, SITES[site].origin);
  });
}

window.addEventListener("message", (event) => {
  const data = event.data;
  if (data?.type !== "aiyp:result") return;
  const site = Object.keys(SITES).find((key) => frameFor(key).contentWindow === event.source);
  if (!site || event.origin !== SITES[site].origin) return;
  pending.get(data.id)?.(data.ok);
  pending.delete(data.id);
});

async function ask(preset) {
  const question = preset ?? questionEl.value.trim();
  const includePage = preset ? true : includePageEl.checked;
  if (!question && !includePage) return;
  const site = current;
  const buttons = [$("#send"), $("#summarize")];
  buttons.forEach((button) => (button.disabled = true));
  let prompt = question;
  try {
    let page = null;
    if (includePage) {
      setStatus("Sayfa okunuyor...");
      try {
        page = await readActivePage();
      } catch (error) {
        if (preset) {
          setStatus("Bu sayfa okunamıyor (ör. brave:// sayfaları).");
          return;
        }
        setStatus("Bu sayfa okunamıyor (ör. brave:// sayfaları). Sadece soru gönderiliyor.");
      }
    }
    prompt = buildPrompt(question, page);
    setStatus("Gönderiliyor...");
    const ok = await sendToFrame(site, prompt, true);
    if (ok) {
      if (!preset) questionEl.value = "";
      setStatus(page ? `Gönderildi: ${page.title}` : "Gönderildi.");
    } else {
      await navigator.clipboard.writeText(prompt);
      setStatus("Kutuya yazılamadı; metin panoya kopyalandı, ⌘V ile yapıştır.");
    }
  } catch (error) {
    setStatus(`Hata: ${error.message}`);
  } finally {
    buttons.forEach((button) => (button.disabled = false));
  }
}

$("#ask").addEventListener("submit", (event) => {
  event.preventDefault();
  ask();
});

$("#summarize").addEventListener("click", () => {
  ask("Bu sayfayı Türkçe olarak özetle. Ana noktaları madde madde yaz.");
});

questionEl.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    ask();
  }
});

for (const tab of document.querySelectorAll(".tab")) {
  tab.addEventListener("click", () => show(tab.dataset.site));
}

$("#reload").addEventListener("click", () => loadFrame(current));

$("#newtab").addEventListener("click", () => {
  chrome.tabs.create({ url: SITES[current].url });
});

chrome.storage.local.get("lastSite").then(({ lastSite }) => {
  show(SITES[lastSite] ? lastSite : "chatgpt");
});
