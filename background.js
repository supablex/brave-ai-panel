const AI_DOMAINS = ["chatgpt.com", "openai.com", "perplexity.ai"];

// Strip frame-blocking headers only for frames loaded by this extension (or by the AI sites inside it).
async function installFrameRules() {
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [1],
    addRules: [
      {
        id: 1,
        priority: 1,
        action: {
          type: "modifyHeaders",
          responseHeaders: [
            { header: "x-frame-options", operation: "remove" },
            { header: "content-security-policy", operation: "remove" },
            { header: "content-security-policy-report-only", operation: "remove" }
          ]
        },
        condition: {
          resourceTypes: ["sub_frame"],
          requestDomains: AI_DOMAINS,
          initiatorDomains: [chrome.runtime.id, ...AI_DOMAINS]
        }
      }
    ]
  });
}

chrome.runtime.onInstalled.addListener(installFrameRules);
chrome.runtime.onStartup.addListener(installFrameRules);

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);
