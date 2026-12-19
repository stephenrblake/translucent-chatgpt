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
4. In Windhawk, choose a transparency preset and save. New installations start with **Balanced**. Choose **Custom** to adjust the sidebar and top bar separately from the chat panes.

**Live settings (experimental).** Saving in Windhawk updates open ChatGPT windows. A suspended window may catch up when you return to it.

**Upgrading from 1.0.** Your saved custom transparency carries over automatically. Leave either opacity slider at **-1** to keep its 1.0 value. To set a new opacity, choose **0** (no tint) through **100** (fully opaque). For example, 80% transparency equals 20% opacity.

## Options

On a new installation, **-1** in **Custom** mode gives the sidebar and top bar 10% opacity and the chat panes 50% opacity.

- **Disable tooltips** (off) hides hover hints, including native title text. You can still hover over chats and projects in the sidebar to see their previews.
- **Use OpenAI Sans for interface text** (off) sets the initial interface font. The **UI font** button in the ChatGPT Settings header switches fonts for the current window only.
- **Auto-hide scrollbars** (on) shows the thumb while scrolling or hovering over the scrollbar.
- **Increase scrollbar size** (on) adds 4 pixels to the scrollbar width or height. Turn off both scrollbar options for the original scrollbars.
- **Increase interface text size** (off) enlarges the wordmark, conversation titles and menu labels, and emphasizes headings. Message text keeps its original size.
- **Use opaque context menus** (off) gives right-click menus, three-dot menus, toolbar menus and their submenus a solid background. It also makes sidebar previews and the model picker opaque.
- **Use iMessage-style Dot chat** (off) centers Dot’s avatar and name in a taller header above the conversation, even when the right panel is open.
- **Enable performance tweaks** (on) delays hover controls and pauses loading shimmer during fast scrolling. It also remembers the heights of completed Mermaid diagrams in this window.

## Other interface changes

Side chats use the same message styling and opacity as the main chat. The three-dot menu blurs the content behind it in either pane unless you turn on **Use opaque context menus**.

Chat and project previews in the sidebar use a lighter tint than action menus. By default, both blur the content behind them while keeping the popup text sharp.

The mod also adjusts the splash screen and the way the app fades in at startup.

## Compatibility

If a window still looks unchanged after saving settings or updating the mod, choose **File → New Window** in ChatGPT. If the new window is also unchanged, fully quit and reopen ChatGPT.

Designed for the x64 Microsoft Store version of ChatGPT (OpenAI.Codex) on Intel and AMD processors. Native ARM64 builds are unsupported. Tested on Windows 11 25H2 and 26H2.

This unofficial mod depends on ChatGPT’s interface. App updates may affect the appearance of some controls. The mod uses app-provided markers where available. Some styling still relies on English labels, including usage-limit notices, space creation and notification dialogs, and some image controls. The added font switch is in English.
