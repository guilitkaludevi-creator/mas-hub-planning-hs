import { useEffect, useRef } from 'react';

const REVEAL_SELECTOR =
  '.view-stage .glass-panel, .view-stage .offer-card, .view-stage .request-card, .view-stage .hero-strip';

export function InteractionPolish() {
  const spotlightRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    let frame = 0;
    let pointerX = -1000;
    let pointerY = -1000;

    const revealObserver = !reducedMotion.matches && 'IntersectionObserver' in window
      ? new IntersectionObserver((entries, observer) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          });
        }, { rootMargin: '0px 0px -36px 0px', threshold: 0.08 })
      : null;

    const observeReveals = (root: ParentNode) => {
      if (!revealObserver) return;
      const candidates = Array.from(root.querySelectorAll(REVEAL_SELECTOR));
      if (root instanceof HTMLElement && root.matches(REVEAL_SELECTOR)) candidates.unshift(root);
      candidates.forEach((element) => {
        if (element.classList.contains('reveal-pending') || element.classList.contains('is-visible')) return;
        element.classList.add('reveal-pending');
        revealObserver.observe(element);
      });
    };

    observeReveals(document);
    const mutations = new MutationObserver((records) => {
      records.forEach((record) => record.addedNodes.forEach((node) => {
        if (node instanceof HTMLElement) observeReveals(node);
      }));
    });
    const mainContent = document.querySelector('#main-content');
    if (mainContent) mutations.observe(mainContent, { childList: true, subtree: true });

    const moveSpotlight = () => {
      frame = 0;
      const spotlight = spotlightRef.current;
      if (spotlight) spotlight.style.transform = `translate3d(${pointerX}px, ${pointerY}px, 0) translate(-50%, -50%)`;
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!finePointer.matches || reducedMotion.matches) return;
      pointerX = event.clientX;
      pointerY = event.clientY;
      if (!frame) frame = requestAnimationFrame(moveSpotlight);

      const target = event.target instanceof Element ? event.target : null;
      const magnetic = target?.closest<HTMLElement>('[data-magnetic]');
      if (magnetic) {
        const rect = magnetic.getBoundingClientRect();
        const x = (event.clientX - rect.left - rect.width / 2) / Math.max(rect.width / 2, 1);
        const y = (event.clientY - rect.top - rect.height / 2) / Math.max(rect.height / 2, 1);
        magnetic.style.setProperty('--magnetic-x', `${x * 5}px`);
        magnetic.style.setProperty('--magnetic-y', `${y * 5}px`);
      }

      const card = target?.closest<HTMLElement>('[data-tilt]');
      if (card) {
        const rect = card.getBoundingClientRect();
        const x = (event.clientX - rect.left) / Math.max(rect.width, 1) - 0.5;
        const y = (event.clientY - rect.top) / Math.max(rect.height, 1) - 0.5;
        card.style.setProperty('--tilt-x', `${-y * 3}deg`);
        card.style.setProperty('--tilt-y', `${x * 3}deg`);
      }
    };

    const resetPointerEffect = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const related = event.relatedTarget instanceof Node ? event.relatedTarget : null;
      const magnetic = target?.closest<HTMLElement>('[data-magnetic]');
      if (magnetic && (!related || !magnetic.contains(related))) {
        magnetic.style.setProperty('--magnetic-x', '0px');
        magnetic.style.setProperty('--magnetic-y', '0px');
      }
      const card = target?.closest<HTMLElement>('[data-tilt]');
      if (card && (!related || !card.contains(related))) {
        card.style.setProperty('--tilt-x', '0deg');
        card.style.setProperty('--tilt-y', '0deg');
      }
    };

    const showSpotlight = () => spotlightRef.current?.classList.toggle('is-active', finePointer.matches && !reducedMotion.matches);
    showSpotlight();
    finePointer.addEventListener('change', showSpotlight);
    reducedMotion.addEventListener('change', showSpotlight);
    document.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerout', resetPointerEffect, { passive: true });

    return () => {
      mutations.disconnect();
      revealObserver?.disconnect();
      finePointer.removeEventListener('change', showSpotlight);
      reducedMotion.removeEventListener('change', showSpotlight);
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerout', resetPointerEffect);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  return <div ref={spotlightRef} className="cursor-spotlight" aria-hidden="true" />;
}
