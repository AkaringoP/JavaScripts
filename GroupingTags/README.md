# Danbooru Grouping Tags

A UserScript that transforms the Danbooru tag input experience. It introduces a powerful grouping system, intelligent sorting, and a visual interface to help users manage complex tag lists with ease.

## ✨ Key Features

### 1️⃣ Smart Tag Editing & Groups Syntax
Experience a seamless way to organize tags directly in the edit window using the `GroupName[ tag1 tag2 ]` syntax.
- **Intelligent Syntax**: Groups are automatically parsed, highlighted, and kept visually distinct with the **Phantom UI**.
- **Edit Assist**: Features bracket auto-completion, `Tab` key escapes, and smart merging to prevent duplicate groups.
- **Auto-Sorting**: Character tags are prioritized at the front of each group.
- <img width="651" height="308" alt="image" src="https://github.com/user-attachments/assets/3237a7fa-0726-4896-aa18-96d88a25a76c" />


### 2️⃣ Integrated Sidebar Management
Manage your groupings visually without leaving the sidebar.
- **Quick Assignment**: Use the dedicated **circle buttons** next to tags in the sidebar to instantly add/remove tags from specific groups.
- **Visual Feedback**: Sidebar indicators show which tags belong to which group at a glance, keeping your workflow organized.
- <img width="400" height="445" alt="image" src="https://github.com/user-attachments/assets/1b2378a6-700e-4d89-a0e9-ac4264521a54" />


## 📖 Usage

### 1️⃣ Advanced Tag Editor
The script enhances the standard tag input field with a powerful grouping syntax:
- **Group Creation**: Type `GroupName[` and the script completes it to `GroupName[ | ]`, placing your cursor inside.
- **Adding Tags**: Type your tags inside the brackets.
- **Moving Tags**: A tag you type into a group is taken from the tags outside the groups, so there is no need to cut and paste it.
- **Implied Tags**: What the tag implies comes along, if the post has it: `frilled_corset` brings `frills` and `corset`. The circles in the sidebar do the same, and take these out again with the tag.
- **Tags with brackets**: `00_qan[t]` stays a tag: a group has a space inside its brackets. To type such a tag by hand, put `\` before its bracket: `00_qan\[t]`.
- **Unfinished groups**: A group that is not closed, or whose name has other characters than letters, numbers, `_` and `-`, stops the submit with a message.
- **Quick Exit**: Press `Tab` to jump out of the group brackets instantly.
- **Smart Appending**: If you type `GroupName[` again for an existing group, the cursor simply jumps to the end of that group so you can append more tags.
- **Seamless Submission**: When you click Submit, the script saves your grouping structure to the local database, but sends only the plain tags to the server (preserving Danbooru's native tag format).

### 2️⃣ Sidebar Management
On post pages, a new visual interface appears in the sidebar tag list:
- **Group Indicators**: Tags belonging to a group are marked with colored circle indicators.
- **Quick Actions**: Click the indicator area to:
    - Assign the tag to an existing group.
    - Create a completely new group for the tag.
    - Remove the tag from its current group.
- **Keyboard**: With the menu open, `1` to `9` choose the groups from top to bottom, `Space` starts a new group, `Enter` saves and closes, `Esc` closes without saving.

### 3️⃣ Where the groups are kept
Groups are saved in the browser you made them in (IndexedDB). They are not sent anywhere and are not shared between browsers or devices.

## 🚀 Installation

1.  Install a UserScript manager like [Tampermonkey](https://www.tampermonkey.net/).
2.  Click the **[Install]** link below:
    -   **[Install groupingtags.user.js](https://github.com/AkaringoP/JavaScripts/raw/build/groupingtags.user.js)**

## 🛠️ Development

This project is built with modern web technologies:

- **Language**: TypeScript
- **Bundler**: Vite + [vite-plugin-monkey](https://github.com/lisonge/vite-plugin-monkey)
- **Testing**: Vitest
- **Style**: GTS (Google TypeScript Style)
- **CI/CD**: GitHub Actions

### Setup
```bash
npm install
```

### Build
```bash
npm run build
```

### Testing
```bash
npm run test
```

## 📜 License
MIT
