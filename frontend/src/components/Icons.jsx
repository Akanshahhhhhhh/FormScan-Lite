// Small line icons (24px grid, inherit text colour). Decorative: always paired with a text label.
const Svg = ({ children }) => (
  <svg className="icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor"
    strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {children}
  </svg>
);

export const IconDocument = () => (
  <Svg>
    <path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" />
    <path d="M14 3v5h5M9 13h6M9 17h4" />
  </Svg>
);

export const IconTranslate = () => (
  <Svg>
    <path d="M4 5h8M8 3v2M6 5c.5 3 2.5 5.5 5 7M10 5c-.6 3.4-2.8 6.2-6 8" />
    <path d="M13 21l4-9 4 9M14.5 18h5" />
  </Svg>
);

export const IconQuestion = () => (
  <Svg>
    <path d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-7l-5 4v-4H6a2 2 0 0 1-2-2z" />
    <path d="M9.8 8.2a2.3 2.3 0 1 1 3.2 2.1c-.6.3-1 .8-1 1.5M12 14.2h.01" />
  </Svg>
);

export const IconCamera = () => (
  <Svg>
    <path d="M4 8a2 2 0 0 1 2-2h1.5l1.5-2h6l1.5 2H18a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
    <circle cx="12" cy="12.5" r="3.5" />
  </Svg>
);

export const IconImage = () => (
  <Svg>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="M20.5 16l-5-5-8.5 8.5" />
  </Svg>
);

export const IconForm = () => (
  <Svg>
    <rect x="4" y="3" width="16" height="18" rx="2" />
    <path d="M8 8h3M13 8h3M8 12.5h3M13 12.5h3M8 17h8" />
  </Svg>
);
