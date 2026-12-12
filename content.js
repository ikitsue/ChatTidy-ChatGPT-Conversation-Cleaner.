const conversationPath = /^\/c\/([^/]+)/;
const deleteActionPattern = /\b(delete|supprimer)\b/;
const moreOptionsPattern = /more|option|menu|action|plus d'options|options supplémentaires/i;

function getConversationId(href) {
  try {
    const url = new URL(href, location.origin);
    if (url.origin !== location.origin) return null;
    return url.pathname.match(conversationPath)?.[1] || null;
  } catch {
    return null;
  }
}

function listConversations() {
  const byId = new Map();
  for (const link of document.querySelectorAll('a[href*="/c/"]')) {
    const id = getConversationId(link.href);
    if (!id || byId.has(id)) continue;
    const title = link.innerText.trim().replace(/\s+/g, " ") || "Untitled conversation";
    byId.set(id, { id, title });
  }
  return [...byId.values()];
}

function normalizedText(value) {
  const text = typeof value === "string"
    ? value
    : value?.innerText || value?.textContent || "";
  return String(text)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase();
}

function findShowMoreButton(container) {
  let scope = container;
  const matches = (candidate) => {
    if (!visible(candidate)) return false;
    const labels = [
      candidate.innerText,
      candidate.getAttribute("aria-label"),
      candidate.getAttribute("title")
    ];
    return labels.some((label) =>
      /^(afficher plus|voir plus|show more|load more)( de)?( conversations?| chats?)?$/.test(normalizedText(label))
    );
  };

  for (let depth = 0; depth < 3 && scope; depth += 1, scope = scope.parentElement) {
    const button = [...scope.querySelectorAll("button, [role='button']")].find(matches);
    if (button) return button;
    if (scope.matches("aside, nav, [role='navigation']")) break;
  }
  return [...document.querySelectorAll("button, [role='button']")].find(matches) || null;
}

function findSidebarScrollContainer() {
  const links = document.querySelectorAll('a[href*="/c/"]');
  for (const link of links) {
    let container = link.parentElement;
    for (let depth = 0; depth < 12 && container; depth += 1, container = container.parentElement) {
      const overflowY = getComputedStyle(container).overflowY;
      if (
        container !== document.body &&
        container !== document.documentElement &&
        ["auto", "scroll", "overlay", "hidden"].includes(overflowY) &&
        container.scrollHeight > container.clientHeight + 2
      ) {
        return container;
      }
    }
  }
  return null;
}

async function scanAllConversations() {
  const conversations = new Map(listConversations().map((conversation) => [conversation.id, conversation]));
  const container = findSidebarScrollContainer();
  const originalScrollTop = container ? container.scrollTop : 0;
  let stableBottomPasses = 0;
  let showMoreClicks = 0;
  let complete = false;
  let reason = container
    ? "The scan reached its safety limit before confirming the end of the list."
    : 'No scrollable panel or "Show more" button was detected.';

  try {
    for (let step = 0; step < 100; step += 1) {
      const previousTop = container ? container.scrollTop : 0;
      if (container) {
        const maximumTop = container.scrollHeight - container.clientHeight;
        container.scrollTop = Math.min(
          previousTop + Math.max(Math.floor(container.clientHeight * 0.8), 150),
          maximumTop
        );
        await wait(250);
      }

      const previousCount = conversations.size;
      for (const conversation of listConversations()) {
        conversations.set(conversation.id, conversation);
      }
      chrome.runtime.sendMessage({
        type: "SCAN_PROGRESS",
        found: conversations.size
      }).catch(() => {});

      const reachedBottom = container &&
        container.scrollTop >= container.scrollHeight - container.clientHeight - 2;
      const stalled = container && container.scrollTop === previousTop && !reachedBottom;
      const atBottom = !container || reachedBottom || stalled;
      if (atBottom) {
        const heightAtBottom = container ? container.scrollHeight : 0;
        await wait(500);
        for (const conversation of listConversations()) {
          conversations.set(conversation.id, conversation);
        }

        const showMoreButton = findShowMoreButton(container);
        if (showMoreButton) {
          if (showMoreClicks >= 100) {
            reason = 'The "Show more" button is still present after 100 clicks.';
            break;
          }
          if (showMoreButton.disabled) {
            continue;
          }

          const previousCount = conversations.size;
          const previousHeight = container ? container.scrollHeight : 0;
          showMoreButton.click();
          showMoreClicks += 1;
          const loadedMore = await waitFor(() => {
            const currentButton = findShowMoreButton(container);
            return (
              listConversations().length > previousCount ||
              (container && container.scrollHeight !== previousHeight) ||
              !currentButton
            );
          }, 3000);
          for (const conversation of listConversations()) {
            conversations.set(conversation.id, conversation);
          }
          chrome.runtime.sendMessage({
            type: "SCAN_PROGRESS",
            found: conversations.size,
            showMoreClicks
          }).catch(() => {});
          if (!loadedMore && conversations.size === previousCount) {
            reason = 'The "Show more" button did not load any new conversations.';
            break;
          }
          stableBottomPasses = 0;
          continue;
        }

        if (!container) {
          complete = showMoreClicks > 0;
          reason = complete
            ? ""
            : 'No "Show more" button was detected, so the full history could not be confirmed.';
          break;
        }

        if (stalled) {
          reason = 'The detected panel would not scroll further, and no "Show more" button was found.';
          break;
        }

        if (heightAtBottom === container.scrollHeight && previousCount === conversations.size) {
          stableBottomPasses += 1;
        } else {
          stableBottomPasses = 0;
        }
        if (stableBottomPasses >= 2) {
          complete = true;
          reason = "";
          break;
        }
      }
    }
  } finally {
    if (container) container.scrollTop = originalScrollTop;
  }

  return { conversations: [...conversations.values()], complete, reason, showMoreClicks };
}

