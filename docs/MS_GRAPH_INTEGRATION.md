# MS Graph Integration: PDF Conversion & Email Drafts
> **CRITICAL:** Read this document before modifying any export, draft, or PDF generation logic in the application.

## 1. Architectural Philosophy (V2)
- **Hybrid Approach:** To avoid base64 proxy overhead and 32MB payload limits, the frontend fetches an access token from the local Express server (`/api/graph/token`) and communicates directly with Microsoft Graph API using standard binary streams (`Blob`).
- **No Client-Side PDF Generation:** We NEVER use `jsPDF`, `html2pdf`, or browser-native blob tricks to convert Office documents (.docx, .xlsx) to PDF. It destroys formatting and results in "Corrupt/Damaged File" errors in Adobe Acrobat.

## 2. The Conversion Pipeline (The OneDrive Trick)
When the frontend requests a PDF version of a Word or Excel document, `AdminDataTools.tsx` executes this exact pipeline:
1. **Get Token:** Fetch access token from `/api/graph/token`.
2. **Upload:** Upload the binary `Blob` directly to a temporary location in the authenticated user's OneDrive (`PUT https://graph.microsoft.com/v1.0/sites/root/drive/root:/temp_file:/content`).
3. **Convert:** Request the MS Graph conversion endpoint (`GET .../items/{itemID}/content?format=pdf`). MS Graph natively renders the perfect PDF.
4. **Download:** Receive the binary PDF `Blob`.
5. **Cleanup:** Immediately `DELETE` the temporary file from OneDrive.
6. **Return/Attach:** Save the PDF blob using `file-saver` or attach it as a base64 string to a Draft email payload.

## 3. Email Drafts Workflow (Direct MS Graph)
- **Token Request:** Fetches OAuth token from `/api/graph/token`.
- **Logic:** The frontend creates a draft message via `POST https://graph.microsoft.com/v1.0/users/{targetEmail}/messages` and attaches the base64-encoded PDF or Docx.
- **Execution:** If `convertToPdf` is true, the Client runs the Conversion Pipeline (Section 2) first, reads the PDF Blob as a Base64 string, and attaches it.
- **UI UX:** The frontend MUST silently wait for the 200 OK response and show a Success Toast. NEVER use `window.open` or `mailto:` fallbacks.

## 4. Anti-Patterns (NEVER DO THESE)
- ❌ Do NOT migrate this logic to Firebase Cloud Functions.
- ❌ Do NOT try to send MS Graph requests directly from the Vite frontend (Causes CORS/404 errors).
- ❌ Do NOT use generic text/plain or arbitrary MIME types for PDF attachments (Must be `application/pdf`).
