import { ReceiptData, PaperSpec, PaperSize } from "./receiptTypes";
import { buildRows } from "./receiptTextBuilder";

export function buildReceiptHtml(data: ReceiptData, spec: PaperSpec, paperSize: PaperSize): string {
  const rows = buildRows(data, spec);
  return wrapHtmlTemplate(rows, spec, paperSize);
}

export function wrapHtmlTemplate(rows: string[], spec: PaperSpec, paperSize: PaperSize): string {
  const isFullPage = paperSize === "A4" || paperSize === "Short";
  
  const body = rows
    .map((r) =>
      `<div class="row">${r
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/ /g, "&nbsp;")
      }</div>`
    )
    .join("\n");

  const pageRule = spec.pageWidth
    ? `@page { size: ${spec.pageWidth} auto; margin: 12mm; }`
    : `@page { size: ${spec.widthPx + 32}px auto; margin: 8px; }`;

  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>
      ${pageRule}
      * { margin: 0; padding: 0; box-sizing: border-box; }
      body {
        background: #fff;
        display: flex;
        justify-content: ${isFullPage ? "center" : "flex-start"};
        padding: ${isFullPage ? "0" : "8px"};
      }
      .receipt {
        font-family: 'Courier New', Courier, monospace;
        font-size: ${spec.fontSize}px;
        line-height: 1.6;
        color: #111;
        width: ${spec.widthPx}px;
        background: #fff;
        padding: ${isFullPage ? "0" : "8px 6px"};
      }
      .row { white-space: pre; display: block; }
    </style>
  </head>
  <body>
    <div class="receipt">
${body}
    </div>
  </body>
</html>`;
}
