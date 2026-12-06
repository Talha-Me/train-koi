import React, { useEffect, useRef } from 'react';

/**
 * Clean, Direct-DOM Adsterra Ad Component for TrainKoi
 * - Injects scripts directly into the real page DOM (so Adsterra verifies trainkoi.com domain properly)
 * - Uses a sequential load queue for atOptions banners so multiple banners on the same page never collide
 */
const ADSTERRA_UNITS = {
  'banner-320x50': {
    key: 'a76d75baaa10fb034d4ef6671f7659a7',
    width: 320,
    height: 50,
    src: 'https://bauval.org/22/a76d75baaa10fb034d4ef6671f7659a7',
  },
  'banner-300x250': {
    key: '6548ab4e848e8cd018dc9e0603be89e4',
    width: 300,
    height: 250,
    src: 'https://bauval.org/22/6548ab4e848e8cd018dc9e0603be89e4',
  },
};

const NATIVE_CONTAINER_ID = 'container-f2d105463586b580aac0a7cc2635a0d4';
const NATIVE_SCRIPT_SRC = 'https://bauval.org/21/f2d105463586b580aac0a7cc2635a0d4';

// Sequential queue so multiple atOptions banners never overwrite each other's window.atOptions
let bannerQueue = Promise.resolve();

const AdsterraAd = ({ type = 'banner-320x50', style = {}, label = false }) => {
  const containerRef = useRef(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;

    if (type === 'native') {
      // Remove any stale native script so it re-initializes cleanly on route change
      const existing = document.querySelector(`script[src="${NATIVE_SCRIPT_SRC}"]`);
      if (existing) existing.remove();

      const script = document.createElement('script');
      script.async = true;
      script.setAttribute('fetchpriority', 'high');
      script.setAttribute('data-cfasync', 'false');
      script.src = NATIVE_SCRIPT_SRC;
      container.appendChild(script);

      return () => {
        cancelled = true;
        if (script.parentNode) script.parentNode.removeChild(script);
      };
    }

    const unit = ADSTERRA_UNITS[type];
    if (!unit) return;

    // Queue banner script injection sequentially so window.atOptions is isolated per banner
    bannerQueue = bannerQueue.then(
      () =>
        new Promise((resolve) => {
          if (cancelled || !containerRef.current) {
            resolve();
            return;
          }

          // Clear previous ad content if re-mounting
          containerRef.current.innerHTML = '';

          // Set global atOptions right before loading this banner's script
          window.atOptions = {
            key: unit.key,
            format: 'iframe',
            height: unit.height,
            width: unit.width,
            params: {},
          };

          const invokeScript = document.createElement('script');
          invokeScript.type = 'text/javascript';
          invokeScript.setAttribute('data-cfasync', 'false');
          invokeScript.src = unit.src;

          const finish = () => setTimeout(resolve, 250);
          invokeScript.onload = finish;
          invokeScript.onerror = finish;

          containerRef.current.appendChild(invokeScript);
        })
    );

    return () => {
      cancelled = true;
      if (container) container.innerHTML = '';
    };
  }, [type]);

  if (type === 'native') {
    return (
      <div
        ref={containerRef}
        style={{
          width: '100%',
          maxWidth: '900px',
          margin: '16px auto',
          textAlign: 'center',
          overflow: 'hidden',
          boxSizing: 'border-box',
          ...style,
        }}
      >
        <div id={NATIVE_CONTAINER_ID} />
      </div>
    );
  }

  const unit = ADSTERRA_UNITS[type];
  if (!unit) return null;

  return (
    <div
      style={{
        width: '100%',
        margin: '14px auto',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: `${unit.height}px`,
        overflow: 'hidden',
        ...style,
      }}
    >
      {label && (
        <span
          style={{
            fontSize: '10px',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: '#94a3b8',
            marginBottom: '4px',
            fontWeight: 600,
          }}
        >
          Advertisement
        </span>
      )}
      <div
        ref={containerRef}
        style={{
          width: `${unit.width}px`,
          minHeight: `${unit.height}px`,
          maxWidth: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      />
    </div>
  );
};

export default AdsterraAd;
