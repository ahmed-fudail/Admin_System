# SirteFlow Excel & PDF Export Guidelines

> **⚠️ CRITICAL WARNING FOR AI AGENTS AND DEVELOPERS:** > Do NOT modify the Excel generation logic or formula calculations without consulting this file. The PDF conversion engine relies strictly on pre-calculated JavaScript values.

## 1. The PDF "Zero Bug" Rule (Pre-calculation)
ExcelJS does not calculate formulas automatically. If exported to PDF, formulas will show `0`.
* **Rule:** You MUST pre-calculate the sum in JavaScript BEFORE assigning it to the cell.
* **Injection Format:** ```javascript
  cell.value = {
      formula: 'المجموع(O14:O23)', // Use Arabic equation names if requested by the user
      result: jsCalculatedTotal // Crucial for PDF visibility
  };
```
2. Arabic Number Sanitization
Rule: Before parsing numbers from the UI, you must sanitize Arabic numerals and commas.

JavaScript
const raw = String(val).replace(/[٠-٩]/g, d => d.charCodeAt(0) - 1632).trim();
const num = parseFloat(raw);

## 2.5 Data Visibility & Number Injection (Critical)
When generating or downloading an Excel file (`.xlsx`) via ExcelJS, you MUST strictly adhere to the following or the file will download **empty or with 0 in formulas**:
- **Type Casting:** If a string is strictly numeric, parse it using `Number(val)` before setting `cell.value = val`. Text must remain strings.
- **Calc Properties:** You MUST force Excel to recalculate upon opening the file using:
```javascript
if (workbook.calcProperties) {
   workbook.calcProperties.fullCalcOnLoad = true;
}
```
If you forget `fullCalcOnLoad`, the generated Excel formulas will display `0` or `#VALUE!` and values might appear completely wiped out.

3. Fixed Template Cells (The "Do Not Guess" Rule)
Official administrative templates have strictly fixed boxes for totals. They do NOT dynamically slide up or down based on array length.

Rule: NEVER inject totals at startRow + array.length.

AI DIRECTIVE FOR FUTURE TEMPLATES: If the user asks you to implement a new Excel template that includes mathematical formulas (like SUM), YOU MUST STOP AND ASK THE USER: "What are the exact cell addresses for the Total/Sum fields in your template (e.g., O24, M24)?". Do NOT proceed with coding the export function until the user provides the exact hardcoded cell locations.

4. State Management & Data Leakage
Rule: When switching employees, setFormValues({}) must be cleared instantly to prevent data leakage.

## 5. Signature Image Injection in Excel
When rendering `.xlsx` files that require a signature from a form request, developers must safely parse the base64 payload.
- **Rule:** The signature field (e.g., `SignerSignatureBase64`) must be strictly checked (`typeof req.data.SignerSignatureBase64 === "string"` and `.includes('base64,')`) to prevent `split` crashes.
- **Rule:** Use `workbook.addImage` and `worksheet.addImage` with hardcoded coordinate locations (`tl: { col: X, row: Y }`) unless explicit dynamic markers exist.
