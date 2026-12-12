import type { IconName } from "@/components/icons";

/**
 * Every tool in a workspace, once. The sidebar shows the sections; a section's tools are tabs
 * across the top of its pages; the More page lists them all. A tool added here shows up in each,
 * so nothing can end up reachable only by typing its address.
 */
export type SectionKey = "home" | "money" | "documents" | "tax" | "ask" | "more";
export type CountKey = "needsYou" | "flags" | "unmatched" | "review" | "setupLeft" | "unread";

export interface Tool {
  /** After /w/<workspace>, e.g. "/invoices". */
  path: string;
  label: string;
  /** One plain line for the More page. */
  about: string;
  icon: IconName;
  section: SectionKey;
  count?: CountKey;
  /** Other addresses that belong to this tool. */
  also?: string[];
  /** Only listed when it applies to this workspace. */
  only?: "esfca";
  /** Listed on More but not as a tab: it's a page inside another tool, or is reached another way. */
  moreOnly?: boolean;
  /** For freelancers, on More only. */
  officeTab?: boolean;
}

export const SECTIONS: Array<{ key: SectionKey; label: string; icon: IconName; count?: CountKey; urgent?: boolean; title: string }> = [
  { key: "home", label: "Home", icon: "home", count: "needsYou", urgent: true, title: "Your day" },
  { key: "money", label: "Money", icon: "card", count: "unmatched", title: "Money" },
  { key: "documents", label: "Documents", icon: "folder", count: "review", title: "Documents" },
  { key: "tax", label: "Tax file", icon: "briefcase", title: "Tax and records" },
  { key: "ask", label: "Ask your books", icon: "sparkle", title: "Ask" },
  { key: "more", label: "More", icon: "menu", count: "setupLeft", urgent: true, title: "Set up and run Aerion" },
];

export const TOOLS: Tool[] = [
  { section: "home", path: "/inbox", also: ["/drafts"], label: "Today", about: "What needs you now: emails to approve, tasks and anything to check.", icon: "home", count: "needsYou" },
  { section: "home", path: "/flags", label: "Problems found", about: "Late payments, missing certificates, wrong purpose codes and suspicious emails.", icon: "shield", count: "flags" },
  { section: "home", path: "/dashboard", label: "Financial overview", about: "What you're owed, how fast clients pay and what getting paid costs.", icon: "chart" },
  { section: "home", path: "/notifications", label: "Notifications", about: "What happened while you were away, and which emails Aerion sends you.", icon: "bell", count: "unread", moreOnly: true },

  { section: "money", path: "/invoices", label: "Invoices", about: "Write, send and follow up invoices; credit notes are on each invoice.", icon: "invoice" },
  { section: "money", path: "/payments", label: "Payments", about: "Money that came in, and the invoices it paid.", icon: "card", count: "unmatched" },
  { section: "money", path: "/clients", label: "Clients", about: "Who pays you, on what terms, and monthly retainers.", icon: "users" },
  { section: "money", path: "/accounts", label: "Foreign currency account", about: "Your ESFCA: the balance, conversions and retention limit.", icon: "bank", only: "esfca" },

  { section: "documents", path: "/documents", label: "All documents", about: "Add bank advices, photos and statements, and see everything read so far.", icon: "folder", count: "review" },
  { section: "documents", path: "/import", label: "Import a spreadsheet", about: "Bring in clients, open invoices and earlier income from CSV files.", icon: "upload" },

  { section: "tax", path: "/export", label: "Tax-year file", about: "Every export payment with its proof, ready for your accountant.", icon: "briefcase" },
  { section: "tax", path: "/close", label: "Month-end close", about: "A checklist to finish each month, with a report.", icon: "calendarCheck", officeTab: true },
  { section: "tax", path: "/audit", label: "Audit history", about: "Who did what and when. It can't be edited.", icon: "history" },

  { section: "ask", path: "/ask", label: "Ask your books", about: "Ask a question in plain words; the answer comes from your records.", icon: "sparkle" },

  { section: "more", path: "/more", label: "All tools", about: "", icon: "menu", moreOnly: false },
  { section: "more", path: "/setup", label: "Setup", about: "Business details, bank accounts, invoice numbers and your mailbox.", icon: "checklist", count: "setupLeft" },
  { section: "more", path: "/settings", label: "Settings & people", about: "Who can approve, who is invited, and whether AI reads documents.", icon: "gear" },
  { section: "more", path: "/runs", label: "Run history", about: "Each time Aerion worked, step by step, with what it cost.", icon: "run" },
  { section: "more", path: "/ai", label: "AI usage", about: "Every Gemini call: what it was for, tokens, cost and time.", icon: "sparkle" },
  { section: "more", path: "/rules", label: "Rules library", about: "The tax and banking rules Aerion applies, and where they come from.", icon: "sliders" },
  { section: "more", path: "/settings/data", label: "Export or delete your data", about: "Download everything, or delete the workspace.", icon: "doc", moreOnly: true },
];

export type Counts = Partial<Record<CountKey, number>>;
export interface ToolScope {
  kind: "company" | "freelancer" | string;
  esfca: boolean;
}

/** The tools that apply to this workspace. */
export const toolsFor = (w: ToolScope) => TOOLS.filter((t) => t.only !== "esfca" || w.esfca);

/** The ones that get a tab at the top of their section. */
export const tabsFor = (w: ToolScope) => toolsFor(w).filter((t) => !t.moreOnly && !(t.officeTab && w.kind === "freelancer"));

/** Where a tool opens. The account page sits one level down. */
export const toolHref = (base: string, t: Tool) => `${base}${t.path === "/accounts" ? "/accounts/esfca" : t.path}`;
