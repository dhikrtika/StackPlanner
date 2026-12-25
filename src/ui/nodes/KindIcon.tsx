import type { ReactNode } from "react";
import type { ComponentKind } from "@/shared/types";

const ink = "var(--color-ink)";
const icons: Record<ComponentKind, { name: string; drawing: ReactNode }> = {
  frontend: { name: "Frontend", drawing: <>
    <rect x="1" y="1" width="34" height="26" rx="2" /><path d="M1 9H35" />
  </> },
  cdn: { name: "CDN", drawing: <>
    <circle cx="18" cy="14" r="12.6" /><ellipse cx="18" cy="14" rx="5.5" ry="12.6" />
    <path d="M5.4 14H30.6M7.6 7.4H28.4M7.6 20.6H28.4" />
  </> },
  loadBalancer: { name: "Load balancer", drawing: <>
    <path d="M1 14H29M10 14L17 4.5H29M10 14L17 23.5H29" fill="none" strokeWidth="2" />
    <path d="M28 1.5L34 4.5L28 7.5ZM28 11L34 14L28 17ZM28 20.5L34 23.5L28 26.5Z" fill={ink} stroke="none" />
  </> },
  apiGateway: { name: "API gateway", drawing: <>
    <path d="M4 11V26.5H12V11Z" /><path d="M1.5 26.5H34" /><path d="M8 8.6L34 1.6V6.4L8 13.4Z" />
    <path d="M15 6.7L20 5.4V10.2L15 11.5ZM26 3.8L31 2.4V7.2L26 8.6Z" fill={ink} />
  </> },
  auth: { name: "Auth", drawing: <>
    <path d="M10.5 13V8.5A7.5 7 0 0 1 25.5 8.5V13" fill="none" />
    <rect x="5" y="12" width="26" height="15" rx="2" /><path d="M18 17.5V21.5" strokeWidth="2" />
  </> },
  server: { name: "Server", drawing: <>
    <path d="M1 5.6H4M1 22.4H4M32 5.6H35M32 22.4H35" strokeWidth="2.4" />
    <rect x="4" y="1" width="28" height="26" rx="1.5" />
    <path d="M4 9.7H32M4 18.3H32M8 5.4H11M8 14H11M8 22.6H11" />
  </> },
  serverless: { name: "Serverless", drawing: <>
    <path d="M10 25.5A7 7 0 0 1 9 11.6A9.5 9.5 0 0 1 27 9.4A8.1 8.1 0 0 1 26.5 25.5Z" />
    <path d="M19.5 9.5L13 17.5H17.5L16 23.5L23 15H18.5Z" fill={ink} stroke="none" />
  </> },
  worker: { name: "Worker", drawing: <>
    <path d="M18 1V27M5 14H31M8.8 4.8L27.2 23.2M27.2 4.8L8.8 23.2" strokeWidth="4.4" />
    <circle cx="18" cy="14" r="8.6" /><circle cx="18" cy="14" r="3" />
  </> },
  sql: { name: "SQL", drawing: <>
    <path d="M5 5.2A13 4.2 0 0 1 31 5.2V22.8A13 4.2 0 0 1 5 22.8Z" />
    <path d="M5 5.2A13 4.2 0 0 0 31 5.2M5 11.07A13 4.2 0 0 0 31 11.07M5 16.93A13 4.2 0 0 0 31 16.93" fill="none" />
  </> },
  nosql: { name: "NoSQL", drawing: <>
    <path d="M11.5 2H10.5Q7 2 7 5.5V10Q7 14 3 14Q7 14 7 18V22.5Q7 26 10.5 26H11.5M24.5 2H25.5Q29 2 29 5.5V10Q29 14 33 14Q29 14 29 18V22.5Q29 26 25.5 26H24.5" fill="none" strokeWidth="2.2" />
    <path d="M13 9H23M13 14H19M13 19H23" fill="none" strokeWidth="2" />
  </> },
  vectorDb: { name: "Vector DB", drawing: <>
    <path d="M4 6L10 1.5H26L32 6V22L26 26.5H10L4 22Z" /><path d="M4 6L10 10.5H26L32 6" fill="none" />
    <path d="M11 21L17 15L25 20" fill="none" />
    <g fill={ink}><circle cx="11" cy="21" r="1.2" /><circle cx="17" cy="15" r="1.2" /><circle cx="25" cy="20" r="1.2" /></g>
  </> },
  cache: { name: "Cache", drawing: <>
    <path d="M6 20V26M10 20V26M14 20V26M18 20V26M26 20V26M30 20V26" />
    <rect x="2" y="4" width="32" height="17" rx="1" /><rect x="6" y="8.5" width="6" height="7" />
    <rect x="15" y="8.5" width="6" height="7" /><rect x="24" y="8.5" width="6" height="7" />
  </> },
  fileStorage: { name: "File storage", drawing: <>
    <path d="M2 26.5V3H13L16.5 7H34V26.5Z" /><path d="M2 11.5H34" />
  </> },
  search: { name: "Search", drawing: <>
    <path d="M23 20L31 26.5" strokeWidth="3.4" /><circle cx="15.5" cy="12.5" r="10.5" />
  </> },
  queue: { name: "Queue", drawing: <>
    <rect x="4" y="5" width="28" height="18" /><path d="M24 11H29V17H24ZM16 11H21V17H16Z" fill={ink} />
    <rect x="8" y="11" width="5" height="6" /><path d="M3 2V26M33 2V26" strokeWidth="2.4" />
  </> },
  llm: { name: "LLM", drawing: <>
    <path d="M11.5 1V27M18 1V27M24.5 1V27M1 9H35M1 14H35M1 19H35" />
    <rect x="5" y="5" width="26" height="18" rx="1.5" /><circle cx="9" cy="9" r="1.3" />
  </> },
};

export const kindName = (kind: ComponentKind) => icons[kind].name;

export function KindIcon({ kind }: { kind: ComponentKind }) {
  return (
    <svg data-icon={kind} width="36" height="28" viewBox="0 0 36 28" aria-hidden>
      <g fill="var(--color-surface)" stroke={ink} strokeWidth="1.5" strokeLinejoin="round">{icons[kind].drawing}</g>
    </svg>
  );
}
