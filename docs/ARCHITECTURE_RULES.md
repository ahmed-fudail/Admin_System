# SirteFlow Architecture Rules (DO NOT VIOLATE)
1. **Backend Integration:** The system uses a local Node.js/Express backend (`server.ts`) for MS Graph API integrations. DO NOT migrate MS Graph logic to Firebase Cloud Functions unless explicitly requested.
2. **Email Mapping:** MS Graph operations rely on the `officialEmail` parameter stored in `system_roles/{empId}`.
3. **PDF Generation:** NEVER use client-side libraries (`jsPDF`, `html2pdf`) for Office document conversion. ALL Office-to-PDF conversions MUST happen in `server.ts` via Microsoft Graph API (`/content?format=pdf` endpoint) to ensure pixel-perfect, valid PDF files.
4. **No Popups:** MS Graph drafts must be created silently. Return success status only.
5. **RBAC:** Access control is strictly Dynamic (refer to `RBAC_TRACKER.md`).
