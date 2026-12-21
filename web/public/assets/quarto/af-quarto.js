(() => {
  const init = () => {
    const root = document.documentElement;
    const body = document.body;
    const header = document.querySelector('.site-header');
    const themeButtons = Array.from(document.querySelectorAll('.quarto-site-theme-toggle'));
    const themeLabels = Array.from(document.querySelectorAll('[data-theme-label]'));
    const themeIcons = Array.from(document.querySelectorAll('[data-theme-icon]'));
    const menu = document.querySelector('[data-site-menu]');
    const quartoContent = document.getElementById('quarto-content');
    const commentsEmbed = document.querySelector('.comments-panel-embed');
    const commentsPanel = document.querySelector('.comments-panel');
    const footer = document.querySelector('.site-footer');
    const desktopQuery = window.matchMedia('(min-width: 1101px)');

    const themeColorMeta = document.querySelector('meta[data-theme-color]');
    const systemQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const syncTheme = () => {
      const isDark = body.classList.contains('quarto-dark');
      themeColorMeta?.setAttribute('content', isDark ? '#393736' : '#eee8de');
      themeLabels.forEach((label) => {
        label.textContent = isDark ? 'Dark theme' : 'Light theme';
      });
      themeIcons.forEach((icon) => {
        icon.setAttribute('icon', isDark ? 'fa6-solid:moon' : 'fa6-solid:sun');
      });
      themeButtons.forEach((button) => {
        button.setAttribute('aria-pressed', isDark ? 'true' : 'false');
      });
    };

    // Share the choice with the Astro pages (af-theme). Picking the theme the OS already
    // uses clears both keys, so the site follows the system again.
    const storeTheme = () => {
      const isDark = body.classList.contains('quarto-dark');
      try {
        if (isDark === systemQuery.matches) {
          localStorage.removeItem('af-theme');
          localStorage.removeItem('quarto-color-scheme');
        } else {
          localStorage.setItem('af-theme', isDark ? 'dark' : 'light');
        }
      } catch {}
    };

    // Spread the new theme in a circle from the button; switch at once where that is unsupported.
    let themeReveal = null;
    const revealTheme = (button, update) => {
      if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        update();
        return;
      }
      const box = button.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      // Percentages, because pixel values can be scaled differently inside the page snapshot.
      const percent = (value, size) => `${(value / size) * 100}%`;
      root.style.setProperty('--reveal-at', `${percent(x, innerWidth)} ${percent(y, innerHeight)}`);
      root.style.setProperty('--reveal-radius', percent(reach, Math.hypot(innerWidth, innerHeight) / Math.SQRT2));
      root.classList.add('theme-reveal');
      const transition = document.startViewTransition(update);
      themeReveal = transition;
      transition.finished.finally(() => {
        if (themeReveal === transition) root.classList.remove('theme-reveal');
      });
    };

    themeButtons.forEach((button) => {
      button.addEventListener('click', (event) => {
        event.preventDefault();
        revealTheme(button, () => {
          window.quartoToggleColorScheme?.();
          storeTheme();
          syncTheme();
        });
      });
    });

    // Keep other open tabs in sync.
    window.addEventListener('storage', (event) => {
      if (event.key !== 'af-theme' && event.key !== null) return;
      let stored = null;
      try {
        stored = localStorage.getItem('af-theme');
      } catch {}
      const wantDark = stored ? stored === 'dark' : systemQuery.matches;
      if (wantDark !== body.classList.contains('quarto-dark')) {
        window.quartoToggleColorScheme?.();
        storeTheme();
      }
    });

    new MutationObserver(syncTheme).observe(body, {
      attributes: true,
      attributeFilter: ['class'],
    });
    syncTheme();

    let afterContent = null;

    if (quartoContent instanceof HTMLElement) {
      afterContent = document.createElement('div');
      afterContent.className = 'quarto-after-content';
      quartoContent.insertAdjacentElement('afterend', afterContent);

      if (commentsPanel instanceof HTMLElement) {
        afterContent.appendChild(commentsPanel);
      }

      if (footer instanceof HTMLElement) {
        afterContent.appendChild(footer);
      }
    }

    if (commentsEmbed instanceof HTMLElement && quartoContent instanceof HTMLElement) {
      const moveCommentsIntoPanel = () => {
        const giscusNodes = Array.from(
          quartoContent.querySelectorAll('script[src="https://giscus.app/client.js"], .giscus, iframe.giscus-frame'),
        );

        giscusNodes.forEach((node) => {
          if (node.parentElement === commentsEmbed) {
            return;
          }
          commentsEmbed.appendChild(node);
        });
      };

      moveCommentsIntoPanel();
      new MutationObserver(moveCommentsIntoPanel).observe(quartoContent, {
        childList: true,
        subtree: true,
      });
    }

    const path = window.location.pathname;
    document.querySelectorAll('[data-nav-link]').forEach((link) => {
      if (!(link instanceof HTMLAnchorElement)) return;
      const href = (link.getAttribute('href') || '').replace(/(.)\/$/, '$1');
      const isActive =
        href === '/'
          ? path === '/'
          : path === href || path.startsWith(`${href}/`) || (href === '/blog' && path.startsWith('/posts/'));
      link.classList.toggle('is-active', isActive);
    });

    // The menu is a popover: the browser handles open/close, Escape and outside clicks.
    if (menu instanceof HTMLElement && typeof menu.hidePopover === 'function') {
      const closeMenu = () => {
        if (menu.matches(':popover-open')) menu.hidePopover();
      };

      menu.querySelectorAll('a').forEach((link) => link.addEventListener('click', closeMenu));
      window.matchMedia('(width > 980px)').addEventListener('change', (event) => {
        if (event.matches) closeMenu();
      });
    }

    // The margin ToC is hidden below 1300px, so mirror it as a collapsible box under the title.
    const tocList = document.querySelector('#TOC > ul');
    const titleBlock = document.getElementById('title-block-header');
    if (tocList instanceof HTMLElement && titleBlock instanceof HTMLElement) {
      const mobileToc = document.createElement('details');
      mobileToc.className = 'af-mobile-toc';
      const summary = document.createElement('summary');
      summary.textContent = 'On this page';
      const list = tocList.cloneNode(true);
      list.querySelectorAll('[id]').forEach((node) => node.removeAttribute('id'));
      list.querySelectorAll('a').forEach((link) => {
        link.classList.remove('active');
        link.addEventListener('click', () => {
          mobileToc.open = false;
        });
      });
      mobileToc.append(summary, list);
      titleBlock.insertAdjacentElement('afterend', mobileToc);
    }

    const backToTop = document.createElement('button');
    backToTop.type = 'button';
    backToTop.className = 'af-back-to-top';
    backToTop.setAttribute('aria-label', 'Back to top');
    backToTop.title = 'Back to top';
    backToTop.innerHTML = '<iconify-icon icon="fa6-solid:arrow-up" aria-hidden="true"></iconify-icon>';
    backToTop.addEventListener('click', () => {
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
    body.appendChild(backToTop);

    let backToTopTicking = false;
    const syncBackToTop = () => {
      backToTop.classList.toggle('is-visible', window.scrollY > window.innerHeight * 1.5);
      backToTopTicking = false;
    };
    window.addEventListener(
      'scroll',
      () => {
        if (backToTopTicking) return;
        backToTopTicking = true;
        window.requestAnimationFrame(syncBackToTop);
      },
      { passive: true },
    );
    syncBackToTop();

    if (!(header instanceof HTMLElement)) return;

    const getScrollY = () => window.scrollY || root.scrollTop || body.scrollTop || 0;
    let lastY = getScrollY();
    let ticking = false;
    // Set once the browser has evaluated scroll-state queries (see af-quarto.css).
    let cssHidesHeader = false;

    const syncHeaderOffset = () => {
      if (!desktopQuery.matches) {
        root.style.setProperty('--af-header-offset', '0px');
        header.classList.remove('is-hidden');
        return;
      }

      root.style.setProperty('--af-header-offset', `${Math.ceil(header.offsetHeight + 12)}px`);
    };

    const updateHeader = () => {
      const currentY = getScrollY();

      if (!desktopQuery.matches || cssHidesHeader) {
        header.classList.remove('is-hidden');
        lastY = currentY;
        ticking = false;
        return;
      }

      if (currentY <= 72 || currentY < lastY - 10) {
        header.classList.remove('is-hidden');
      } else if (currentY > lastY + 10) {
        header.classList.add('is-hidden');
      }

      lastY = currentY;
      ticking = false;
    };

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(updateHeader);
    };

    const onViewportChange = () => {
      syncHeaderOffset();
      updateHeader();
    };

    syncHeaderOffset();
    updateHeader();

    // Scroll-state queries resolve after the first layout, so probe a couple of frames in.
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        cssHidesHeader = getComputedStyle(body).getPropertyValue('--af-scroll-state').trim() === '1';
        if (cssHidesHeader) header.classList.remove('is-hidden');
      });
    });

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onViewportChange);
    desktopQuery.addEventListener('change', onViewportChange);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
