export const programPermissions = {
  view: "View tour programs and saved itineraries",
  create: "Create tour programs and saved itineraries",
  edit: "Edit tour programs, saved itineraries and package terms",
  delete: "Delete tour programs and saved itineraries",
  export: "Generate itinerary PDFs",
};

export const programPermissionKeys = Object.freeze(Object.keys(programPermissions));
export const fullProgramPermissions = programPermissionKeys;
export const programPdfDefaults = Object.freeze({
  showQuotationTable: true,
  showHotelDetails: true,
  showPackageTerms: true,
  pdfHeaderImageWidthMm: 170,
  pdfHeaderImageHeightMm: 35,
});
