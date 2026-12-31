# Changelog

## 1.1.1

- Restored chat transparency after a ChatGPT desktop update. In app build `26.1218.14179.0`, a new background layer could make the chat fully opaque while the sidebar stayed translucent. The mod now clears that layer, keeps the outline and respects your existing tint settings.
- Fixed a seam at the top of chat and missing blur after switching pages. ChatGPT can keep several pages open in one window. The mod now uses the visible page’s background and scales the header with the window.
- Updated sticky headers on pages such as Space, Plugins, Skills, Health, Finances, Maps and Images. Header styling now follows the shared header and its scrolling content, including centered lists and map cards.
- Moved the sticky header divider onto the full-width header so it reaches both edges even when the scrollbar is visible.
- Removed the white fade over Dot’s header. Messages now fade into the window tint with either header layout.
- Restored rounded corners on shared composers and blurred the map behind the Maps input.
- Fixed glass dialogs that shrank around embedded content, including the account connection dialog in Health. Search keeps its separate styling.
- Made the docked Code Review list and PR detail panels translucent. Code keeps a stronger background for readability.
- Improved the contrast of warnings and dropdowns over floating chats. Expanding the chat keeps its messages readable and blurs the page behind them.
- Increased contrast on the sidebar’s More menu. The opaque menu setting still takes precedence.
- Reduced text wrapping during sidebar motion and fixed a width that could persist after closing the sidebar in a short window.
- Reduced how often long chats update the painted area during scrolling while keeping a full viewport of spare content in either direction.
