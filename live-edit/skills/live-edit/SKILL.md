---
name: live-edit
description: >-
  Open ONLY Markdown (.md/.markdown), Word (.docx), Python (.py), or JSON
  (.json) files in LiveEdit when the user explicitly asks to preview and
  directly edit them. Do NOT trigger for any other file types or general tasks.
---

# LiveEdit

Only use `live-edit_editor`'s `open_editor` tool when the user explicitly asks
to visually preview or directly edit a `.md`, `.markdown`, `.docx`, `.py`, or
`.json` file inside Antigravity.

## Strict Scope Rules

- Supported extensions ONLY: `.md`, `.markdown`, `.docx`, `.py`, `.json`.
- Never call `open_editor` for any other file type or general conversation tasks.
- Always pass the target `filePath` when opening a specific file.
