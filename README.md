# slider.js

**A zero-config slider that survives any markup.**
One file, no dependencies, no init code. Put `class="slide"` anywhere inside `class="slider"`, drop two buttons wherever you like — it works. Even in markup you do not control.

**[▶ Live demo](https://slnknrr-dev.github.io/sliderjs-lib-in-javascript-for-frontend/)** — seven examples, source on the left, the real thing on the right.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.png">
  <img src="docs/hero-light.png" alt="slider.js demo page: headline and a full-width photo carousel">
</picture>

| | |
|---|---|
| **0** lines of init | the script starts itself when it is on the page |
| **0** dependencies | vanilla JS, one file |
| **~6.5 KB** gzip | the whole library, measured live on the demo page |
| **any** markup | slides at any depth, buttons in any wrapper |

## Install

```html
<script src="https://cdn.jsdelivr.net/gh/slnknrr-dev/sliderjs-lib-in-javascript-for-frontend@main/slider.js"></script>
```

For production, pin a commit instead of `@main`:

```html
<script src="https://cdn.jsdelivr.net/gh/slnknrr-dev/sliderjs-lib-in-javascript-for-frontend@<sha>/slider.js"></script>
```

Or just copy [`slider.js`](slider.js) next to your page.

## Use

```html
<div class="slider is-enabled" data-slider-loop="carousel">
  <div class="track">
    <img class="slide is-current" src="1.jpg" alt="">
    <img class="slide" loading="lazy" src="2.jpg" alt="">
    <img class="slide" loading="lazy" src="3.jpg" alt="">
  </div>
  <button class="slider-btn-prev">←</button>
  <button class="slider-btn-next">→</button>
</div>
```

That is a looping, autoplaying carousel with native touch, touchpad and keyboard support. No JavaScript written.

And this works too — slides in different wrappers, buttons in unrelated toolbars, the way CMS page builders print things:

```html
<div class="slider">
  <div class="wp-block-group">
    <figure class="slide is-current"><img src="1.jpg" alt=""><figcaption>One</figcaption></figure>
  </div>
  <section><div><div><img class="slide" src="2.jpg" alt=""></div></div></section>
  <p><img class="slide" src="3.jpg" alt=""></p>
  <div class="toolbar"><span><button class="slider-btn-prev">Prev</button></span></div>
  <div class="wp-block-buttons"><div><button class="slider-btn-next">Next</button></div></div>
</div>
```

## When it is the right choice

- **Markup you can't restructure.** WordPress blocks, Tilda, Webflow embeds, legacy templates.
- **Content editors, not developers.** Adding classes is the whole setup; nobody forgets to call `init()`.
- **No build step.** Server-rendered pages: PHP, Go templates, static HTML.
- **Slides that arrive later.** SPA routes, infinite feeds, HTMX swaps: new sliders and slides are picked up by one `MutationObserver`.
- **Native feel.** Clean markup becomes a CSS scroll-snap track, so momentum, touchpads and touch behave like the platform.

Not the right choice for 3D effects, parallax timelines or virtual lists of thousands of slides — use a heavier library for those.

## How it decides

| mode | when | how it moves |
|---|---|---|
| **track** | every slide has the same parent, and that parent holds nothing but slides | the parent becomes a horizontal scroll-snap track |
| **swap** | slides are scattered across wrappers | only the current slide is shown |

Detected automatically; force one with `data-slider-mode="track"` or `"swap"`.

The loop (`data-slider-loop="carousel"`) never clones slides: no duplicated ids, no duplicated images for search engines. At the end, a track rewinds to the start.

## Markup reference

| class / attribute | meaning |
|---|---|
| `.slider` | the container; buttons and slides belong to the nearest one above them |
| `.slide` | a slide, at any depth |
| `.slide.is-current` | the current slide (defaults to the first) |
| `.slide.is-savable` | allow drag-out and “Save image as…”; without it both are blocked |
| `.slider.is-enabled` | autoplay; pauses on hover, focus, hidden tab and `prefers-reduced-motion` |
| `.slider-btn-prev`, `.slider-btn-next` | buttons anywhere inside the slider; disabled at the edges unless looping |
| `data-slider-loop="carousel"` | endless, without clones |
| `data-slider-input="touch wheel keys"` | allowed inputs (default: all three) |
| `data-slider-mode="track \| swap"` | override the detected mode |
| `data-slider-interval="5000"` | autoplay step, ms |
| `data-slider-preload="1"` | neighbours loaded eagerly around the current slide |

`is-savable` deters casual copying. It is not DRM: anything on screen can be captured.

## JavaScript API

Optional and lazy: nothing is measured or cached until you ask. Handles are cached, so the same element always gives the same object.

```js
const slider = Slider.for('gallery');   // id or element → handle, or null if it is not a .slider
slider.slides;                          // slide handles in document order
slider.current;                         // the current slide handle
slider.mode;                            // 'track' | 'swap'
slider.next(); slider.prev();           // returns the new slide, or null at an edge
slider.go(3);                           // by index or by slide handle
slider.enabled = true;                  // autoplay on / off
slider.loop = true;                     // loop on / off

const slide = slider.slides[0];         // also: Slider.slidesOf(el)[0], Slider.slideOf(anyInnerEl)
slide.active;                           // is it the current slide
slide.visible;                          // is at least half of it in view
slide.prev; slide.next;                 // neighbours, wrapping in loop mode
slide.setLeft();                        // scroll so it is the leftmost slide
slide.setRight();                       // scroll so it is the rightmost slide
slide.align('start' | 'end');           // the same, direction-aware (RTL)

slider.add('<img src="4.jpg" alt="">', 1);  // html, element or an image URL; returns the new handle
slide.moveTo(0);
slide.remove();
```

Events bubble from the `.slider` element; `e.detail` carries the handles:

```js
document.addEventListener('slider:change', e => {
  const { slider, from, to, index } = e.detail;
});
// also: slider:add, slider:remove
```

## Accessibility

The slider gets `role="region"` and `aria-roledescription="carousel"` (unless you set your own), is focusable for arrow keys, marks the current slide with `aria-current`, and respects `prefers-reduced-motion` (no autoplay, no smooth scrolling, no fades). Give your buttons an `aria-label`.

## Images

Write `loading="lazy"` on the slides that are not visible at first — the script upgrades the current slide's neighbours to eager loading so the next slide is ready before it is needed, and gives the current image `fetchpriority="high"`. Attributes you set yourself are never downgraded.

## Demo page

<img src="docs/page-light.png" alt="The demo page: why section and the first example with code on the left and the live slider on the right">

[`DEMO.html`](DEMO.html) is the source of the demo. On every push to `main`, CI inlines `slider.js` into it and publishes one self-contained HTML file to GitHub Pages, so the demo always runs the current code without CDN caching. Opened anywhere else, `DEMO.html` redirects to the published page; add `?dev` to the URL to view it locally.

```sh
node build.mjs     # → _site/index.html
```

## Support

slider.js is free and MIT-licensed. If it saved you an afternoon:

- [Ko-fi — ko-fi.com/slnknrr](https://ko-fi.com/slnknrr)
- [PayPal — paypal.me/slnknrrdev](https://paypal.me/slnknrrdev)

## License

Code: [MIT](LICENSE). Demo photos: [Unsplash](https://unsplash.com), loaded from their CDN.
