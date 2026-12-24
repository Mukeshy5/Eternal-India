export const panelSections = {
  enquiries: { label: "All enquiries", title: "Enquiries", group: "Workspace", icon: "inbox" },
  notifications: { label: "Notifications", title: "Notifications", group: "Workspace", icon: "bell" },
  activity: { label: "Activity History", title: "Activity History", group: "Workspace", icon: "clock" },
  "data-control": { label: "Data Control", title: "Data Control", group: "Administration", icon: "archive", technical: true },
  "razorpay-setup": { label: "Razorpay Setup", title: "Razorpay Setup", group: "Operations", icon: "spark", technical: true },
  payments: { label: "Online Payments", title: "Online Payments", group: "Operations", icon: "archive", adminPanelOnly: true },
  invoices: { label: "Billing / Invoice", title: "Billing / Invoice", group: "Operations", icon: "archive" },
  staff: { label: "Staff Management", title: "Staff Management", group: "People", icon: "people", permission: "view" },
  "staff-accounts": { label: "Staff Login Accounts", title: "Staff Login Accounts", group: "People", icon: "people", technical: true },
  "staff-attendance": { label: "Staff Attendance", title: "Attendance Calendar", group: "People", icon: "calendar", permission: "view" },
  "staff-cards": { label: "Download ID Card", title: "Employee ID Cards", group: "People", icon: "archive", permission: "export" },
  "staff-reports": { label: "Attendance Reports", title: "Attendance Reports", group: "People", icon: "clock", permission: "view" },
  "joining-letters": { label: "Joining Letter", title: "Joining Letters", group: "People", icon: "archive", permission: "view" },
  "experience-letters": { label: "Experience Letter", title: "Experience Letters", group: "People", icon: "archive", permission: "view" },
  hotels: { label: "Add hotel", title: "Hotel Inventory", group: "Operations", icon: "pin" },
  gst: { label: "Add GST", title: "GST Management", group: "Operations", icon: "archive" },
  "office-addresses": { label: "Address Add", title: "Office Addresses", group: "Operations", icon: "pin" },
  contacts: { label: "Add Contact", title: "Company Contact Numbers", group: "Operations", icon: "phone" },
  vouchers: { label: "Journey Voucher", title: "Journey Vouchers", group: "Operations", icon: "calendar" },
  "voucher-history": { label: "Journey Voucher History", title: "Journey Voucher History", group: "Operations", icon: "archive" },
  programs: { label: "Program Management", title: "Tour Programs", group: "Operations", icon: "calendar", technicalPermission: "dashboard" },
  accounts: { label: "Panel accounts", title: "Panel Accounts", group: "Administration", icon: "people", adminOnly: true },
  security: { label: "Profile & security", title: "Profile & Security", group: "Account", icon: "people", technical: true },
  promotions: { label: "Tour amounts & offers", title: "Tour Pricing & Offers", group: "Website", icon: "spark", technical: true },
  festivals: { label: "Special Days & Festival Management", title: "Festival Management", group: "Website", icon: "spark", technical: true },
};
export function panelSection(pathname, base) {
  const path = pathname.replace(/\/+$/, "");
  if (path === base) return "enquiries";
  const key = path.startsWith(`${base}/`) ? path.slice(base.length + 1) : "";
  return ["login", "register", "forgot-password", "reset-password"].includes(key) || Object.hasOwn(panelSections, key) ? key : "not-found";
}
export const sectionPath = (base, key) => key === "enquiries" ? base : `${base}/${key}`;
export function safePanelDestination(path, base) {
  if (typeof path !== "string" || !path.startsWith(`${base}/`) && path !== base && !path.startsWith(`${base}?`)) return base;
  const section = panelSection(path.split(/[?#]/)[0], base);
  return section !== "not-found" && !["login", "register", "forgot-password", "reset-password"].includes(section) ? path : base;
}
