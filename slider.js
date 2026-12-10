/*! sliderjs 0.1.0 | MIT | https://github.com/slnknrr-dev/sliderjs-lib-in-javascript-for-frontend */
(function (root) {
  'use strict';
  var doc = root.document;
  if (!doc || root.Slider) return;

  var SLIDER = 'slider', SLIDE = 'slide';
  var ENABLED = 'is-enabled', CURRENT = 'is-current', SAVABLE = 'is-savable';
  var PREV = 'slider-btn-prev', NEXT = 'slider-btn-next';
  var BTN_SEL = '.' + PREV + ',.' + NEXT;

  var handles = new WeakMap();      // .slider element -> SliderHandle
  var slideHandles = new WeakMap(); // .slide element  -> SlideHandle
  var dirty = new Set();
  var flushQueued = false;

  var reduced = root.matchMedia ? root.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var hasScrollEnd = 'onscrollend' in root;

  // ---------------------------------------------------------------- styles

  var CSS =
    '.slider [data-slider-track]{display:flex;overflow-x:auto;overflow-y:hidden;' +
      'scroll-snap-type:x mandatory;overscroll-behavior-x:contain;scrollbar-width:none}' +
    '.slider [data-slider-track]::-webkit-scrollbar{display:none}' +
    ':where(.slider [data-slider-track]>.slide){flex:0 0 auto;max-width:100%}' +
    '.slider [data-slider-track]>.slide{scroll-snap-align:start}' +
    '.slider [data-slider-track][data-slider-notouch]{touch-action:pan-y}' +
    '.slider [data-slider-track][data-slider-locked]{overflow-x:hidden}' +
    '.slide[data-slider-swap]:not(.is-current){display:none!important}' +
    '.slide[data-slider-swap]{touch-action:pan-y}' +
    '.slide[data-slider-swap].is-current{animation:slider-in .35s ease}' +
    '@keyframes slider-in{from{opacity:0}to{opacity:1}}' +
    '@media (prefers-reduced-motion:reduce){.slide[data-slider-swap].is-current{animation:none}}' +
    '.slider .slide:not(.is-savable),.slider .slide:not(.is-savable) img{' +
      '-webkit-user-drag:none;-webkit-touch-callout:none;user-select:none;-webkit-user-select:none}';

  function injectStyle() {
    if (doc.getElementById('sliderjs-style')) return;
    var st = doc.createElement('style');
    st.id = 'sliderjs-style';
    st.textContent = CSS;
    (doc.head || doc.documentElement).appendChild(st);
  }

  // --------------------------------------------------------------- helpers

  function ownerOf(el) {
    // the nearest .slider above el (el itself excluded when it is a .slide)
    var p = el.parentElement;
    return p ? p.closest('.' + SLIDER) : null;
  }

  function own(sliderEl, selector) {
    // descendants matching selector that belong to this slider, not to a nested one
    var out = [], list = sliderEl.querySelectorAll(selector);
    for (var i = 0; i < list.length; i++) if (ownerOf(list[i]) === sliderEl) out.push(list[i]);
    return out;
  }

  function imagesOf(el) {
    return el.tagName === 'IMG' ? [el] : Array.prototype.slice.call(el.querySelectorAll('img'));
  }

  function words(v, def) {
    return (v == null ? def : v).toLowerCase().split(/[\s,]+/).filter(Boolean);
  }

  function emit(el, type, detail) {
    el.dispatchEvent(new CustomEvent('slider:' + type, { bubbles: true, detail: detail }));
  }

  function toElement(x) {
    if (typeof x !== 'string') return x;
    var s = x.trim();
    if (s.charAt(0) !== '<') {
      var img = doc.createElement('img');
      img.src = s;
      img.alt = '';
      return img;
    }
    var t = doc.createElement('template');
    t.innerHTML = s;
    return t.content.firstElementChild;
  }

  function markDirty(sliderEl) {
    if (!sliderEl || !handles.has(sliderEl)) return;
    dirty.add(sliderEl);
    if (flushQueued) return;
    flushQueued = true;
    Promise.resolve().then(function () {
      flushQueued = false;
      var list = Array.from(dirty);
      dirty.clear();
      list.forEach(function (el) {
        var h = handles.get(el);
        if (h) h.refresh();
      });
    });
  }

  // ----------------------------------------------------------- SlideHandle

  function SlideHandle(el, slider) {
    this.el = el;
    this.slider = slider;
  }

  Object.defineProperties(SlideHandle.prototype, {
    index: { get: function () { return this.slider.slides.indexOf(this); } },
    active: { get: function () { return this.el.classList.contains(CURRENT); } },
    visible: {
      get: function () {
        if (!this.el.isConnected) return false;
        if (this.slider.mode === 'swap') return this.active;
        var t = this.slider.track.getBoundingClientRect();
        var r = this.el.getBoundingClientRect();
        var w = Math.min(r.right, t.right) - Math.max(r.left, t.left);
        return r.width > 0 && w / r.width >= 0.5;
      }
    },
    savable: {
      get: function () { return this.el.classList.contains(SAVABLE); },
      set: function (v) { this.el.classList.toggle(SAVABLE, !!v); }
    },
    prev: { get: function () { return this.slider._step(this, -1); } },
    next: { get: function () { return this.slider._step(this, 1); } }
  });

  SlideHandle.prototype.activate = function () { return this.slider.go(this); };
  SlideHandle.prototype.align = function (where, instant) {
    var s = this.slider;
    if (s.mode === 'swap') return s.go(this);
    var rtl = getComputedStyle(s.track).direction === 'rtl';
    if (where === 'start') where = rtl ? 'right' : 'left';
    if (where === 'end') where = rtl ? 'left' : 'right';
    s._scrollTo(this, where || 'left', instant);
    s._setCurrent(this);
    return this;
  };
  SlideHandle.prototype.setLeft = function (instant) { return this.align('left', instant); };
  SlideHandle.prototype.setRight = function (instant) { return this.align('right', instant); };
  SlideHandle.prototype.remove = function () { return this.slider.remove(this); };
  SlideHandle.prototype.moveTo = function (index) { return this.slider.move(this, index); };

  // ---------------------------------------------------------- SliderHandle

  function SliderHandle(el) {
    this.el = el;
    this._slides = null;
    this._mode = null;
    this.track = null;
    this._timer = 0;
    this._paused = 0;
    this._prog = false;
    this._wheel = 0;
    this._wheelLock = 0;
    this._bound = false;
  }

  Object.defineProperties(SliderHandle.prototype, {
    slides: {
      get: function () {
        if (!this._slides) {
          var self = this;
          this._slides = own(this.el, '.' + SLIDE).map(function (s) {
            var h = slideHandles.get(s);
            if (!h || h.slider !== self) { h = new SlideHandle(s, self); slideHandles.set(s, h); }
            return h;
          });
        }
        return this._slides;
      }
    },
    mode: { get: function () { if (!this._mode) this.refresh(); return this._mode; } },
    current: {
      get: function () {
        var list = this.slides;
        for (var i = 0; i < list.length; i++) if (list[i].active) return list[i];
        return list[0] || null;
      }
    },
    visibleSlides: { get: function () { return this.slides.filter(function (s) { return s.visible; }); } },
    enabled: {
      get: function () { return this.el.classList.contains(ENABLED); },
      set: function (v) { this.el.classList.toggle(ENABLED, !!v); this._autoplay(); }
    },
    loop: {
      get: function () { return /^(carousel|loop|true|on)$/i.test(this.el.getAttribute('data-slider-loop') || ''); },
      set: function (v) {
        if (v) this.el.setAttribute('data-slider-loop', 'carousel');
        else this.el.removeAttribute('data-slider-loop');
        this._buttons();
      }
    },
    interval: {
      get: function () { return Math.max(1000, parseInt(this.el.getAttribute('data-slider-interval'), 10) || 5000); },
      set: function (ms) { this.el.setAttribute('data-slider-interval', String(ms)); this._autoplay(); }
    },
    input: {
      get: function () { return words(this.el.getAttribute('data-slider-input'), 'touch wheel keys'); },
      set: function (v) {
        this.el.setAttribute('data-slider-input', Array.isArray(v) ? v.join(' ') : String(v));
        this.refresh();
      }
    },
    preload: {
      get: function () {
        var n = parseInt(this.el.getAttribute('data-slider-preload'), 10);
        return isNaN(n) ? 1 : Math.max(0, n);
      }
    }
  });

  // Re-read the markup: slides, mode, track, attributes. Cheap; called lazily.
  SliderHandle.prototype.refresh = function () {
    var el = this.el;
    this._slides = null;
    var list = this.slides;
    var forced = (el.getAttribute('data-slider-mode') || '').toLowerCase();
    var parent = list.length ? list[0].el.parentElement : null;
    var clean = !!parent && list.every(function (s) { return s.el.parentElement === parent; }) &&
      Array.prototype.every.call(parent.children, function (c) { return c.classList.contains(SLIDE); });
    var mode = forced === 'swap' || forced === 'track' ? forced : (clean ? 'track' : 'swap');
    if (mode === 'track' && !clean) mode = 'swap';

    if (this.track && this.track !== parent) this._untrack();
    this._mode = mode;
    var input = this.input;

    if (mode === 'track') {
      this.track = parent;
      parent.setAttribute('data-slider-track', '');
      parent.toggleAttribute('data-slider-notouch', input.indexOf('touch') < 0);
      parent.toggleAttribute('data-slider-locked', input.indexOf('touch') < 0 && input.indexOf('wheel') < 0);
      this._bindTrack();
    } else if (this.track) {
      this._untrack();
    }
    list.forEach(function (s) { s.el.toggleAttribute('data-slider-swap', mode === 'swap'); });

    if (!el.hasAttribute('role')) el.setAttribute('role', 'region');
    if (!el.hasAttribute('aria-roledescription')) el.setAttribute('aria-roledescription', 'carousel');
    if (input.indexOf('keys') >= 0 && !el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');

    this._bind();
    var cur = this.current;
    if (cur) {
      if (!cur.active) cur.el.classList.add(CURRENT);
      if (mode === 'track' && this.track.scrollWidth > this.track.clientWidth) {
        var self = this;
        requestAnimationFrame(function () { if (cur.active) self._scrollTo(cur, 'left', true); });
      }
    }
    this._apply(null);
    this._autoplay();
    return this;
  };

  SliderHandle.prototype._untrack = function () {
    var t = this.track;
    if (!t) return;
    t.removeAttribute('data-slider-track');
    t.removeAttribute('data-slider-notouch');
    t.removeAttribute('data-slider-locked');
    this.track = null;
  };

  SliderHandle.prototype._bindTrack = function () {
    var t = this.track, self = this;
    if (!t || t._sliderjs === this) return;
    t._sliderjs = this;
    var timer = 0;
    function settled() {
      if (t._sliderjs !== self || self.track !== t) return;
      if (self._prog) { self._prog = false; self._buttons(); return; }
      var tr = t.getBoundingClientRect(), best = null, bestD = Infinity;
      self.slides.forEach(function (s) {
        var r = s.el.getBoundingClientRect();
        var d = Math.abs(r.left - tr.left);
        if (s.visible && d < bestD) { bestD = d; best = s; }
      });
      if (best) self._setCurrent(best);
      else self._buttons();
    }
    if (hasScrollEnd) t.addEventListener('scrollend', settled);
    t.addEventListener('scroll', function () {
      if (hasScrollEnd) return;
      clearTimeout(timer);
      timer = setTimeout(settled, 120);
    }, { passive: true });
    t.addEventListener('wheel', function (e) {
      if (self.track !== t || self.input.indexOf('wheel') >= 0) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) e.preventDefault();
    }, { passive: false });
  };

  SliderHandle.prototype._bind = function () {
    if (this._bound) return;
    this._bound = true;
    var el = this.el, self = this;
    el.addEventListener('mouseenter', function () { self._paused |= 1; });
    el.addEventListener('mouseleave', function () { self._paused &= ~1; });
    el.addEventListener('focusin', function () { self._paused |= 2; });
    el.addEventListener('focusout', function () { self._paused &= ~2; });
    // touchpad / mouse wheel in swap mode: one step per gesture
    el.addEventListener('wheel', function (e) {
      if (self._mode !== 'swap' || self.input.indexOf('wheel') < 0) return;
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      if (ownerOf(e.target.closest('.' + SLIDE) || e.target) !== el && e.target !== el) return;
      e.preventDefault();
      var now = Date.now();
      if (now < self._wheelLock) { self._wheelLock = now + 180; return; }
      self._wheel += e.deltaX;
      if (Math.abs(self._wheel) >= 40) {
        var dir = self._wheel > 0 ? 1 : -1;
        self._wheel = 0;
        self._wheelLock = now + 180;
        dir > 0 ? self.next() : self.prev();
      }
    }, { passive: false });
  };

  // ordered neighbour; wraps only in loop mode
  SliderHandle.prototype._step = function (slide, dir) {
    var list = this.slides, i = list.indexOf(slide) + dir;
    if (i >= 0 && i < list.length) return list[i];
    return this.loop && list.length > 1 ? list[(i + list.length) % list.length] : null;
  };

  SliderHandle.prototype._edge = function () {
    var t = this.track;
    if (!t) return { start: false, end: false };
    var max = t.scrollWidth - t.clientWidth, x = Math.abs(t.scrollLeft);
    return { start: x <= 1, end: x >= max - 1 };
  };

  SliderHandle.prototype._scrollTo = function (slide, where, instant) {
    var t = this.track;
    if (!t) return;
    var tr = t.getBoundingClientRect(), r = slide.el.getBoundingClientRect();
    var left = t.scrollLeft + (where === 'right'
      ? r.right - tr.left - t.clientLeft - t.clientWidth
      : r.left - tr.left - t.clientLeft);
    var max = t.scrollWidth - t.clientWidth;
    var rtl = t.scrollLeft < 0 || getComputedStyle(t).direction === 'rtl';
    left = rtl ? Math.min(0, Math.max(-max, left)) : Math.min(max, Math.max(0, left));
    if (Math.abs(left - t.scrollLeft) < 1) return;
    this._prog = true;
    t.scrollTo({ left: left, behavior: instant || reduced.matches ? 'auto' : 'smooth' });
    if (!hasScrollEnd || instant) {
      var self = this;
      setTimeout(function () { self._prog = false; self._buttons(); }, instant ? 50 : 700);
    }
  };

  SliderHandle.prototype._setCurrent = function (slide) {
    var from = this.current;
    if (from && from !== slide) from.el.classList.remove(CURRENT);
    slide.el.classList.add(CURRENT);
    this._apply(from === slide ? null : from);
  };

  // reflect the current slide: preload neighbours, buttons, aria, event
  SliderHandle.prototype._apply = function (from) {
    var list = this.slides, cur = this.current;
    if (!cur) { this._buttons(); return; }
    var i = list.indexOf(cur), n = this.preload, len = list.length, self = this;
    var near = new Set([cur]);
    if (this._mode === 'track') this.visibleSlides.forEach(function (s) { near.add(s); });
    near.forEach(function (s) {
      var j = list.indexOf(s);
      for (var k = 1; k <= n; k++) {
        if (j + k < len) near.add(list[j + k]); else if (self.loop) near.add(list[(j + k) % len]);
        if (j - k >= 0) near.add(list[j - k]); else if (self.loop) near.add(list[(j - k + len) % len]);
      }
    });
    near.forEach(function (s) {
      imagesOf(s.el).forEach(function (img) {
        if (img.loading === 'lazy') img.loading = 'eager';
        if (s === cur && !img.hasAttribute('fetchpriority')) img.setAttribute('fetchpriority', 'high');
      });
    });
    list.forEach(function (s) {
      if (s === cur) s.el.setAttribute('aria-current', 'true'); else s.el.removeAttribute('aria-current');
    });
    this._buttons();
    if (from && from !== cur) emit(this.el, 'change', { slider: this, from: from, to: cur, index: i });
  };

  SliderHandle.prototype._buttons = function () {
    var loop = this.loop, list = this.slides, cur = this.current, e = this._edge();
    var atStart, atEnd;
    if (this._mode === 'track') { atStart = e.start; atEnd = e.end; }
    else { atStart = !cur || list.indexOf(cur) === 0; atEnd = !cur || list.indexOf(cur) === list.length - 1; }
    if (list.length < 2) atStart = atEnd = true;
    own(this.el, BTN_SEL).forEach(function (b) {
      var off = !loop && (b.classList.contains(PREV) ? atStart : atEnd) || list.length < 2;
      if ('disabled' in b) b.disabled = off; else b.setAttribute('aria-disabled', String(off));
    });
  };

  SliderHandle.prototype._autoplay = function () {
    clearInterval(this._timer);
    this._timer = 0;
    if (!this.enabled || reduced.matches || this.slides.length < 2) return;
    var self = this;
    this._timer = setInterval(function () {
      if (!self.el.isConnected) { clearInterval(self._timer); return; }
      if (self._paused || doc.hidden) return;
      if (!self.next()) self.go(0);
    }, this.interval);
  };

  // ------------------------------------------------------------ navigation

  SliderHandle.prototype.go = function (target, instant) {
    var list = this.slides;
    var s = typeof target === 'number' ? list[(target % list.length + list.length) % list.length] : target;
    if (!s || s.slider !== this) return null;
    if (this.mode === 'track') this._scrollTo(s, 'left', instant);
    this._setCurrent(s);
    return s;
  };

  SliderHandle.prototype.next = function () {
    var cur = this.current;
    if (!cur) return null;
    if (this.mode === 'track') {
      if (this._edge().end) return this.loop ? this.go(0) : null;
      return this.go(cur.next || cur);
    }
    var n = cur.next;
    return n ? this.go(n) : null;
  };

  SliderHandle.prototype.prev = function () {
    var cur = this.current, list = this.slides;
    if (!cur) return null;
    if (this.mode === 'track') {
      if (this._edge().start) {
        if (!this.loop) return null;
        var last = list[list.length - 1];
        this._scrollTo(last, 'right');
        this._setCurrent(last);
        return last;
      }
      return this.go(list[list.indexOf(cur) - 1] || cur);
    }
    var p = cur.prev;
    return p ? this.go(p) : null;
  };

  // --------------------------------------------------------------- editing

  SliderHandle.prototype._insert = function (el, index) {
    var list = this.slides;
    var at = index == null || index >= list.length ? null : list[Math.max(0, index)];
    if (at) at.el.parentNode.insertBefore(el, at.el);
    else if (list.length) { var last = list[list.length - 1].el; last.parentNode.insertBefore(el, last.nextSibling); }
    else (this.track || this.el).appendChild(el);
  };

  SliderHandle.prototype.add = function (content, index) {
    var el = toElement(content);
    if (!el) return null;
    el.classList.add(SLIDE);
    imagesOf(el).forEach(function (img) { if (!img.hasAttribute('loading')) img.loading = 'lazy'; });
    this._insert(el, index);
    this.refresh();
    var h = slideHandles.get(el);
    emit(this.el, 'add', { slider: this, slide: h, index: h.index });
    return h;
  };

  SliderHandle.prototype.remove = function (slide) {
    var s = typeof slide === 'number' ? this.slides[slide] : slide;
    if (!s || s.slider !== this) return null;
    var index = s.index, wasCurrent = s.active;
    var heir = wasCurrent ? (this._step(s, 1) || this._step(s, -1)) : null;
    s.el.classList.remove(CURRENT);
    s.el.remove();
    if (heir && heir !== s) heir.el.classList.add(CURRENT);
    this.refresh();
    emit(this.el, 'remove', { slider: this, slide: s, index: index });
    return s;
  };

  SliderHandle.prototype.move = function (slide, index) {
    var s = typeof slide === 'number' ? this.slides[slide] : slide;
    if (!s || s.slider !== this) return null;
    var list = this.slides.filter(function (x) { return x !== s; });
    this._slides = list;
    this._insert(s.el, index);
    this.refresh();
    return s;
  };

  // ------------------------------------------------------------ public API

  function handleFor(x) {
    var el = typeof x === 'string' ? doc.getElementById(x.replace(/^#/, '')) : x;
    if (el instanceof SliderHandle) return el;
    if (!el || el.nodeType !== 1 || !el.classList.contains(SLIDER)) return null;
    var h = handles.get(el);
    if (!h) {
      h = new SliderHandle(el);
      handles.set(el, h);
      injectStyle();
      h.refresh();
    }
    return h;
  }

  var Slider = {
    version: '0.1.0',
    for: handleFor,
    slidesOf: function (x) { var h = handleFor(x); return h ? h.slides : []; },
    slideOf: function (el) {
      var s = el && el.closest ? el.closest('.' + SLIDE) : null;
      var h = s ? handleFor(ownerOf(s)) : null;
      return h ? (h.slides.filter(function (x) { return x.el === s; })[0] || null) : null;
    },
    all: function () {
      return Array.prototype.map.call(doc.querySelectorAll('.' + SLIDER), handleFor);
    }
  };

  // ------------------------------------------------------ delegated events

  doc.addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest(BTN_SEL);
    if (!btn) return;
    var h = handleFor(btn.closest('.' + SLIDER));
    if (!h) return;
    e.preventDefault();
    btn.classList.contains(PREV) ? h.prev() : h.next();
  });

  doc.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    var t = e.target;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable) return;
    var h = handleFor(t.closest && t.closest('.' + SLIDER));
    if (!h || h.input.indexOf('keys') < 0) return;
    e.preventDefault();
    var rtl = getComputedStyle(h.el).direction === 'rtl';
    (e.key === 'ArrowRight') !== rtl ? h.next() : h.prev();
  });

  // swipe in swap mode (track mode scrolls natively)
  var swipe = null;
  doc.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' || !e.target.closest) return;
    var s = e.target.closest('.' + SLIDE);
    var h = s && handleFor(ownerOf(s));
    if (!h || h.mode !== 'swap' || h.input.indexOf('touch') < 0) return;
    swipe = { h: h, x: e.clientX, y: e.clientY };
  }, { passive: true });
  doc.addEventListener('pointerup', function (e) {
    var sw = swipe;
    swipe = null;
    if (!sw) return;
    var dx = e.clientX - sw.x, dy = e.clientY - sw.y;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return;
    dx < 0 ? sw.h.next() : sw.h.prev();
  }, { passive: true });
  doc.addEventListener('pointercancel', function () { swipe = null; }, { passive: true });

  // slides without .is-savable: no drag-out, no context menu "Save image as"
  function guard(e) {
    var s = e.target.closest && e.target.closest('.' + SLIDE);
    if (s && !s.classList.contains(SAVABLE) && ownerOf(s)) e.preventDefault();
  }
  doc.addEventListener('dragstart', guard);
  doc.addEventListener('contextmenu', guard);

  // ----------------------------------------------------------------- start

  function watch() {
    if (!root.MutationObserver) return;
    new MutationObserver(function (records) {
      records.forEach(function (r) {
        var touched = false;
        [r.addedNodes, r.removedNodes].forEach(function (nodes) {
          for (var i = 0; i < nodes.length; i++) {
            var n = nodes[i];
            if (n.nodeType !== 1) continue;
            if (n.matches('.' + SLIDE + ',.' + SLIDER + ',' + BTN_SEL) || n.querySelector('.' + SLIDE + ',.' + SLIDER)) {
              touched = true;
              if (r.addedNodes === nodes) {
                if (n.classList.contains(SLIDER)) handleFor(n);
                Array.prototype.forEach.call(n.querySelectorAll('.' + SLIDER), handleFor);
              }
            }
          }
        });
        if (touched && r.target.nodeType === 1) {
          markDirty(r.target.classList.contains(SLIDER) ? r.target : r.target.closest('.' + SLIDER));
        }
      });
    }).observe(doc.documentElement, { childList: true, subtree: true });
  }

  function start() {
    injectStyle();
    // the only eager pass: sliders must hide extra slides and start autoplay before anyone touches them
    Array.prototype.forEach.call(doc.querySelectorAll('.' + SLIDER), handleFor);
    watch();
    if (reduced.addEventListener) reduced.addEventListener('change', function () { Slider.all().forEach(function (h) { h._autoplay(); }); });
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start);
  else start();

  root.Slider = Slider;
  if (typeof module === 'object' && module.exports) module.exports = Slider;
})(typeof window !== 'undefined' ? window : this);
