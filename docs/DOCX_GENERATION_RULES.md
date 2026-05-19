# SirteFlow Document Generation Guidelines (Docxtemplater)

> **⚠️ CRITICAL WARNING FOR AI AGENTS AND DEVELOPERS:** > Do NOT modify the document generation logic in `AdminDataTools.tsx`, `AppraisalsTab.tsx`, or `ManagerApprovalsTab.tsx` without consulting this file. The current rendering engine is highly sensitive to Arabic RTL (Right-to-Left) formatting and base64 ArrayBuffer conversions in Vite.

## 1. Dual Mapping Engines (Tags vs. Bookmarks)
The system supports two parallel methods to inject data into `.docx` files, defined by `template.mappingEngine`:
* **Bookmarks Engine (Legacy):** Relies on `<w:bookmarkStart>` and XML string manipulation. Best for simple text drops.
* **Tags Engine (Docxtemplater):** The modern approach which uses `{Tags}`. Handles loops, rich text, checkboxes, and inline images seamlessly.

When updating the "Download Filled Form" logic (`downloadFilledDoc`), ensure BOTH engines are supported so older templates do not break.

## 2. Word Template Syntax (RTL/Arabic Warning for Tags Engine)
Because the system is used in an Arabic context, MS Word visually flips brackets. 
* **Text Fields:** Must be formatted as `{FieldName}`.
* **Image/Signature Fields:** Must be formatted as `{%FieldName}`.
* **The RTL Trap:** If a user types `{%Sign}` in an Arabic paragraph, Word may visually flip it to `{Sign%}`. This will cause the Image Module to ignore it and crash the output to `undefined`. 
* **Solution:** Image tags MUST be typed with an English keyboard layout, inside a Left-to-Right (LTR) aligned text box or paragraph.

## 3. Dynamic Checkbox Extraction (Tags Engine)
For Word tags defining dynamic checkbox logic (e.g., `{IsUrgent=نعم} {IsUrgent=لا}`), the payload mapping MUST automatically resolve the selected value. The logic correctly searches arrays or boolean objects in the document data, and maps matching keys to `☒` (Checked) or `☐` (Unchecked).
- **Format in Word:** `{FieldName=TriggerValue}`
- **Example:** `{LeaveType=سنوية}`

## 4. System UI Field Mapping
When mapping database fields to the document in the React UI:
* **Target Path:** Must be the EXACT variable name without ANY brackets or symbols.
* **Correct:** `EmpName` or `Sign`.
* **Incorrect:** `{EmpName}` or `%Sign`.

## 5. The "Forgiving" Rendering Engine Logic
Previous attempts to sanitize payload keys (stripping `%` or `{}`) caused critical matching failures. The payload `data` object MUST be passed directly to `doc.render(data)`.

### Exact Required Configuration for Image Module:
The `getImage` fallback MUST contain a `try/catch` and return `new ArrayBuffer(0)` on failure. If it throws an unhandled error, the entire document (including text) will fail to render.

```javascript
// REQUIRED HELPER
function imageBase64ToArrayBuffer(base64) {
    const binaryString = window.atob(base64.replace(/^data:image\/(png|jpg|jpeg);base64,/, ""));
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes.buffer;
}

// REQUIRED MODULE CONFIG
const imageOptions = {
    centered: false,
    getImage: function(tagValue) {
        if (!tagValue || typeof tagValue !== 'string' || !tagValue.includes("base64,")) {
            return new ArrayBuffer(0); // Forgiving fallback
        }
        try {
            return imageBase64ToArrayBuffer(tagValue);
        } catch (e) {
            console.error("Image conversion failed", e);
            return new ArrayBuffer(0); // Prevents text-render crash
        }
    },
    getSize: function() {
        return [150, 50]; // Default signature size
    }
};

// REQUIRED INSTANTIATION
const imageModule = new ImageModule(imageOptions);
const doc = new window.docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    modules: [imageModule] // Attach inside constructor directly
});

try {
    doc.render(data); // NO aggressive key sanitization before this
} catch (error) {
    console.error("Docxtemplater Render Error:", error);
}
```
