export const permanentCompanyPhone = "+91 11 41715155";

export function companyContactSlots(contactIds, contactId) {
  const ids = Array.isArray(contactIds) ? contactIds : [];
  return [ids[0] || contactId || "permanent", ids[1] || "", ids[2] || ""];
}