function visible(element) {
  return Boolean(element && (element.offsetWidth || element.offsetHeight || element.getClientRects().length));
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function waitFor(getValue, timeout = 2500) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const value = getValue();
    if (value) return value;
    await wait(100);
  }
  return null;
}

function findConversationLink(id) {
  return [...document.querySelectorAll('a[href*="/c/"]')]
    .find((link) => getConversationId(link.href) === id);
}

function findOptionsButton(link) {
  let container = link;
  for (let depth = 0; depth < 6 && container; depth += 1, container = container.parentElement) {
    const buttons = [...container.querySelectorAll("button")].filter(visible);
    const labelled = buttons.find((button) => {
      const label = `${button.getAttribute("aria-label") || ""} ${button.getAttribute("title") || ""}`;
      return moreOptionsPattern.test(label);
    });
    if (labelled) return labelled;
  }
  return null;
}

function findDeleteAction() {
  const isDeleteAction = (element) => {
    if (!visible(element)) return false;
    const labels = [
      element.innerText,
      element.getAttribute("aria-label"),
      element.getAttribute("title"),
      element.getAttribute("aria-description"),
      element.getAttribute("data-testid")
    ];
    return labels.some((label) => deleteActionPattern.test(normalizedText(label)));
  };
  const selectors = '[role="menuitem"], [role="button"], button, [data-testid*="delete" i]';
  const openMenus = [...document.querySelectorAll('[role="menu"]')].filter(visible);

  for (const menu of openMenus) {
    const action = [...menu.querySelectorAll(selectors)].find(isDeleteAction);
    if (action) return action;
  }

  return [...document.querySelectorAll(selectors)].find(isDeleteAction) || null;
}

function getVisibleMenuLabels() {
  return [...document.querySelectorAll('[role="menuitem"]')]
    .filter(visible)
    .map((item) => normalizedText(item))
    .filter(Boolean);
}

function findConfirmationDialog() {
  return [...document.querySelectorAll('[role="alertdialog"], [role="dialog"]')].find(visible);
}

function openChatActions(button) {
  if (typeof PointerEvent === "undefined") {
    button.click();
    return;
  }
  button.dispatchEvent(new PointerEvent("pointerdown", {
    bubbles: true,
    cancelable: true,
    composed: true,
    pointerType: "mouse",
    button: 0,
    buttons: 1,
    isPrimary: true
  }));
}

async function deleteConversation(id) {
  const link = findConversationLink(id);
  if (!link) return { id, ok: false, error: "Conversation not found in the sidebar." };

  const optionsButton = findOptionsButton(link);
  if (!optionsButton) {
    return { id, ok: false, error: "Chat actions button not found; no action was taken." };
  }
  openChatActions(optionsButton);

  let menu = await waitFor(() =>
    [...document.querySelectorAll('[role="menu"]')].find(visible)
  , 1000);
  if (!menu) {
    optionsButton.click();
    menu = await waitFor(() =>
      [...document.querySelectorAll('[role="menu"]')].find(visible)
    , 1500);
  }
  if (!menu) {
    return { id, ok: false, error: 'The chat actions menu did not open.' };
  }

  const deleteAction = await waitFor(findDeleteAction);
  if (!deleteAction) {
    const labels = getVisibleMenuLabels();
    return {
      id,
      ok: false,
      error: labels.length
        ? `Delete option not found. Menu options detected: ${labels.join(", ")}.`
        : "No visible menu items appeared after opening chat actions."
    };
  }
  deleteAction.click();

  const dialog = await waitFor(findConfirmationDialog);
  if (dialog) {
    const confirmButton = [...dialog.querySelectorAll("button, [role='button']")]
      .filter(visible)
      .find((button) => {
        const labels = [
          button.innerText,
          button.getAttribute("aria-label"),
          button.getAttribute("title")
        ];
        return labels.some((label) => deleteActionPattern.test(normalizedText(label)));
      });
    if (!confirmButton) return { id, ok: false, error: "Could not identify the confirmation button; deletion was not confirmed." };
    confirmButton.click();
  }

  const disappeared = await waitFor(() => !findConversationLink(id), 5000);
  if (!disappeared) {
    return { id, ok: false, error: "The conversation is still present after the deletion attempt." };
  }
  return { id, ok: true };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "LOAD_ALL_CONVERSATIONS") {
    scanAllConversations()
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((error) => sendResponse({ ok: false, error: error.message || "Could not scan the ChatGPT sidebar." }));
    return true;
  }

  if (message?.type === "DELETE_CONVERSATIONS") {
    (async () => {
      const results = [];
      for (const [index, id] of message.ids.entries()) {
        results.push(await deleteConversation(id));
        chrome.runtime.sendMessage({
          type: "DELETE_PROGRESS",
          completed: index + 1,
          total: message.ids.length
        }).catch(() => {});
        await wait(300);
      }
      sendResponse({ ok: true, results });
    })().catch((error) => {
      sendResponse({ ok: false, error: error.message || "An error occurred during deletion." });
    });
    return true;
  }

  return false;
});
