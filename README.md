# Translucent ChatGPT

Adjustable glass transparency throughout the ChatGPT app for Windows. Works best with [DWMBlurGlass](https://github.com/Maplespe/DWMBlurGlass).

![Translucent ChatGPT in dark mode with a sunset visible through the sidebar and chat](https://raw.githubusercontent.com/stephenrblake/translucent-chatgpt/main/chatgpt7.png)

![Translucent ChatGPT in light mode with a sunlit forest visible through the sidebar and chat](https://raw.githubusercontent.com/stephenrblake/translucent-chatgpt/main/chatgpt8.png)

## Getting started

1. In Windows Settings, turn on **Transparency effects**.
2. In ChatGPT Settings, search for **Translucent sidebar** and turn it on.
3. Under **Appearance → Visual Style**, choose how the glass looks.
   - **Color mode** switches between light and dark.
   - **Background** sets the color that tints the glass.
4. In Windhawk, choose a transparency preset and save. Select **Custom** to adjust the sidebar and top bar separately from the chat pane.
5. In ChatGPT, choose **File → New Window**. Once the new window opens, close the old one.

**Experimental live settings.** On a standard Windhawk installation, saving settings updates open windows that loaded this build. Suspended windows may catch up when shown. If a window stays unchanged, or after updating or disabling the mod, repeat step 5. You can also fully quit and reopen ChatGPT.

## Options

These defaults apply to new installations. The transparency preset starts at **More transparent**.

Many of these settings are unrelated to transparency but are designed to complement the transparent look. Depending on your preferences and needs, you may wish to enable some or all of these.

- **Disable tooltips** (off) hides hover hints, including native title text. Visible tooltips keep ChatGPT’s own colors, borders and shadows.
- **Use OpenAI Sans for interface text** (off) sets the initial interface font. The **UI font** button in the ChatGPT Settings header switches fonts for the current window only.
- **Auto-hide scrollbars** (on) shows the thumb while scrolling or hovering over the scrollbar.
- **Increase scrollbar size** (on) adds 4 pixels to the scrollbar width or height. Turn off both scrollbar options for the original scrollbars.
- **Increase interface text size** (off) enlarges the wordmark, conversation titles, mode buttons and menu labels, and emphasizes headings. Message text keeps its original size.
- **Use opaque context menus** (off) makes right-click, three-dot and toolbar menus solid, including submenus.
- **Use iMessage-style Dot chat** (off) places Dot’s avatar and name in a taller header, instead of having them float over the conversation.
- **Enable performance tweaks** (on) delays hover controls and pauses loading shimmer during fast scrolling. It also remembers the heights of completed Mermaid diagrams in this window.

With performance tweaks enabled, press **Ctrl+Shift+F8** to compare them on and off in the current window, or **Ctrl+Shift+F9** to sample frame timing for eight seconds.

## Other interface changes

This mod makes some minor changes to the splash screen and app fade in to complement the alternate look. Recents hover preview cards stay hidden even when tooltips are enabled.

## Compatibility

Designed for the x64 Microsoft Store version of ChatGPT (OpenAI.Codex) on Intel and AMD processors. Native ARM64 builds are unsupported. Tested on Windows 11 25H2 and 26H2.

This unofficial mod depends on ChatGPT’s interface. App updates may affect the appearance of some controls. The mod uses app-provided markers where available. Some styling still relies on English labels, including usage-limit notices, space creation and notification dialogs, and some image controls. The added font switch is in English.
