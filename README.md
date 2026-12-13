# ChatTidy

ChatTidy is a browser extension for reviewing and deleting ChatGPT conversations from the sidebar. It lets you scan older chats, choose what to remove, and keep a local record of successful deletions.

> **Warning:** Deleting a conversation is permanent. ChatTidy asks for confirmation before deleting the selected conversations.

## Features

- Scan conversations currently shown in the ChatGPT sidebar.
- Click **Show more** when available to load older conversations.
- Select individual conversations or select all scanned conversations.
- Delete selected conversations one at a time after confirmation.
- Open **Stats** to view the title and local date and time of each successful deletion.
- Keep deletion history in the current browser profile; it is not uploaded or synced.

## Install

ChatTidy is currently distributed as an unpacked extension:

1. Open `chrome://extensions` in Chrome or `brave://extensions` in Brave.
2. Turn on **Developer mode**.
3. Choose **Load unpacked**.
4. Select the ChatTidy project folder containing `manifest.json`.
5. Open or refresh ChatGPT, then select the ChatTidy toolbar icon.

## Use

1. Open ChatGPT in the active browser tab.
2. Select the ChatTidy icon and click **Refresh conversation list**. ChatTidy scans the sidebar and clicks **Show more** when it finds that button.
3. Select the conversations you want to delete.
4. Click **Delete selected** and confirm the permanent deletion.
5. Select **Stats** to view the saved deletion history.

The scan depends on ChatGPT's current interface. If ChatTidy reports an incomplete scan, scroll the ChatGPT sidebar to load more conversations and scan again.

## Local history and privacy

The Stats view stores only the conversation title and deletion timestamp, using `chrome.storage.local` in the current browser profile. Conversation messages and credentials are not stored. The history is not sent to a server and is not synced through Chrome Sync. It is removed if the extension is uninstalled or its local extension data is cleared.

History collection starts with the version that introduced Stats. Deletions made before that version cannot be reconstructed.

## Permissions

- `storage` — save and read the local deletion history.
- `https://chatgpt.com/*` and `https://chat.openai.com/*` — read the sidebar and perform actions selected by the user.

ChatTidy has no backend and the extension code contains no analytics, remote scripts, or third-party API calls.

## License

ChatTidy is distributed under the MIT License. See [LICENSE](LICENSE) for details.
