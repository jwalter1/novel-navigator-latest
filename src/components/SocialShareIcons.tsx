import React from 'react';

interface IconProps {
  className?: string;
}

export const XBrandIcon: React.FC<IconProps> = ({ className }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

export const ThreadsBrandIcon: React.FC<IconProps> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M19 12a7 7 0 1 0-2.6 5.45" />
    <path d="M15.6 11.4c-.3-2.1-1.6-3.3-3.6-3.3-2.2 0-3.7 1.4-3.7 3.5 0 2.2 1.6 3.5 3.8 3.5 2.1 0 3.6-1.2 3.7-3.4.1-2.6-1.2-4.8-3.8-4.8" />
    <path d="M15.8 11.9c.1 1.6 1.2 2.5 2.4 2.1 1.1-.4 1.6-1.8 1.3-3.4" />
  </svg>
);

export const BlueskyBrandIcon: React.FC<IconProps> = ({ className }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
    <path d="M5.75 4.42c2.52 1.9 5.23 5.74 6.25 7.82 1.02-2.08 3.73-5.92 6.25-7.82C20.06 3.06 23 2 23 5.36c0 .67-.38 5.62-.61 6.43-.78 2.78-3.63 3.49-6.16 3.06 4.43.75 5.56 3.25 3.12 5.75-4.62 4.74-6.64-1.19-7.16-2.71-.1-.28-.14-.41-.19-.41s-.09.13-.19.41c-.52 1.52-2.54 7.45-7.16 2.71-2.44-2.5-1.31-5 3.12-5.75-2.53.43-5.38-.28-6.16-3.06C1.38 10.98 1 6.03 1 5.36 1 2 3.94 3.06 5.75 4.42z" />
  </svg>
);

export const WhatsAppBrandIcon: React.FC<IconProps> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M20.5 11.8a8.5 8.5 0 0 1-12.5 7.5L3.5 20.5l1.3-4.3A8.5 8.5 0 1 1 20.5 11.8Z" />
    <path d="M9.4 9.1c.2-.4.5-.5.8-.5h.5c.2 0 .4.1.5.4l.7 1.6c.1.3.1.5-.1.7l-.4.5c-.1.1-.2.3-.1.5.4.8 1.2 1.5 2 1.9.2.1.4.1.5-.1l.6-.6c.2-.2.4-.2.7-.1l1.5.7c.3.1.4.3.4.6 0 .7-.5 1.4-1.3 1.5-.9.1-2.5-.1-4.3-1.4-1.6-1.2-2.6-2.8-2.8-3.8-.2-.8.1-1.5.8-1.9Z" />
  </svg>
);

export const RedditBrandIcon: React.FC<IconProps> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="12" cy="14" r="6.5" />
    <circle cx="18.5" cy="11.5" r="1.5" />
    <circle cx="5.5" cy="11.5" r="1.5" />
    <path d="M12 7.5 13.8 4l3.2.7" />
    <circle cx="18.2" cy="5" r="1" fill="currentColor" stroke="none" />
    <circle cx="9.6" cy="13.5" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="14.4" cy="13.5" r="0.9" fill="currentColor" stroke="none" />
    <path d="M9.6 16.5c.7.7 1.5 1 2.4 1s1.7-.3 2.4-1" />
  </svg>
);

export const FacebookBrandIcon: React.FC<IconProps> = ({ className }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
    <path d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.413c0-3.025 1.792-4.697 4.533-4.697 1.312 0 2.686.235 2.686.235v2.971H15.83c-1.491 0-1.956.93-1.956 1.886v2.265h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073z" />
  </svg>
);
