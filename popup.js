const historyKey = "deletionHistory";
const scanButton = document.querySelector("#scan");
const statsButton = document.querySelector("#stats-button");
const backButton = document.querySelector("#back-button");
const deleteButton = document.querySelector("#delete");
const selectAll = document.querySelector("#select-all");
const conversationList = document.querySelector("#conversations");
const conversationsView = document.querySelector("#conversations-view");
const statsView = document.querySelector("#stats-view");
const status = document.querySelector("#status");
const statusBox = document.querySelector("#status-box");
const statsCount = document.querySelector("#stats-count");
const historyStatus = document.querySelector("#history-status");
const historyList = document.querySelector("#history-list");
const historyEmpty = document.querySelector("#history-empty");

let conversations = [];
let busy = false;

function setStatus(message, inProgress = false) {
  status.textContent = message;
  statusBox.classList.toggle("is-busy", inProgress);
}

function selectedIds() {
  return [...conversationList.querySelectorAll("input[type=checkbox]:checked")]
    .map((checkbox) => checkbox.dataset.id);
}

function updateDeleteButton() {
  deleteButton.disabled = busy || selectedIds().length === 0;
}

function setBusy(next) {
  busy = next;
  scanButton.disabled = busy;
  statsButton.disabled = busy;
  backButton.disabled = busy;
  selectAll.disabled = busy || conversations.length === 0;
  updateDeleteButton();
}

function renderConversations(items) {
  conversations = items;
  conversationList.replaceChildren();

  for (const conversation of conversations) {
    const row = document.createElement("li");
    const checkbox = document.createElement("input");
    const title = document.createElement("span");

    checkbox.type = "checkbox";
    checkbox.dataset.id = conversation.id;
    checkbox.addEventListener("change", updateDeleteButton);
    title.className = "conversation-title";
    title.textContent = conversation.title;
    row.append(checkbox, title);
    conversationList.append(row);
  }

  selectAll.checked = false;
  selectAll.disabled = conversations.length === 0 || busy;
  updateDeleteButton();
}

function isHistoryRecord(record) {
  return Boolean(
    record &&
    typeof record.title === "string" &&
    typeof record.deletedAt === "string" &&
    !Number.isNaN(Date.parse(record.deletedAt))
  );
}

async function readDeletionHistory() {
  const stored = await chrome.storage.local.get(historyKey);
  const records = stored[historyKey] === undefined ? [] : stored[historyKey];
  if (!Array.isArray(records) || !records.every(isHistoryRecord)) {
    throw new Error("The locally stored deletion history has an invalid format.");
  }
  return [...records].sort((a, b) => Date.parse(b.deletedAt) - Date.parse(a.deletedAt));
}

async function saveDeletionHistory(newRecords) {
  if (newRecords.length === 0) return;
  const existingRecords = await readDeletionHistory();
  await chrome.storage.local.set({
    [historyKey]: [...newRecords, ...existingRecords]
  });
}

function formatDeletionDate(value) {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

function renderHistory(records) {
  historyList.replaceChildren();
  for (const record of records) {
    const item = document.createElement("li");
    const details = document.createElement("div");
    const title = document.createElement("strong");
    const date = document.createElement("time");

    item.className = "history-card";
    details.className = "history-details";
    title.className = "history-title";
    title.textContent = record.title;
    date.className = "history-date";
    date.dateTime = record.deletedAt;
    date.textContent = `Deleted ${formatDeletionDate(record.deletedAt)}`;
    details.append(title, date);
    item.append(details);
    historyList.append(item);
  }

  statsCount.textContent = `${records.length} deletion${records.length === 1 ? "" : "s"} saved locally`;
  historyEmpty.hidden = records.length !== 0;
}

async function showStats() {
  if (busy) return;
  conversationsView.hidden = true;
  statsView.hidden = false;
  statsButton.disabled = true;
  backButton.disabled = true;
  statsCount.textContent = "Loading local history…";
  historyStatus.textContent = "";
  historyEmpty.hidden = true;

  try {
    renderHistory(await readDeletionHistory());
  } catch (error) {
    statsCount.textContent = "History unavailable";
    historyStatus.textContent = error.message || "Could not read local deletion history.";
  } finally {
    statsButton.disabled = false;
    backButton.disabled = false;
  }
}

function showConversations() {
  if (busy) return;
  statsView.hidden = true;
  conversationsView.hidden = false;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) {
    throw new Error("No active browser tab was found.");
  }
  return tab;
}

