const base = {
  width: 20,
  height: 20,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
};

const make = (paths) =>
  function Icon({ size = 20, ...props }) {
    return (
      <svg {...base} width={size} height={size} {...props}>
        {paths}
      </svg>
    );
  };

export const MapPin = make(
  <>
    <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 1 1 16 0Z" />
    <circle cx="12" cy="10" r="3" />
  </>
);

export const Clock = make(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </>
);

export const Ticket = make(
  <>
    <path d="M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a3 3 0 0 0 0 6v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a3 3 0 0 0 0-6Z" />
    <path d="M13 5v2M13 17v2M13 11v2" />
  </>
);

export const Camera = make(
  <>
    <path d="M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z" />
    <circle cx="12" cy="13" r="3.5" />
  </>
);

export const ShieldCheck = make(
  <>
    <path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6l-7-3Z" />
    <path d="m9 12 2 2 4-4" />
  </>
);

export const Wrench = make(
  <>
    <path d="M14.5 6.5a3.5 3.5 0 0 0 4.8 4.8L21 9.6V15l-5.5 5.5a2.1 2.1 0 0 1-3-3L18 12" />
    <path d="M9.5 3.5 3 10l3 3 6.5-6.5" />
  </>
);

export const ArrowRight = make(
  <>
    <path d="M5 12h14" />
    <path d="m13 6 6 6-6 6" />
  </>
);

export const Search = make(
  <>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </>
);

export const X = make(
  <>
    <path d="M6 6l12 12M18 6 6 18" />
  </>
);

export const Check = make(<path d="m5 13 4 4L19 7" />);

export const AlertTriangle = make(
  <>
    <path d="M10.3 3.9 2.5 18a2 2 0 0 0 1.8 3h15.4a2 2 0 0 0 1.8-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
    <path d="M12 9v4M12 17h.01" />
  </>
);

export const ChevronDown = make(<path d="m6 9 6 6 6-6" />);

export const Menu = make(<path d="M4 7h16M4 12h16M4 17h16" />);

export const LogOut = make(
  <>
    <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" />
    <path d="M10 8l-4 4 4 4M6 12h9" />
  </>
);

export const HomeIcon = make(
  <>
    <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1Z" />
  </>
);

export const Phone = make(
  <path d="M6 3h3l2 5-2.5 1.5a12 12 0 0 0 6 6L16 13l5 2v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4 5.2 2 2 0 0 1 6 3Z" />
);

export const Calendar = make(
  <>
    <rect x="3" y="5" width="18" height="16" rx="2" />
    <path d="M8 3v4M16 3v4M3 11h18" />
  </>
);

export const User = make(
  <>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21c0-4 3.6-6 8-6s8 2 8 6" />
  </>
);

export const Upload = make(
  <>
    <path d="M12 16V4" />
    <path d="m7 9 5-5 5 5" />
    <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
  </>
);

export const Copy = make(
  <>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M15 5.5A1.5 1.5 0 0 0 13.5 4H6a2 2 0 0 0-2 2v7.5A1.5 1.5 0 0 0 5.5 15" />
  </>
);

export const CheckCircle = make(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="m8.5 12.5 2.5 2.5 4.5-5" />
  </>
);

export const Inbox = make(
  <>
    <path d="M4 13h4l1.5 2.5h5L16 13h4" />
    <path d="M4 13 6.5 5h11L20 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z" />
  </>
);

export const Sparkle = make(
  <>
    <path d="M12 3v4M12 17v4M3 12h4M17 12h4" />
    <path d="M6.5 6.5 9 9M15 15l2.5 2.5M17.5 6.5 15 9M9 15l-2.5 2.5" />
  </>
);

export const Filter = make(<path d="M4 6h16M7 12h10M10 18h4" />);

export const Lamp = make(
  <>
    <path d="M9 4h6l2 4H7l2-4Z" />
    <path d="M12 8v9M9 21h6M8 17h8" />
  </>
);

export const Road = make(
  <>
    <path d="M8 3 4 21M16 3l4 18" />
    <path d="M12 5v3M12 12v3M12 19v2" />
  </>
);

export const Water = make(
  <>
    <path d="M3 9c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0M3 15c2-1.5 4-1.5 6 0s4 1.5 6 0 4-1.5 6 0" />
  </>
);

export const Building = make(
  <>
    <path d="M5 21V6a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v15" />
    <path d="M15 10h3a2 2 0 0 1 2 2v9M3 21h18M9 8h2M9 12h2M9 16h2" />
  </>
);

export const Bell = make(
  <>
    <path d="M18 9a6 6 0 1 0-12 0c0 5-2 6-2 6h16s-2-1-2-6" />
    <path d="M10.5 20a2 2 0 0 0 3 0" />
  </>
);

export const Lock = make(
  <>
    <rect x="4" y="10" width="16" height="10" rx="2" />
    <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    <path d="M12 14v2" />
  </>
);

export const EyeOff = make(
  <>
    <path d="M4 4l16 16" />
    <path d="M9.9 5.2A10.5 10.5 0 0 1 12 5c5 0 9 4 9 7 0 1.2-.6 2.6-1.7 3.8" />
    <path d="M6.2 7.3C4.8 8.6 4 10.2 4 12c0 3 4 7 9 7 2.2 0 4.2-.8 6-2" />
    <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
  </>
);

export const Star = make(
  <path d="m12 3.5 2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.9l6.1-.8L12 3.5Z" />
);

export const Loader = make(<path d="M12 3a9 9 0 1 0 9 9" />);

export const Play = make(<path d="M8 5.5v13l11-6.5-11-6.5Z" />);

export const Refresh = make(
  <>
    <path d="M20 11a8 8 0 1 0-2.5 6.5" />
    <path d="M20 5v6h-6" />
  </>
);

export const Plus = make(<path d="M12 5v14M5 12h14" />);

export const Key = make(
  <>
    <circle cx="8" cy="8" r="4" />
    <path d="m11 11 9 9M17.5 17.5 15 20" />
  </>
);

export const Trash = make(
  <>
    <path d="M4 7h16" />
    <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    <path d="m6 7 1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
    <path d="M10 11v6M14 11v6" />
  </>
);
