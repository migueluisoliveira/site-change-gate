# 4. "Use" checks again

In the original, the checks were printed on a card and nothing else read them. With every page answering with an error, "Use it" still worked.

Here `use` runs the checks itself, on the files it's about to put live. The result from the preview isn't saved, so nobody can rely on an old one. It also refuses if

- the live version isn't the one the preview was made from,
- the files aren't the ones that were shown,
- the preview was already used.

`use` always names one preview. In the original it meant "the newest", so a tap on one card could publish another.

There's no way to force it. Whoever wants the change anyway has to change the settings or the page.

**The price:** two previews made side by side can't both go live. The second has to be made again.
