export type TourStep = {
  id: string;
  route: string;
  selector: string;
  title: string;
  body: string;
};

const heading = "#main-content h1:not(.sr-only)";
const core: readonly TourStep[] = [
  { id: "feed", route: "/app", selector: '[data-tour="home-feed"]', title: "Your Home feed", body: "See community updates and find out what founders are building." },
  { id: "explore", route: "/app", selector: '[aria-label="Explore PtahX"]', title: "Explore shortcuts", body: "Jump straight to products, people or the Tracking Centre." },
  { id: "discover", route: "/app/discover", selector: '[data-tour="discover-search"]', title: "Find opportunities", body: "Search by role, skill or keyword. Narrow results with the filters." },
  { id: "connections", route: "/app/connections", selector: heading, title: "Build connections", body: "Connect with people before starting eligible conversations." },
  { id: "messages", route: "/app/messages", selector: '[data-tour="chat-search"]', title: "Find your conversations", body: "Use this search field to find a person or chat." },
  { id: "message-filters", route: "/app/messages", selector: '[aria-label="Conversation filters"]', title: "Filter conversations", body: "Select Unread for new messages or Deals for agreement conversations." },
  { id: "new-chat", route: "/app/messages", selector: '[data-tour="chat-find-people"]', title: "Start a conversation", body: "This button opens people discovery. Connect with someone to start an eligible chat." },
  { id: "trader", route: "/app/trader", selector: heading, title: "Become a trader", body: "Eligible accounts can activate publishing access through automatic checks." },
  { id: "deals", route: "/app/deals", selector: heading, title: "Manage agreements", body: "Accepted proposals become Deals. Track work, milestones and approvals here." },
  { id: "tracking", route: "/app/track", selector: heading, title: "Tracking Centre", body: "Select a product agreement to check available carrier and delivery updates." },
  { id: "settings", route: "/app/settings", selector: '#main-content [aria-label="Appearance"]', title: "Make it yours", body: "Choose Light, Dark or System appearance. Return here for account settings." },
  { id: "security", route: "/app/settings", selector: '#main-content a[href="/app/settings/security"]', title: "Protect your account", body: "Open Security settings to manage your account protection controls." },
  { id: "support", route: "/app/service-center", selector: heading, title: "Get help", body: "Open a support request and follow its progress in the Service Center." },
];

export function buildProductTour(pathname: string): TourStep[] {
  const current = core.filter((step) => step.route === pathname);
  if (current.length) return [...current, ...core.filter((step) => step.route !== pathname)];
  if (pathname.startsWith("/app/messages/")) {
    return [
      { id: "composer", route: pathname, selector: '[aria-label="Message composer"] textarea', title: "Write a message", body: "Type your message here and send when ready." },
      { id: "make-deal", route: pathname, selector: 'button[aria-label="Make a Deal"]', title: "Make a Deal", body: "When available, open the proposal builder to agree on scope, milestones and terms." },
      ...core,
    ];
  }
  if (pathname.startsWith("/app/deals/")) {
    return [
      { id: "agreement", route: pathname, selector: heading, title: pathname.endsWith("/deliveries") ? "Deal deliveries" : "Deal workspace", body: pathname.endsWith("/deliveries") ? "Providers submit work. Clients review the actual delivery before approving." : "Review the accepted terms and current progress before taking the next action." },
      ...core,
    ];
  }
  return [...core];
}

export type SpotlightRect = { x: number; y: number; width: number; height: number };

/** Never spotlight hidden or offscreen nodes. Clip the hole to the viewport. */
export function clampSpotlight(rect: { left: number; top: number; right: number; bottom: number }, width: number, height: number): SpotlightRect | null {
  if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= width || rect.top >= height || rect.right - rect.left < 2 || rect.bottom - rect.top < 2) return null;
  const x = Math.max(0, rect.left - 6);
  const y = Math.max(0, rect.top - 6);
  const right = Math.min(width, rect.right + 6);
  const bottom = Math.min(height, rect.bottom + 6);
  return { x, y, width: right - x, height: bottom - y };
}
