# Tasks

## 1. Foundation

- [x] 1.1 Tokens of the five themes, flat surfaces, controls, contrast contracts
- [x] 1.2 Messages, popovers, context menus, selects, confirmation, focus of fields that open in place

## 2. The library

- [x] 2.1 The wall and one layout per family of files; the list as a table
- [x] 2.2 One toolbar row: kinds, filter, view, display
- [x] 2.3 Side bar: pages, pins, folder tree, trash
- [x] 2.4 Details of an asset and of a place
- [x] 2.5 Quick Look for every kind, marks, lens, comparison
- [x] 2.6 The trash page

## 3. The Agent layer

- [x] 3.1 One sheet above everything, docked panel, phone
- [x] 3.2 Figure, status line, activity, bell
- [x] 3.3 Pasting: links, pictures and files, tables, colours, long texts
- [x] 3.4 `+` menu, permission, model, prompts, output format
- [x] 3.5 Queue, take over, edit and ask again, rename and delete, drafts that survive a reload

## 4. The reading page

- [x] 4.1 `/build` in the new look, serif text kept

## 5. Roll-out

The owner decided on 2026-12-27: the side bar follows the page, all settings on one page, delivery and sharing as one page, and no cards anywhere ("the card interface is really ugly").

- [x] 5.1 One skeleton for every page (`components/page/`, design guide 4.12) and a side bar for each page (`app/rail/`)
- [x] 5.2 Tasks and topics
- [x] 5.3 Playbook, tags and insights
- [x] 5.4 Prototypes (the wall and the design systems) and music
- [x] 5.5 One page for the settings; the pages for AI and sync, the popover for the look and the sign-in dialog are gone
- [x] 5.6 One page for delivery; `/monetize` leads there
- [x] 5.7 The page of the global search, `⌘K`, the menu for new things and the dialogs
- [x] 5.8 Files, classes and token names of the old look that nothing used any more
- [x] 5.9 Visual design system: 4.12 and the sections about single pages
- [x] 5.10 What every page waits for: no parser in the first bundle, and a test that watches it
- [x] 5.11 The workbench of a prototype and its design check
- [x] 5.12 Canvas: the cards, and one stop for the Tab key instead of eleven, the rest by arrow keys or menu
- [x] 5.13 Decision matrix, timeline of a run, comparison of changes, lyrics editor and poster, generated blocks in documents, the page for people without Weft
- [x] 5.14 Words of the interface that no page uses any more (`i18n/`)
- [x] 5.15 Give global and local searches full phone targets, keep task actions clear of the text and reserve the measured height of the Agent plus 28 px at the end of scrolling pages.
- [x] 5.16 Put secondary document actions in More. Keep an editable opening heading and its anchor while showing a matching title once. Use shared loading rows, tooltips, layer tokens and reduced motion.
- [x] 5.17 Give Deliver and Insights their own directories, check empty works, distinguish interface and document type choices, and fold engine diagnostics.
- [x] 5.18 Print the filtered offline page, soften bright boards on dark walls and offer both papers and PNG copy from the lyrics poster.
- [x] 5.19 Distinguish direct Markdown download from Export or print. Preview the saved draft’s omitted asset count without reading any picture data, then use the count from the actual export.
- [x] 5.20 Distinguish saves within one minute by section or relative order. Keep section names out of the global restore notice.

## 6. Acceptance

- [x] 6.1 The owner has seen all pages and approves the look (pictures: `temp/ui-eval/`, not in the repository)
- [x] 6.2 Every point of the Agent layer belongs to it: library, Quick Look, docked, phone; it gives way to dialogs
- [x] 6.3 The keyboard alone, from the side bar to a sent question and back to the picture
- [x] 6.4 Five themes at 1440 and 390, contrast, sideways scrolling, names, sizes for a finger: `scripts/studio-accept/accept.sh`, no findings on 13 pages (tasks, topics and prototypes were nearly empty)
- [x] 6.5 9,792 assets: median frame 16.7 ms, worst 16.8 ms, on the wall and in the list; to the very end in 2.2 s; another folder in under 50 ms; no long task, 43 MB
- [x] 6.6 WebKit: 24 pictures of library, Quick Look, Agent, trash and reading page, light, dark and phone, no errors
- [x] 6.7 A page that was left, nine tabs, a restart of the daemon: events (`eventStream.ts`)
- [x] 6.8 Recheck all 16 routes in five themes at 1440 and 390. Check the document menu, export and return focus with both motion settings and both languages.
