import React, { useEffect, useRef } from 'react';

/**
 * Clean, Non-Intrusive Adsterra Ad Component for TrainKoi
 * - Uses isolated iframe srcDoc for 320x50 and 300x250 banners so multiple units never collide on window.atOptions
 * - Uses useEffect/useRef for Native Banner
 * - Includes fixed min-height wrappers to prevent Cumulative Layout Shift (CLS)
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

const AdsterraAd = ({ type = 'banner-320x50', style = {}, label = true }) => {
  const nativeWrapperRef = useRef(null);

  useEffect(() => {
    if (type !== 'native') return;
    const wrapper = nativeWrapperRef.current;
    if (!wrapper) return;

    // Avoid duplicate script injection in the same container
    const existingScript = document.querySelector(`script[src="${NATIVE_SCRIPT_SRC}"]`);
    if (existingScript) {
      existingScript.remove();
    }

    const script = document.createElement('script');
    script.async = true;
    script.setAttribute('fetchpriority', 'high');
    script.setAttribute('data-cfasync', 'false');
    script.src = NATIVE_SCRIPT_SRC;
    wrapper.appendChild(script);

    return () => {
      if (script.parentNode) {
        script.parentNode.removeChild(script);
      }
    };
  }, [type]);

  if (type === 'native') {
    return (
      <div
        ref={nativeWrapperRef}
        style={{
          width: '100%',
          maxWidth: '900px',
          margin: '20px auto',
          padding: '10px 12px',
          minHeight: '120px',
          textAlign: 'center',
          overflow: 'hidden',
          borderRadius: '14px',
          background: 'rgba(248, 250, 252, 0.7)',
          border: '1px solid rgba(226, 232, 240, 0.8)',
          boxSizing: 'border-box',
          ...style,
        }}
      >
        {label && (
          <div
            style={{
              fontSize: '10px',
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: '#94a3b8',
              marginBottom: '6px',
              fontWeight: 600,
            }}
          >
            Advertisement
          </div>
        )}
        <div id={NATIVE_CONTAINER_ID} />
      </div>
    );
  }

  const unit = ADSTERRA_UNITS[type];
  if (!unit) return null;

  const iframeDoc = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      html, body {
        margin: 0;
        padding: 0;
        overflow: hidden;
        background: transparent;
        display: flex;
        justify-content: center;
        align-items: center;
        width: ${unit.width}px;
        height: ${unit.height}px;
      }
    </style>
  </head>
  <body>
    <script>
      atOptions = {
        'key' : '${unit.key}',
        'format' : 'iframe',
        'height' : ${unit.height},
        'width' : ${unit.width},
        'params' : {}
      };
    </script>
    <script data-cfasync="false" src="${unit.src}"></script>
  </body>
</html>`;

  return (
    <div
      style={{
        width: '100%',
        margin: '16px auto',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: `${unit.height + (label ? 20 : 0)}px`,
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
      <iframe
        title={`adsterra-${type}`}
        srcDoc={iframeDoc}
        width={unit.width}
        height={unit.height}
        frameBorder="0"
        scrolling="no"
        loading="lazy"
        sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-same-origin allow-top-navigation-by-user-activation"
        style={{
          border: 'none',
          overflow: 'hidden',
          display: 'block',
          maxWidth: '100%',
          borderRadius: '8px',
        }}
      />
    </div>
  );
};

export default AdsterraAd;
