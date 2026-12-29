# x-views-likes

A userscript for [X.com](https://x.com) that:

- **Restores the Views link** that X replaced with a Grok button on posts in
  the timeline, profiles and elsewhere.
- **Adds a Likes link** at the end of the bar that opens the post's `/likes` page.

## Install

1. Install a userscript manager such as
   [Violentmonkey](https://violentmonkey.github.io/) or
   [Tampermonkey](https://www.tampermonkey.net/).
2. Open
   [x-views-likes.user.js](https://raw.githubusercontent.com/MonkeeSage/x-views-likes/main/x-views-likes.user.js)
   and confirm the installation.
3. Reload any open X.com tabs.

## How it works

X uses a feature switch to show the Grok button in place of Views. The script
turns that switch off before X starts, so X renders its own Views link. It then
adds a Likes link to each post's action bar as posts appear. The script makes no
network requests of its own.

## Troubleshooting

The script logs a line to the browser console when it loads:

```text
[X Views & Likes] v2.0.1 loaded. Views switch applied.
```

- **`Views switch not found`**: the script ran too late, or X changed how it
  loads its settings. Try a full page reload first.
- **`Views switch applied`, but Views are missing**: X may have stopped using
  the switch.

If the problem persists, please
[open an issue](https://github.com/MonkeeSage/x-views-likes/issues) and include
that console line.

## Credits

The Views restoration is adapted from the `native` mode of
[Yupi's X Helper](https://github.com/liyupi/yupi-x-helper) by liyupi
(程序员鱼皮).

## License

[MIT](LICENSE)