async function sendToActiveTab(message) {
  const tab = await getActiveTab();
  return chrome.tabs.sendMessage(tab.id, message);
}

async function scan() {
  if (busy) return;
  setBusy(true);
  setStatus("Scanning the ChatGPT sidebar…", true);

  try {
    const response = await sendToActiveTab({ type: "LOAD_ALL_CONVERSATIONS" });
    if (!response || !response.ok) {
      throw new Error(response?.error || "Could not read the ChatGPT sidebar.");
    }
    renderConversations(response.conversations);
    setStatus(
      `${response.conversations.length} conversation${response.conversations.length === 1 ? "" : "s"} found` +
      (response.showMoreClicks ? ` (${response.showMoreClicks} “Show more” click${response.showMoreClicks === 1 ? "" : "s"}).` : ".") +
      (response.complete ? " End of list reached." : ` Scan incomplete: ${response.reason || "end of list not confirmed"}`)
    );
  } catch (error) {
    renderConversations([]);
    setStatus(error.message || "Could not communicate with ChatGPT.");
  } finally {
    setBusy(false);
  }
}

selectAll.addEventListener("change", () => {
  for (const checkbox of conversationList.querySelectorAll("input[type=checkbox]")) {
    checkbox.checked = selectAll.checked;
  }
  updateDeleteButton();
});

scanButton.addEventListener("click", scan);
statsButton.addEventListener("click", showStats);
backButton.addEventListener("click", showConversations);

deleteButton.addEventListener("click", async () => {
  const ids = selectedIds();
  if (ids.length === 0 || busy) return;

  const count = ids.length;
  if (!window.confirm(`Permanently delete ${count} conversation${count === 1 ? "" : "s"}? This cannot be undone.`)) {
    return;
  }

  const originalConversations = conversations;
  const titleById = new Map(originalConversations.map((conversation) => [conversation.id, conversation.title]));
  setBusy(true);
  setStatus(`Deleting conversations (0/${count})…`, true);

  try {
    const response = await sendToActiveTab({ type: "DELETE_CONVERSATIONS", ids });
    if (!response || !response.ok || !Array.isArray(response.results)) {
      throw new Error(response?.error || "The deletion request returned an invalid response.");
    }

    const failures = response.results.filter((result) => !result.ok);
    const failureDetails = failures.map((result) =>
      `${titleById.get(result.id) || result.id}: ${result.error || "Unspecified error"}`
    );
    const successfulResults = response.results.filter((result) => result.ok);
    const deletedAt = new Date().toISOString();
    const historyRecords = successfulResults.map((result) => ({
      title: titleById.get(result.id) || "Untitled conversation",
      deletedAt
    }));

    let historyError = "";
    try {
      await saveDeletionHistory(historyRecords);
    } catch (error) {
      historyError = ` Local history could not be saved: ${error.message || "storage error"}`;
    }

    const failedIds = new Set(failures.map((result) => result.id));
    renderConversations(originalConversations.filter((conversation) => failedIds.has(conversation.id)));
    setStatus(
      `${successfulResults.length} deleted, ${failures.length} failed.` +
      (failureDetails.length ? ` ${failureDetails.join(" | ")}` : "") +
      historyError
    );
  } catch (error) {
    setStatus(error.message || "An error occurred during deletion. Refresh the list to verify.");
  } finally {
    setBusy(false);
  }
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "SCAN_PROGRESS") {
    setStatus(
      `Scanning… ${message.found} conversation${message.found === 1 ? "" : "s"} found` +
      (message.showMoreClicks ? `; clicked “Show more” ${message.showMoreClicks} time${message.showMoreClicks === 1 ? "" : "s"}.` : "."),
      true
    );
  }
  if (message?.type === "DELETE_PROGRESS") {
    setStatus(`Deleting conversations (${message.completed}/${message.total})…`, true);
  }
});
