import { DOMMatrix, ImageData, Path2D, createCanvas } from "@napi-rs/canvas";
import { Document, ImageRun, Packer, Paragraph } from "docx";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { tourProgramPdf } from "./documents.js";

const pageWidthTwips = 11906, pageHeightTwips = 16838;
const pageWidthPixels = pageWidthTwips * 635 / 9525, pageHeightPixels = pageHeightTwips * 635 / 9525;
const renderScale = 3;

if (!globalThis.DOMMatrix) globalThis.DOMMatrix = DOMMatrix;
if (!globalThis.ImageData) globalThis.ImageData = ImageData;
if (!globalThis.Path2D) globalThis.Path2D = Path2D;

export async function tourProgramWord(program) {
  const pdfBytes = await tourProgramPdf(program);
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(pdfBytes), isEvalSupported: false, useSystemFonts: true });
  const pdf = await loadingTask.promise;
  try {
    const children = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({ scale: renderScale });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const canvasContext = canvas.getContext("2d");
      await page.render({ canvas, canvasContext, viewport }).promise;
      children.push(new Paragraph({
        pageBreakBefore: pageNumber > 1,
        spacing: { before: 0, after: 0 },
        children: [new ImageRun({
          data: canvas.toBuffer("image/png"),
          transformation: { width: pageWidthPixels, height: pageHeightPixels },
        })],
      }));
      page.cleanup();
      canvas.width = 0;
      canvas.height = 0;
    }
    const document = new Document({
      sections: [{
        properties: {
          page: {
            size: { width: pageWidthTwips, height: pageHeightTwips },
            margin: { top: 0, right: 0, bottom: 0, left: 0 },
          },
        },
        children,
      }],
    });
    return await Packer.toBuffer(document);
  } finally {
    await pdf.destroy();
  }
}
