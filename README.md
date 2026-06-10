# SVG to Icon Component

A Figma plugin that turns an SVG into a ready-to-use icon in several sizes.

<p align="center">
  <img src="cover.png" alt="SVG to Icon Component" width="100%" />
</p>

## What it does

Drop in one or more SVG files. For each one, the plugin:

- Recreates the icon at every size you list (16, 24, 32, 40, 48 px by default).
- Gives each size its own line thickness, so small icons don't look too heavy.
- Bundles all the sizes into one tidy, reusable icon component.

Drop several SVGs at once and it makes them all, arranged in a neat grid.

**Good to know:** it works best with single-color icons. Each icon is flattened
into one shape, so a multi-color SVG comes out in a single color.

## How to use

1. Drop your SVG(s) onto the box (or click to browse).
2. Keep the default sizes and stroke widths, or edit the list.
3. Hit **Generate** — your icons appear on the canvas.

## Install

In Figma desktop: **Plugins → Development → Import plugin from manifest…** and
pick `manifest.json` from this folder.
