// src/utils/gtag.ts
export const GA_MEASUREMENT_ID = "G-ZMLBM5GTYV";

/** The customer's address link (/location/<token>, then /location): never tracked. */
export const isSecretPath = (url: string) => /^\/location(\/|$|\?|#)/.test(url);

export const pageview = (url: string) => {
  // No Google tag is loaded on /location (index.html); never send one anyway
  if (isSecretPath(url) || isSecretPath(window.location.pathname)) return;
  if (!(window as any).gtag) return;

  (window as any).gtag("config", GA_MEASUREMENT_ID, {
    page_path: url,
    page_title: document.title,
  });
};

export const event = (action: string, params: Record<string, any>) => {
  if (isSecretPath(window.location.pathname)) return;
  if (!(window as any).gtag) return;

  (window as any).gtag("event", action, params);
};
