# 🛡️ Sirte Oil Company - System Architecture Rules
**CRITICAL DIRECTIVE FOR AI AGENTS:** You MUST read and adhere to these rules before modifying any state management, document generation, or UI logic in this project.

## 1. Pinned Fields & State Management (The Supreme Override)
- **Data Keying:** The `dynamicFieldValues` and `pinnedFields` states MUST strictly use `field.id` as the dictionary key. NEVER use `field.name` or `targetBookmark` as keys, as bookmarks can be comma-separated (e.g., `B9,T9`).
- **Persistence (`localStorage`):** Pinned fields are saved to `localStorage` under `sticky_fields_${templateId}`. 
- **The Supreme Override:** Pinned values are the absolute source of truth. When an Employee is switched, a Template is loaded, or a Draft is fetched, the pinned values in `localStorage` MUST forcefully override and survive the state reset. This must be done synchronously within the `setDynamicFieldValues` callback to prevent stale-state closures.

## 2. Client-Side Excel Generation (`exceljs`)
- **Base64 Signatures:** `field.type === 'signature'` must NOT be injected as raw text. It must be intercepted, converted to an image buffer, and overlaid on the target cell (dimensions ~ 160x60) using `workbook.addImage`. The underlying cell text must be cleared.
- **Multi-Choice Checkboxes ('X' Mapping):** If the schema targets `C5, H5` for options `Airplane, Bus`, selecting the first option must place an `"X"` strictly in `C5` and leave `H5` blank.
- **Dynamic Arrays (Companions):** Non-contiguous arrays targeting e.g., `B9, T9` must iterate downward dynamically. Item 1 goes to B9, T9. Item 2 goes to Row 10 (B10, T10), etc.

## 3. Network Resilience & Firebase
- **Offline Mode:** The system handles Firebase `unavailable` errors gracefully. Do not use strict `getDocFromServer` on initial boot if it blocks the UI. 
- **Error UI:** Network timeouts must break out of infinite `isLoading` spinners and present the user with a localized Arabic error message: `تعذر الاتصال بقاعدة البيانات. يرجى التحقق من اتصالك بالإنترنت.`

## 4. Document Dispatching
- **Multi-Format Support:** All exports must support Word, Excel, and PDF. 
- **Filenames:** Generated filenames must include the prefix `SirteFlow_`, the employee name, and the template name for traceability.

### STRICT PDF CONVERSION ENGINE
SirteFlow strictly uses Microsoft Graph API (via OneDrive temporary upload in the backend `server.ts`) for all PDF conversions to maintain 100% document fidelity. NEVER suggest, install, or use client-side PDF libraries like `jsPDF`, `html2pdf`, `react-pdf`, or browser printing APIs.
