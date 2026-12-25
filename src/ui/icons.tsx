import type { ReactNode, SVGProps } from "react";
import type { NodeKind } from "@/shared/types";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

/** A 24×24 stroke icon, sized and coloured by props / currentColor. */
function Icon({ size = 14, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...rest}
    >
      {children}
    </svg>
  );
}

export const ChevronDownIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="m6 9 6 6 6-6" />
  </Icon>
);

export const BrowserIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 9h18" />
  </Icon>
);

export const ServerIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <path d="M3 9h18M3 15h18M7 6h.01M7 12h.01M7 18h.01" />
  </Icon>
);

export const DatabaseIcon = (p: IconProps) => (
  <Icon {...p}>
    <ellipse cx="12" cy="5" rx="8" ry="3" />
    <path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
  </Icon>
);

export const ChipIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="5" y="5" width="14" height="14" rx="2" />
    <rect x="9" y="9" width="6" height="6" />
    <path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" />
  </Icon>
);

export const KIND_ICONS: Record<NodeKind, (p: IconProps) => ReactNode> = {
  frontend: BrowserIcon,
  backend: ServerIcon,
  database: DatabaseIcon,
  llm: ChipIcon,
};

export const FlameIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5.5 1-8.5Z" />
  </Icon>
);

export const XCircleIcon = (p: IconProps) => (
  <Icon viewBox="0 0 13 13" strokeWidth="1.2" {...p}>
    <circle cx="6.5" cy="6.5" r="4.88" /><path d="M4.8 4.8L8.2 8.2M8.2 4.8L4.8 8.2" />
  </Icon>
);

export const TriangleIcon = (p: IconProps) => (
  <Icon viewBox="0 0 13 13" strokeWidth="1.15" {...p}>
    <path d="M6.5 1.78L11.37 10.56H1.62Z" /><path d="M6.5 5.11V7.71" />
    <circle cx="6.5" cy="9.18" r=".65" fill="currentColor" stroke="none" />
  </Icon>
);

export const OverIcon = (p: IconProps) => (
  <Icon viewBox="0 0 13 13" strokeWidth="1.2" {...p}>
    <circle cx="6.5" cy="6.5" r="4.88" /><path d="M6.5 4.06V6.98" />
    <circle cx="6.5" cy="8.93" r=".69" fill="currentColor" stroke="none" />
  </Icon>
);

export const CheckIcon = (p: IconProps) => (
  <Icon viewBox="0 0 13 13" strokeWidth="1.2" {...p}>
    <circle cx="6.5" cy="6.5" r="4.88" /><path d="M4.22 6.66L5.68 8.12L8.77 4.87" />
  </Icon>
);

export const CloseIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M18 6 6 18M6 6l12 12" />
  </Icon>
);

export const InfoIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 16v-4M12 8h.01" />
  </Icon>
);

export const PencilIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M17 3a2.8 2.8 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
  </Icon>
);

export const UsersIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="9" cy="8" r="4" />
    <path d="M2 21a7 7 0 0 1 14 0M16 3.1a4 4 0 0 1 0 7.8M22 21a7 7 0 0 0-4-6.3" />
  </Icon>
);

export const ExternalIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
  </Icon>
);

export const ShareIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M16 6l-4-4-4 4M12 2v13" />
  </Icon>
);
