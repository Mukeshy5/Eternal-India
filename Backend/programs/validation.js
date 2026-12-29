import { moneyToPaise } from "../../shared/voucherBilling.js";
import { programPdfDefaults } from "../../shared/programs.js";

const clean = (value, max) => typeof value === "string" ? value.trim().replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").slice(0, max) : "";
const validStartDate = (value) => {
  if (!value) return true;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
const asInteger = (value, min, max) => {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : null;
};
const strings = (value, maxItems, maxLength) => Array.isArray(value)
  ? value.slice(0, maxItems).map((entry) => clean(entry, maxLength)).filter(Boolean)
  : [];
const textColor = (value) => typeof value === "string" && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : "#173b35";
const dateValid = (value) => !value || typeof value === "string" && validStartDate(value);
const imageDataUrl = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const itineraryIdValid = (value) => typeof value === "string" && /^[a-f\d]{24}$/i.test(value);

export function validateProgram(body) {
  const errors = {}, input = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const status = input.status === "saved" ? "saved" : input.status === "draft" ? "draft" : null;
  if (!status) errors.status = "Choose Draft or Saved.";
  const programName = clean(input.programName, 160), tourName = clean(input.tourName, 160);
  if (!programName) errors.programName = "Enter a tour program name.";
  if (!tourName) errors.tourName = "Enter a tour name.";
  if (!dateValid(input.startDate || "")) errors.startDate = "Choose a valid tour starting date.";
  const days = asInteger(input.duration?.days, 1, 180), nights = asInteger(input.duration?.nights, 0, 180);
  if (days === null) errors.durationDays = "Choose a tour duration from 1 to 180 days.";
  if (nights === null || days !== null && nights > days) errors.durationNights = "Choose a valid number of nights that does not exceed the number of days.";
  const travellers = asInteger(input.travellers, 1, 100000);
  if (travellers === null) errors.travellers = "Enter a traveller count from 1 to 100,000.";
  const showCompanyHeader = input.showCompanyHeader === undefined ? true : input.showCompanyHeader;
  if (typeof showCompanyHeader !== "boolean") errors.showCompanyHeader = "Choose whether to include company details in the PDF.";
  const showQuotationTable = input.showQuotationTable === undefined ? programPdfDefaults.showQuotationTable : input.showQuotationTable;
  const showHotelDetails = input.showHotelDetails === undefined ? programPdfDefaults.showHotelDetails : input.showHotelDetails;
  const showPackageTerms = input.showPackageTerms === undefined ? programPdfDefaults.showPackageTerms : input.showPackageTerms;
  for (const [key, value] of [["showQuotationTable", showQuotationTable], ["showHotelDetails", showHotelDetails], ["showPackageTerms", showPackageTerms]]) {
    if (typeof value !== "boolean") errors[key] = "Choose whether to include this optional section in the PDF.";
  }
  const watermarkOpacity = input.watermarkOpacity === undefined ? 20 : asInteger(input.watermarkOpacity, 5, 45);
  if (watermarkOpacity === null) errors.watermarkOpacity = "Set watermark darkness between 5% and 45%.";
  const watermarkImage = input.watermarkImage === undefined ? "" : input.watermarkImage;
  if (typeof watermarkImage !== "string") errors.watermarkImage = "Choose a valid watermark image.";
  else if (watermarkImage.length > 2_100_000) errors.watermarkImage = "The watermark image is too large.";
  else if (watermarkImage && !imageDataUrl.test(watermarkImage)) errors.watermarkImage = "Use a PNG, JPEG or WebP watermark image.";
  const pdfHeaderImage = input.pdfHeaderImage === undefined ? "" : input.pdfHeaderImage;
  if (typeof pdfHeaderImage !== "string") errors.pdfHeaderImage = "Choose a valid PDF header image.";
  else if (pdfHeaderImage.length > 2_100_000) errors.pdfHeaderImage = "The PDF header image is too large.";
  else if (pdfHeaderImage && !imageDataUrl.test(pdfHeaderImage)) errors.pdfHeaderImage = "Use a PNG, JPEG or WebP image for the PDF header.";
  const pdfHeaderImageWidthMm = input.pdfHeaderImageWidthMm === undefined ? programPdfDefaults.pdfHeaderImageWidthMm : asInteger(input.pdfHeaderImageWidthMm, 40, 176);
  if (pdfHeaderImageWidthMm === null) errors.pdfHeaderImageWidthMm = "Set the PDF header image width between 40 mm and 176 mm.";
  const pdfHeaderImageHeightMm = input.pdfHeaderImageHeightMm === undefined ? programPdfDefaults.pdfHeaderImageHeightMm : asInteger(input.pdfHeaderImageHeightMm, 10, 120);
  if (pdfHeaderImageHeightMm === null) errors.pdfHeaderImageHeightMm = "Set the PDF header image height between 10 mm and 120 mm.";
  const destinations = strings(input.destinations, 30, 100);
  if (input.destinations !== undefined && !Array.isArray(input.destinations)) errors.destinations = "Enter destinations as a list.";
  if (status === "saved" && !destinations.length) errors.destinations = "Add at least one destination before saving the tour program.";
  const daysInput = Array.isArray(input.days) ? input.days : [];
  if (input.days !== undefined && !Array.isArray(input.days)) errors.days = "Enter itinerary days as a list.";
  if (daysInput.length > 180) errors.days = "A tour can contain at most 180 itinerary days.";
  const itineraryDays = daysInput.slice(0, 180).map((day, index) => {
    const source = day && typeof day === "object" ? day : {};
    const dayNo = asInteger(source.dayNo ?? index + 1, 1, 180);
    const date = typeof source.date === "string" ? source.date : "";
    if ((source.date !== undefined && typeof source.date !== "string") || !dateValid(date)) errors.days = "Choose a valid date for each tour day.";
    const sourceItinerary = source.itinerary && typeof source.itinerary === "object" && !Array.isArray(source.itinerary) ? source.itinerary : null;
    if (sourceItinerary && !itineraryIdValid(sourceItinerary.itineraryId)) errors.days = "Choose a valid saved itinerary for this tour day.";
    const itinerary = sourceItinerary ? {
      itineraryId: itineraryIdValid(sourceItinerary.itineraryId) ? sourceItinerary.itineraryId.toLowerCase() : "",
      from: clean(sourceItinerary.from, 120),
      to: clean(sourceItinerary.to, 120),
      message: clean(sourceItinerary.message, 5000),
      additionalDetails: clean(sourceItinerary.additionalDetails, 3000),
    } : null;
    if (status === "saved" && itinerary && (!itinerary.from || !itinerary.to || !itinerary.message)) errors.days = "Complete the selected itinerary message before saving the tour program.";
    return {
      dayNo: dayNo ?? index + 1,
      date,
      title: clean(source.title, 160) || `Day ${index + 1}`,
      destination: clean(source.destination, 120),
      destinationColor: textColor(source.destinationColor),
      requirements: clean(source.requirements, 5000),
      requirementsColor: textColor(source.requirementsColor),
      activities: clean(source.activities, 4000),
      travelDetails: clean(source.travelDetails, 3000),
      additionalDetails: clean(source.additionalDetails, 3000),
      notes: clean(source.notes, 4000),
      itineraryFrom: clean(source.itineraryFrom, 120),
      itineraryTo: clean(source.itineraryTo, 120),
      ...(itinerary ? { itinerary } : {}),
    };
  });
  const dayNumbers = itineraryDays.map((day) => day.dayNo);
  if (dayNumbers.some((number) => number < 1 || number > (days || 180)) || new Set(dayNumbers).size !== dayNumbers.length) errors.days = "Day numbers must be unique and fit within the selected tour duration.";
  if (status === "saved" && days !== null && (itineraryDays.length !== days || dayNumbers.some((number, index) => number !== index + 1))) errors.days = "Add an itinerary entry for each selected tour day before saving.";
  if (status === "saved" && itineraryDays.some((day) => ![day.destination, day.requirements, day.activities, day.travelDetails, day.additionalDetails, day.notes, day.itinerary?.message, day.itinerary?.additionalDetails].some(Boolean))) errors.days = "Add at least one itinerary detail for every tour day before saving.";
  const quotationsInput = Array.isArray(input.quotations) ? input.quotations : [];
  if (input.quotations !== undefined && !Array.isArray(input.quotations)) errors.quotations = "Enter quotation rows as a list.";
  if (quotationsInput.length > 100) errors.quotations = "A tour can contain at most 100 quotation rows.";
  const quotations = quotationsInput.slice(0, 100).map((entry) => {
    const source = entry && typeof entry === "object" ? entry : {}, persons = asInteger(source.persons, 1, 100000), costEntered = source.costPerPerson !== "" && source.costPerPerson !== null && source.costPerPerson !== undefined, costPerPersonPaise = costEntered ? moneyToPaise(source.costPerPerson) : null;
    if (status === "saved" && persons === null) errors.quotations = "Enter a valid number of persons on each quotation row.";
    if (status === "saved" && costPerPersonPaise === null) errors.quotations = "Enter a cost per person with up to two decimal places.";
    return { persons: persons ?? 1, costPerPersonPaise, transportation: clean(source.transportation, 300) };
  });
  const hotelsInput = Array.isArray(input.hotels) ? input.hotels : [];
  if (input.hotels !== undefined && !Array.isArray(input.hotels)) errors.hotels = "Enter hotel records as a list.";
  if (hotelsInput.length > 100) errors.hotels = "A tour can contain at most 100 hotel records.";
  const hotels = hotelsInput.slice(0, 100).map((entry) => {
    const source = entry && typeof entry === "object" ? entry : {};
    return { name: clean(source.name, 180), category: clean(source.category, 60), duration: clean(source.duration, 80), destination: clean(source.destination, 120) };
  });
  if (status === "saved" && hotels.some((hotel) => !hotel.name || !hotel.category || !hotel.duration || !hotel.destination)) errors.hotels = "Complete the hotel name, category, stay and destination before saving.";
  const additionalNotes = clean(input.additionalNotes, 12000);
  if (input.additionalNotes !== undefined && typeof input.additionalNotes !== "string") errors.additionalNotes = "Enter additional notes as text.";
  return {
    fields: { programName, tourName, startDate: input.startDate || "", duration: { days: days ?? 1, nights: nights ?? 0 }, destinations, travellers: travellers ?? 1, days: itineraryDays, quotations, hotels, additionalNotes, showCompanyHeader: typeof showCompanyHeader === "boolean" ? showCompanyHeader : true, showQuotationTable: typeof showQuotationTable === "boolean" ? showQuotationTable : true, showHotelDetails: typeof showHotelDetails === "boolean" ? showHotelDetails : true, showPackageTerms: typeof showPackageTerms === "boolean" ? showPackageTerms : true, watermarkImage: typeof watermarkImage === "string" ? watermarkImage : "", watermarkOpacity: watermarkOpacity ?? 20, pdfHeaderImage: typeof pdfHeaderImage === "string" ? pdfHeaderImage : "", pdfHeaderImageWidthMm: pdfHeaderImageWidthMm ?? programPdfDefaults.pdfHeaderImageWidthMm, pdfHeaderImageHeightMm: pdfHeaderImageHeightMm ?? programPdfDefaults.pdfHeaderImageHeightMm, status },
    errors,
  };
}
